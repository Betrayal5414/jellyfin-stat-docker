# Image Docker de Jellyfin Stat : l'interface et l'API dans un seul conteneur, MariaDB à côté (compose.yml).
#   docker build --build-arg APP_VERSION=1.5.0 --build-arg RELEASE_REPOSITORY=proprietaire/depot -t jellyfin-stat .
# APP_VERSION : version affichée (sans « v ») ; RELEASE_REPOSITORY : dépôt GitHub public où l'application
# cherche les nouvelles versions (sans jeton). Les deux sont posés par le workflow de publication.

# --- 1. Compilation (interface Angular et API TypeScript) ------------------------------------------
FROM node:26-slim AS build
WORKDIR /src

# Dépendances d'abord : cette couche reste en cache tant que les fichiers de verrouillage ne changent pas.
COPY package.json package-lock.json ./
COPY backend/package.json backend/package-lock.json backend/
RUN npm ci --no-audit --no-fund && npm --prefix backend ci --no-audit --no-fund

COPY . .
ARG APP_VERSION=0.0.0
ARG RELEASE_REPOSITORY=
RUN npx ng build --configuration docker \
 && npm --prefix backend run build \
 && mkdir -p /out/frontend /out/backend/dist/backend \
 && cp -R dist/Jellyfin-stat/browser/. /out/frontend/ \
 && cp -R backend/dist/backend/src /out/backend/dist/backend/src \
 && cp backend/dist/backend/package.json /out/backend/dist/backend/package.json \
 && cp backend/package.json backend/package-lock.json /out/backend/ \
 && node -e "const f=process.argv[1];const p=JSON.parse(require('fs').readFileSync(f,'utf8'));p.version=process.argv[2];if(process.argv[3])p.releaseRepository=process.argv[3];require('fs').writeFileSync(f,JSON.stringify(p,null,2)+'\n')" \
      /out/backend/dist/backend/package.json "$APP_VERSION" "$RELEASE_REPOSITORY" \
 && npm --prefix /out/backend ci --omit=dev --ignore-scripts --no-audit --no-fund

# --- 2. Image finale ------------------------------------------------------------------------------
FROM node:26-slim
# Outils des sauvegardes et des restaurations (mariadb-dump, mariadb).
RUN apt-get update \
 && apt-get install -y --no-install-recommends mariadb-client \
 && rm -rf /var/lib/apt/lists/*

ARG SOURCE_URL=
LABEL org.opencontainers.image.title="Jellyfin Stat" \
      org.opencontainers.image.description="Statistiques de lecture pour Jellyfin" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.source="${SOURCE_URL}"

WORKDIR /app
COPY --from=build /out /app
COPY docker/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
COPY docker/jellyfin-stat-cli.sh /usr/local/bin/jellyfin-stat

# Dossier des données de l'application (clé de chiffrement, sauvegardes, imports) : créé ici, avec son
# propriétaire, pour qu'un volume neuf en hérite (l'application ne tourne pas en administrateur).
RUN chmod 755 /usr/local/bin/docker-entrypoint.sh /usr/local/bin/jellyfin-stat \
 && mkdir -p /data/backups /data/imports \
 && chown -R node:node /data

ENV NODE_ENV=production \
    APP_ENV=production \
    DEPLOY_MODE=docker \
    HOST=0.0.0.0 \
    PORT=3000 \
    DATA_SOURCE=jellyfin \
    FRONTEND_DIR=/app/frontend \
    BACKUP_DIR=/data/backups \
    IMPORT_DIR=/data/imports \
    NODE_OPTIONS=--max-old-space-size=256

USER node
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/v1/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"

ENTRYPOINT ["docker-entrypoint.sh"]
