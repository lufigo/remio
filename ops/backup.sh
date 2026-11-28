#!/bin/sh
# Backup of the database and the attachments. Run on the host in the directory with docker-compose.yml.
# The database is dumped first, then the files: files are only ever added, so the set is always a superset of what the dump references.
set -eu
cd "$(dirname "$0")/.."
OUT="${1:-backups}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$OUT"
docker compose exec -T postgres pg_dump -U remio -Fc remio > "$OUT/db-$STAMP.dump"
docker compose exec -T server tar -C /data -cf - . > "$OUT/data-$STAMP.tar"
# shown in the administration overview
docker compose exec -T server sh -c 'date -u +%Y-%m-%dT%H:%M:%SZ > /data/.last-backup'
echo "Backup written: $OUT/db-$STAMP.dump $OUT/data-$STAMP.tar"
