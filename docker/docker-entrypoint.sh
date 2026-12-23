#!/bin/sh
# Démarrage du conteneur Jellyfin Stat :
#   1. clé de chiffrement : APP_SECRET_KEY si elle est fournie, sinon celle du volume (créée au premier démarrage) ;
#   2. attente de MariaDB, sauvegarde d'une base déjà remplie qui attend des migrations, puis migrations ;
#   3. lancement de l'application (qui refuse de démarrer s'il manque une migration).
set -eu

BACKEND=/app/backend/dist/backend/src
KEY_FILE=/data/secret-key

if [ -z "${APP_SECRET_KEY:-}" ]; then
  if [ ! -s "$KEY_FILE" ]; then
    umask 077
    node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('base64'))" > "$KEY_FILE"
    echo "Clé de chiffrement créée dans $KEY_FILE : gardez le volume /data (sans elle, la clé API Jellyfin enregistrée devient illisible)."
  fi
  APP_SECRET_KEY="$(cat "$KEY_FILE")"
  export APP_SECRET_KEY
fi

node "$BACKEND/cli/migrate.js" --wait-db=60 --backup-first

exec node "$BACKEND/main.js"
