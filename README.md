<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/logo-dark.svg">
    <img src=".github/assets/logo-light.svg" alt="Jellyfin Stat logo" width="128" height="128">
  </picture>
</p>

<h1 align="center">Jellyfin Stat</h1>

Statistics for a **Jellyfin** server: who watches what, when, for how long and on which device. Installed with
**Docker**.

The application follows playback **in real time**, rebuilds sessions, computes statistics and can take over
the history of a **Jellystat** installation (JSONL export).

## Screenshots

Taken in demo mode: users, movies and series are fictional.

![Dashboard: key figures, activity over 30 days, most watched movies and series](.github/assets/screenshots/dashboard.png)

![History: one row per viewing, with progress, device and playback method](.github/assets/screenshots/history.png)

![User profile: key figures, ranking and activity](.github/assets/screenshots/user.png)

## Features

| Page | Content |
|---|---|
| Dashboard | Key figures (views, completion rate, time, users, media), activity, most watched movies and series, breakdowns, latest plays, recently added |
| Live sessions | Current playback: media, user, device, progress, playback method and transcoding |
| History | One row per viewing (resumed plays of the same movie are grouped), search, filters, sorting, details of each play |
| Users | Ranking and profile of each user: activity, habits, favourite media |
| Movies and series | Catalogue and page of each media: viewers, series progress, file |
| Libraries | Content, size and statistics of each library |
| Statistics | Trends, comparison, habits (days and hours), breakdowns |
| Settings | Jellyfin connection, calculation rules, synchronisation, exclusions, Jellystat import, backups, appearance |

The interface is in **French**. Its labels are quoted below in French, with their meaning in English.

## Installation

You need a machine with **Git**, **Docker** and **Docker Compose**, and a **Jellyfin** server with an **API
key** (Jellyfin: Dashboard → API Keys → "+").

1. Get the repository and go into its folder:
   ```
   git clone https://github.com/Betrayal5414/jellyfin-stat-docker.git
   cd jellyfin-stat-docker
   ```
2. Create your settings file from the template:
   ```
   cp .env.example .env
   ```
   Open `.env` and choose the two passwords (`MARIADB_ROOT_PASSWORD` and `DB_PASSWORD`). Change `APP_PORT` if
   port 3000 is already in use. MariaDB records these passwords on first start: changing them later in `.env`
   does not change them in the database, and the application stops with "La base refuse la connexion"
   (the database refuses the connection).
3. Start (the image is downloaded, nothing is built on your machine):
   ```
   docker compose up -d
   ```
4. Open `http://<machine-address>:3000` right away: the first-run wizard creates your account (username
   and password, no code), then asks for the Jellyfin address and API key. Until the account exists,
   anyone who can reach the address can create it, so create it before opening access from the Internet.

## Updating

"Paramètres → À propos" (Settings → About) shows when a new version is available. To install it, run in the
`jellyfin-stat-docker` folder:

```
docker compose pull && docker compose up -d
```

`git pull` also fetches the latest `compose.yml` and this guide; your `.env` file is never touched.

On start, if the new version changes the database, a backup is made first. It appears in
"Paramètres → Données" (Settings → Data), labelled "Avant migration" (before migration).

## Data and backups

- **Volumes**: `mariadb-data` (the database) and `app-data` (encryption key, backups, exports to import).
  Keep them: `docker compose down` keeps them, `docker compose down -v` **deletes** them.
- **Encryption key**: created on first start in `app-data` (file `secret-key`). It protects the stored
  Jellyfin API key. If it is lost, enter the API key again in "Paramètres → Jellyfin" (Settings → Jellyfin).
- **Backups**: "Paramètres → Données" (Settings → Data). They are scheduled, and can be downloaded and
  restored from the interface. The files are in the `app-data` volume, under `backups/`.
- **Bring your history**: last step of the first-run wizard ("Import"). Upload either an SQL backup of
  another Jellyfin Stat installation (connected to the same Jellyfin) or a Jellystat export (`.json`); the
  file type is recognised on its own.
- **Import a Jellystat history later**: "Paramètres → Données → Import Jellystat" (Settings → Data →
  Jellystat import), from the same Jellystat export.

## Reverse proxy

To open the application from the Internet with an **https://** address, put a reverse proxy in front of it.
The application is served at the root of its address: publish it on a domain or a subdomain
(`https://stats.example.org`), not under a sub-path.

### With Caddy in Docker

In `compose.yml`, add Caddy's network to the `app` service, and declare it at the end of the file
(`caddy`: replace it with the name of your Caddy network):

```yaml
services:
  app:
    # … existing lines …
    networks:
      - default
      - caddy

networks:
  caddy:
    external: true
```

In the `Caddyfile`:

```
stats.example.org {
    reverse_proxy jellyfin-stat:3000
}
```

## Forgotten password

1. On the login page, "Mot de passe oublié" (forgotten password): enter your **recovery phrase** (12 words,
   generated in "Paramètres → Compte", Settings → Account).
2. As a last resort, from the machine:
   ```
   docker compose exec -it app jellyfin-stat reset-password
   ```

## Reporting a problem

Open an [issue](../../issues): describe what you were doing and what you expected, and attach the relevant
logs (`docker compose logs app`). Pull requests are not accepted: this repository is generated automatically
for each release.

## License

[MIT](LICENSE).
