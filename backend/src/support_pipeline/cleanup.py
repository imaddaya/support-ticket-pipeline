"""Remove only recognisable automated-test fixtures, with a backup and dry-run default."""

import argparse
import json
from pathlib import Path

from sqlalchemy import delete, select

from .db import Attempt, InvalidRow, Job, Session, Suggestion, Ticket


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--external-id", help="Clean one exact smoke/e2e fixture")
    parser.add_argument("--legacy", action="store_true", help="Include the two original known DB fixtures")
    parser.add_argument("--backup", default="/evidence/test-fixture-backup.json")
    args = parser.parse_args()
    with Session.begin() as session:
        candidates = []
        for ticket in session.scalars(select(Ticket)):
            smoke = (
                ticket.source == "synthetic-csv"
                and ticket.external_id.startswith(("smoke-", "e2e-"))
                and ticket.body == "Synthetic browser verification"
            )
            legacy = (
                args.legacy
                and ticket.external_id
                in ("f335cbaa-8b78-4044-92e9-f4c565c365e9", "52456289-3af5-49d1-af34-336108c9b010")
                and ticket.title == "Original"
            )
            if (smoke or legacy) and (not args.external_id or ticket.external_id == args.external_id):
                candidates.append(ticket)
        ids = [t.id for t in candidates]
        job_ids = {t.job_id for t in candidates}
        for job in session.scalars(select(Job).where(Job.kind == "analysis")):
            if job.payload.get("ticket_id") in ids:
                job_ids.add(job.id)
        print(f"Recognised test tickets: {ids}; apply={args.apply}")
        if not args.apply or not ids:
            return

        def export(row):
            return {c.name: getattr(row, c.name) for c in row.__table__.columns}

        backup = {
            "tickets": [export(t) for t in candidates],
            "suggestions": [
                export(s) for s in session.scalars(select(Suggestion).where(Suggestion.ticket_id.in_(ids)))
            ],
            "jobs": [export(j) for j in session.scalars(select(Job).where(Job.id.in_(job_ids)))],
            "attempts": [
                export(a) for a in session.scalars(select(Attempt).where(Attempt.job_id.in_(job_ids)))
            ],
            "invalid_rows": [
                export(r) for r in session.scalars(select(InvalidRow).where(InvalidRow.job_id.in_(job_ids)))
            ],
        }
        path = Path(args.backup)
        path.parent.mkdir(parents=True, exist_ok=True)
        if path.exists():
            raise RuntimeError("Backup already exists; choose another backup path")
        path.write_text(json.dumps(backup, default=str, indent=2))
        session.execute(delete(Suggestion).where(Suggestion.ticket_id.in_(ids)))
        session.execute(delete(Ticket).where(Ticket.id.in_(ids)))
        for job_id in job_ids:
            # Never remove a job shared with a retained, non-test ticket.
            if session.scalar(select(Ticket.id).where(Ticket.job_id == job_id).limit(1)):
                continue
            session.execute(delete(Suggestion).where(Suggestion.job_id == job_id))
            session.execute(delete(Attempt).where(Attempt.job_id == job_id))
            session.execute(delete(InvalidRow).where(InvalidRow.job_id == job_id))
            session.execute(delete(Job).where(Job.id == job_id))
        print(f"Removed {len(ids)} test tickets. Backup: {path}")


if __name__ == "__main__":
    main()
