"""Initial schema; frozen metadata definition is in this revision."""

from alembic import op
import sqlalchemy as sa

revision = "001"
down_revision = None


def upgrade():
    op.create_table(
        "jobs",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("task_id", sa.String(36), nullable=False),
        sa.Column("kind", sa.String(20), nullable=False),
        sa.Column("status", sa.String(20), nullable=False),
        sa.Column("payload", sa.JSON(), nullable=False),
        sa.Column("accepted", sa.Integer(), nullable=False),
        sa.Column("rejected", sa.Integer(), nullable=False),
        sa.Column("duplicates", sa.Integer(), nullable=False),
        sa.Column("error", sa.Text()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_table(
        "tickets",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("source", sa.String(40), nullable=False),
        sa.Column("external_id", sa.String(100), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("job_id", sa.String(36), sa.ForeignKey("jobs.id"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("source", "external_id", name="uq_ticket_source_external"),
    )
    op.create_index("ix_tickets_source", "tickets", ["source"])
    for table in ("invalid_rows", "attempts"):
        columns = [
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("job_id", sa.String(36), sa.ForeignKey("jobs.id"), nullable=False),
        ]
        if table == "invalid_rows":
            columns += [
                sa.Column("row_number", sa.Integer(), nullable=False),
                sa.Column("error", sa.Text(), nullable=False),
            ]
        else:
            columns += [
                sa.Column("status", sa.String(20), nullable=False),
                sa.Column("elapsed_ms", sa.Integer(), nullable=False),
                sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            ]
        op.create_table(table, *columns)
        op.create_index(f"ix_{table}_job_id", table, ["job_id"])
    op.create_table(
        "suggestions",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("ticket_id", sa.Integer(), sa.ForeignKey("tickets.id"), nullable=False),
        sa.Column("job_id", sa.String(36), sa.ForeignKey("jobs.id"), nullable=False, unique=True),
        sa.Column("category", sa.String(30)),
        sa.Column("summary", sa.Text()),
        sa.Column("provider", sa.Text(), nullable=False),
        sa.Column("model", sa.Text(), nullable=False),
        sa.Column("prompt_revision", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("elapsed_ms", sa.Integer(), nullable=False),
        sa.Column("review_category", sa.Text()),
        sa.Column("review_summary", sa.Text()),
        sa.Column("reviewed_at", sa.DateTime(timezone=True)),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_suggestions_ticket_id", "suggestions", ["ticket_id"])
    op.create_index("ix_suggestions_category", "suggestions", ["category"])


def downgrade():
    for name in ("suggestions", "attempts", "invalid_rows", "tickets", "jobs"):
        op.drop_table(name)
