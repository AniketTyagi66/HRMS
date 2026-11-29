#!/bin/sh
set -e
# Apply migrations, optionally seed demo data, then serve. Seeding runs here (once)
# rather than in each worker's startup to avoid races between workers.
alembic upgrade head
if [ "${SEED_ON_START:-false}" = "true" ]; then
  python -m app.cli seed
fi
exec uvicorn app.main:app --host 0.0.0.0 --port "${PORT:-8000}" --proxy-headers --forwarded-allow-ips='*' --workers "${WEB_CONCURRENCY:-2}"
