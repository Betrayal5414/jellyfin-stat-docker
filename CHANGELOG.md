# Changelog

Changes to Jellyfin Stat, release by release.

## [1.7.0] - 2026-12-31

### Highlights
- **Unwatched media**: a new page lists the movies and shows nobody has ever watched, and the disk space they take up. It can also list those nobody has watched for 6 months or more.
- **Docker installation**: `docker compose up -d` is all you need, the `.env` file is now optional.

## [1.6.1] - 2026-12-24

### Highlights
- **Lighter public repository**: without the Bruno collection, the OpenAPI specification or the API guide.

### Details

#### Public repository: without the API documentation
- The Bruno collection (`bruno/`), the OpenAPI specification (`backend/openapi.yaml`) and the API guide (`doc/API.md`, written in French) are no longer published here: no public file used them.
- Application, Docker image and API unchanged: this update can wait.

## [1.6.0] - 2026-12-24

### Highlights
- **English interface** (British English) in addition to French, following the browser language, changeable in Settings → Appearance.
- **Server in English**: logs, commands and error messages.
- **Safer Jellystat import**: the import dialog can no longer be closed while work is running, and comes back on its own after a page refresh.

### Details

#### Interface translation (French and English)
- The whole interface exists in French and in British English (day/month dates, 24-hour times, weeks starting on Monday), Optimus components included (calendars, tables, pagination).
- On first display, the language follows the browser: French for a French browser, English otherwise. Settings → Appearance → "Language" changes it for this browser and reloads the page. The sign-in page follows the browser language or the last choice.
- API error messages, placeholder names ("Unknown media"…) and computed names (unnamed season, "Total") are shown in the interface language.
- API: every known error also carries a key (`key`) and its values (`params`); same additions for the live tracking detail (`detailKey`, `detailParams`), the connection test warnings (`warningDetails`), the last update error (`lastErrorKey`, `lastErrorParams`), the last live tracking error (`lastErrorKey`, `lastErrorParams` of `GET /live/status`), a failed restore (`errorKey`, `errorParams`) and an unnamed season (`placeholder`). No field removed.
- Server entirely in English: logs, commands, Docker container scripts, `message` field of errors. A search or an alert relying on an old French text needs to be reviewed.

#### Jellystat import: dialog locked while working, resumed after a refresh
- Fix: closing the dialog during the dry run, then starting another import, showed "The server is not responding" instead of "An import is already running". The refusal was sent before the file had finished uploading, and the browser only saw a dropped connection.
- The dialog can no longer be closed while a step is running (compression, upload, dry run, import): no close cross, no Escape key, no "Close" button. At the check step, "Cancel" and "Import" are still offered.
- Leaving or refreshing the page during a step asks the browser for confirmation.
- After a refresh, or when coming back to the page (first-run wizard, Settings → Data), the dialog reopens on its own at the step it had reached: dry run or import in progress, check, result. Only an interrupted upload has to be started again.
- If the server loses track of an import (restart during the import), the dialog says so and can be closed.
- API: `current` of `GET /imports` also gives `sha256`, the file fingerprint. An upload refused during an import now properly receives its 409.

#### Settings → About: "An update is available."
- Docker installation: when a new version exists, the "Updates" card announces it with "An update is available.", above the version and the command.
- API unchanged.

## [1.5.2] - 2026-12-23

### Highlights
- **Lighter updates card**: no more subtitle, and no more explanation message for a Docker installation.

### Details

#### Settings → About: lighter updates card
- The "Versions publiées sur GitHub" (versions published on GitHub) subtitle is removed from the "Mises à jour" (updates) card.
- Docker installation: the message "Installation Docker : une nouvelle version s’installe en téléchargeant la nouvelle image." (a new version installs by pulling the new image) is removed; the update command is still shown when a new version exists. Messages for the other cases are unchanged.
- API unchanged.

## [1.5.1] - 2026-12-23

### Highlights
- **First run without a setup code**: no more code to look up in the logs; the first person who opens the application creates the account.
- **Jellystat import during setup**: the last step of the wizard, "Import", also accepts a Jellystat export.

### Details

#### First run: no more setup code
- The "Créer le compte" (create the account) screen only asks for the username, the password and its confirmation: the "Code de configuration" (setup code) field is gone, and no code is written to the logs any more. On startup, as long as the account does not exist, the logs only say that it remains to be created.
- As long as the account does not exist, the first person who opens the application creates it: create it right after the first start, before exposing the application to the Internet. Once the account exists, any further creation is refused.
- Docker installation: the README and `compose.yml` no longer mention the code ("open the address and create the account").
- Recovery phrase and `reset-password` command unchanged.
- API: `setupCode` field and `SETUP_CODE_INVALID` error removed from `POST /setup/account` (an old field sent is ignored), no more 429 response on this endpoint.

#### First run: Jellystat import at the "Import" step
- The last step of the wizard is called "Import" (instead of "Historique") and offers a single "Fichier" (file) button for a Jellyfin Stat backup (`.sql.gz`) or a Jellystat export (`.json`). The format is recognised automatically and shown under the file name ("Sauvegarde Jellyfin Stat" or "Export Jellystat").
- A Jellystat export opens the same dialog as in "Paramètres → Données" (Settings → Data): dry run, summary, then "Importer". Once the import is done, "Terminer" (finish) closes the wizard and opens the dashboard; the import then appears in Settings → Data.
- New text for the step; the help box is removed.
- A file in any other format is refused with a message, without sending anything.
- API unchanged.

## [1.5.0] - 2026-12-23

First public release of the Docker version.

### Highlights
- **Docker installation**: the application installs with `docker compose up -d` (images for PC and ARM), updates with `docker compose pull`, and backs up the database before applying a migration.
- **Clearer browser tab icon**: the five bars of the logo alone, without reflection or curve.
- **More compact settings**: the Jellyfin connection check and the scheduled tasks take one line per item.
- **Livelier live playback**: a playback in progress shows three small bars dancing like an equaliser; when paused, its progress bar turns grey.
- **Scheduled tasks reworked**: a status icon and each task's role written under its name; the run log opens in a dialog, from a link at the bottom of the card.

### Details

#### Docker installation
- One Docker image contains the interface and the API; MariaDB runs alongside it (`compose.yml`). Choose two passwords, run `docker compose up -d`, then follow the first-run wizard (setup code in `docker compose logs app`).
- The encryption key is created on first start and kept in the data volume, unless you provide one.
- When a new version starts, a database waiting for migrations is backed up first: the backup appears in "Paramètres → Données" (Settings → Data), labelled "Avant migration" (before migration), and rotation never deletes it.
- "Paramètres → À propos" (Settings → About) shows when a new version is available and gives the update command (`docker compose pull && docker compose up -d`).
- A `jellyfin-stat` command inside the container runs the application's tools, for example `docker compose exec -it app jellyfin-stat reset-password`.
- Behind a reverse proxy (Caddy, Nginx…), in Docker or on the host, the application recognises it on its own: the session is protected over HTTPS ("Secure" cookie) and the visitors' real address is kept, with nothing to configure. The README explains the setup with Caddy.
- If the database refuses the connection (password changed after the first start, for example), startup stops at once with the reason given by MariaDB, instead of waiting a minute and then reporting an unreachable database.
- This repository (MIT licence, issues only): installation guide with `git clone`, Caddy setup, screenshots taken in demo mode.
- API: reason `docker` in `unavailableReason` of `GET /updates`; `beforeMigration` field on backups in `GET /backups`.

#### Browser tab icon: the bars alone
- The tab icon keeps only the five bars of the logo, without the reflection or the total-time curve, and they fill the whole square: it stays sharp and readable at 16 px. It still follows the accent colour (Chrome, Edge, Firefox).
- Static icons redone the same way: `icon.svg`, `favicon.ico` (16, 32 and 48 px, used by Safari) and the Apple home-screen icon (purple bars on a dark background).
- The application logo (sidebar, sign-in pages) does not change.

#### Settings → Jellyfin: one line per connection check
- Each check fits on one line: status icon, label, value on the right. The detail under the label (server version and name, number of users, tracking mode…) is removed; it only appears for an error or a warning, to give the reason (for example "Clé API refusée par Jellyfin.", API key rejected by Jellyfin).
- "Serveur joignable" (server reachable) shows the server version: "Serveur joignable - Jellyfin 12.4.0". "Clé API acceptée" becomes "Clé API valide" (API key valid).

#### Settings → Synchronisation: scheduled tasks on one line
- On large screens (from 1,536 px wide), each task fits on one line: the name on the left, then, grouped on the right, the last and next run and the settings (schedule, active, run), aligned from one task to the next. Between 1,024 and 1,536 px, the dates move under the name. Phone and tablet unchanged.

#### Settings → Synchronisation: status icons and run log in a dialog
- Each task starts with a status icon, the same as on phone: green tick after a successful run, red cross after a failure, orange triangle after an interruption, spinning wheel while running, clock when waiting, pause for a suspended task. The "Réussie" (succeeded) tags leave the list; the other states stay next to the name.
- The task's role is written under its name, instead of the ⓘ tooltip.
- "Exécuter" (run) becomes an icon button, with the tooltip "Exécuter maintenant" (run now).
- The "Journal des exécutions" (run log) card leaves the tab: a link of the same name, on the last line of the scheduled tasks, opens it in a dialog with the same content (filter by task, refresh, last 100 runs in pages of 10, expandable detail; list by day on phone and tablet). The log is only loaded when the dialog opens.

#### Live: equaliser for playbacks in progress, grey bar when paused
- On the "En direct" (live) page, the ▶ icon of a playback in progress becomes three small bars in the accent colour that rise and fall like an equaliser (a nod to the logo). When paused, the grey ⏸ icon does not change.
- On desktop, the progress bar of a paused playback turns grey, as it already did on tablet and phone.
- On desktop (table) as well as on tablet and phone (list).
- When the system asks for less motion, the bars stay still, at different heights.

#### Statistics → Comparison: better dated chart
- The chart card is titled "Comparatif de visionnage" (viewing comparison).
- Under the title, the two periods read "Période du 23/11 au 22/12/2026" (period) and "Référence du 24/10 au 22/11/2026" (reference).
- The bottom axis follows the dates of the chosen period: the day of the month (23, 24… 30, 1, 2…) instead of the rank 1, 2, 3…, which did not match the dates in the tooltip. In weeks or months, the short label of the chosen period ("S48", "déc. 2026"). When the reference has more days, the extra points have no date on the axis.

#### Settings → About: no tooltip on "Médias"
- The "Médias" (media) counter no longer shows the tooltip "Films, séries, saisons et épisodes" nor the dotted underline that pointed to it.

#### Settings → Account: small edits
- The recovery phrase card is titled "Passphrase", as in its text.
- The account username shows on one line: "Identifiant : name".

#### Settings → Data: shorter imports subtitle
- "Reprenez l'historique de Jellystat à partir de son export (.jsonl)." (bring back the Jellystat history from its export), without the sentence about the simulation.

#### Theme menu: mode highlight fixed
- In the appearance menu of the top bar, the highlight of the chosen option (light, dark, system) was too small and offset: it was measured during the menu's opening animation. It now covers the whole option, as in the other selectors.
