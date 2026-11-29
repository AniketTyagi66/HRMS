"""Ops entry points: `python -m app.cli seed`."""
import sys

from app.db.session import SessionLocal
from app.seed import seed_if_empty


def main(argv: list[str]) -> int:
    if argv[:1] == ["seed"]:
        with SessionLocal() as db:
            seed_if_empty(db)
        return 0
    print("usage: python -m app.cli seed", file=sys.stderr)
    return 2


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
