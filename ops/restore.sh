#!/bin/sh
# Restores a backup made by backup.sh. DESTROYS the current database and attachments, so it needs --yes.
# Usage: ops/restore.sh <db.dump> <data.tar> --yes
set -eu
cd "$(dirname "$0")/.."
[ "$#" -eq 3 ] && [ "$3" = "--yes" ] || { echo "usage: $0 <db.dump> <data.tar> --yes (replaces ALL current data)" >&2; exit 2; }
[ -f "$1" ] && [ -f "$2" ] || { echo "backup files not found" >&2; exit 2; }
docker compose stop server
docker compose up -d postgres
docker compose exec -T postgres sh -c 'until pg_isready -U remio >/dev/null 2>&1; do sleep 1; done'
docker compose exec -T postgres psql -U remio -d postgres -v ON_ERROR_STOP=1 \
  -c 'drop database if exists remio with (force)' -c 'create database remio'
docker compose exec -T postgres pg_restore -U remio -d remio --no-owner --exit-on-error < "$1"
docker compose run --rm --no-deps -T --entrypoint sh server -c 'find /data -mindepth 1 -delete && tar -C /data -xf -' < "$2"
docker compose up -d server
echo "Restored. The server runs pending migrations on start."
