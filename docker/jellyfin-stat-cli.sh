#!/bin/sh
# Commandes de l'application dans le conteneur, avec la clé de chiffrement du volume :
#   docker compose exec -it app jellyfin-stat reset-password
#   docker compose exec app jellyfin-stat sync-run backup
# Commandes : reset-password, sync-run, backup-restore, import-jellystat, migrate.
set -eu

BACKEND=/app/backend/dist/backend/src
KEY_FILE=/data/secret-key

command="${1:-}"
case "$command" in
  reset-password|sync-run|backup-restore|import-jellystat|migrate) shift ;;
  *)
    echo "Usage : jellyfin-stat <reset-password | sync-run | backup-restore | import-jellystat | migrate> [options]" >&2
    exit 2
    ;;
esac

if [ -z "${APP_SECRET_KEY:-}" ] && [ -s "$KEY_FILE" ]; then
  APP_SECRET_KEY="$(cat "$KEY_FILE")"
  export APP_SECRET_KEY
fi

exec node "$BACKEND/cli/$command.js" "$@"
