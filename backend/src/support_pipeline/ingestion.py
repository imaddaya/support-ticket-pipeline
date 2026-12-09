import csv
import io

MAX_BYTES = 1_000_000
MAX_ROWS = 500


def parse_csv(content: bytes) -> list[dict]:
    if len(content) > MAX_BYTES:
        raise ValueError("CSV exceeds 1 MB")
    try:
        reader = csv.DictReader(io.StringIO(content.decode("utf-8-sig")), strict=True)
        if reader.fieldnames != ["external_id", "title", "body"]:
            raise ValueError("Headers must be external_id,title,body in that order")
        rows = []
        for row in reader:
            if len(rows) >= MAX_ROWS:
                raise ValueError("CSV exceeds 500 rows")
            rows.append(row)
        if not rows:
            raise ValueError("CSV contains no tickets")
        return rows
    except (UnicodeError, csv.Error) as exc:
        raise ValueError("CSV must be valid UTF-8 with well-formed quoting") from exc
