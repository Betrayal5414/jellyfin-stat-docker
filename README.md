<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/logo-dark.svg">
    <img src=".github/assets/logo-light.svg" alt="Jellyfin Stat logo" width="128" height="128">
  </picture>
</p>

<h1 align="center">Jellyfin Stat</h1>

Jellyfin Stat is a web application providing statistics for **Jellyfin**: live playback, complete history and
each user's viewing habits.

The history of a **Jellystat** installation can be imported (JSONL export).

## Screenshots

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

The interface is in **English** and **French**: it follows the browser language, and can be changed in
"Settings → Appearance".

## Installation

**Git** and **Docker** must be installed on your server, along with **Jellyfin** and an **API key** (in
Jellyfin: Dashboard → API Keys → "+").

1. Get the repository and go into its folder:
   ```
   git clone https://github.com/Betrayal5414/jellyfin-stat-docker.git
   cd jellyfin-stat-docker
   ```
2. Start (the image is downloaded, nothing is built on your machine):
   ```
   docker compose up -d
   ```
3. Go to this address: `http://<machine-address>:3000`. Follow the first-run wizard to create an account, then
   enter the Jellyfin URL and API key.

### Optional settings

If you want to change the port (3000 by default) or another setting, copy the template with
`cp .env.example .env`, edit `.env`, then run `docker compose up -d` again.

## Updating

If you receive an update notification, run:

```
docker compose pull && docker compose up -d
```

Your `.env` file, if you have one, is never modified.

When the update starts, if the new version changes the database, a backup is made. It appears in
"Settings → Data", labelled "Before migration".

## Data and backups

- **Volumes**: `mariadb-data` (the database) and `app-data` (encryption key, backups, exports to import).
  Keep them: `docker compose down` keeps them, `docker compose down -v` **deletes** them.
- **Encryption key**: created on first start in `app-data` (file `secret-key`). It protects the stored
  Jellyfin API key. If it is lost, enter the API key again in "Settings → Jellyfin".
- **Backups**: "Settings → Data". They are scheduled, and can be downloaded and
  restored from the interface. The files are in the `app-data` volume, under `backups/`.
- **Bring your history**: last step of the first-run wizard ("Import"). Upload either an SQL backup of
  another Jellyfin Stat installation (connected to the same Jellyfin) or a Jellystat export (`.json`); the
  file type is recognised on its own.
- **Import a Jellystat history later**: "Settings → Data → Imports", from the same Jellystat export.

## Reverse proxy

### Caddy with Docker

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

Do not add this network to the `mariadb` service: the database must stay private to the application.

In the `Caddyfile`:

```
stats.example.org {
    reverse_proxy jellyfin-stat:3000
}
```

## Forgotten password

1. On the sign-in page, "Forgotten your password?": enter your **recovery passphrase** (12 words,
   generated in "Settings → Account").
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
