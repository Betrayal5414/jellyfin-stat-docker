# Guide de l'API Jellyfin Stat

Ce guide explique l'API du backend en français, avec des exemples. Il complète :

- la **spécification OpenAPI** [`backend/openapi.yaml`](../backend/openapi.yaml) : la référence technique exacte (tous les champs, tous les statuts), lisible par des outils comme Swagger ou Bruno ;
- la **collection Bruno** [`bruno/`](../bruno/README.md) : des requêtes prêtes à l'emploi, avec leurs tests.

Dernière mise à jour : 23/11/2026 (phase 12).

---

## 1. Les notions de base

### Adresse de l'API

| Environnement | Adresse de base |
|---|---|
| Développement | `http://127.0.0.1:3000/api/v1` |
| Production | `https://<votre-serveur>/jellyfin-stat/api/v1` |

Toutes les adresses de ce guide se placent après cette base : `/stats/overview` veut dire `http://127.0.0.1:3000/api/v1/stats/overview`.

### Le premier lancement : créer le compte

L'application n'a **qu'un seul compte**, indépendant de Jellyfin. Il n'existe pas tant que personne ne l'a créé :

1. Au démarrage, le backend écrit dans son journal que le compte reste à créer.
2. `GET /setup/status` répond alors `{ "accountCreated": false, … }`.
3. `POST /setup/account` avec `{ "username", "password" }` crée le compte (mot de passe de 12 caractères au moins) et **connecte aussitôt** (cookie de session). Aucun code n'est demandé : la première personne qui ouvre l'application crée le compte. La réponse contient aussi la **phrase de secours** (`recoveryPhrase`, 12 mots), donnée une seule fois. Cette adresse ne sert qu'une fois : ensuite, 409 `SETUP_ALREADY_DONE`.
4. Il reste à enregistrer la connexion Jellyfin : `PUT /settings/jellyfin` (adresse et clé API). L'interface enchaîne les étapes dans un assistant.
5. Dernière étape, facultative (« Import ») : **reprendre l'historique d'une autre installation** (nouveau serveur relié au même Jellyfin), ou importer un **export Jellystat** : l'interface envoie alors le fichier à `POST /imports` (simulation, puis `POST /imports/{id}/apply`), comme dans Paramètres → Données, puis passe l'étape par `POST /setup/history-import/skip`. `POST /setup/history-import` reçoit une sauvegarde SQL de l'ancienne installation et la charge, en gardant le compte, la session et la connexion Jellyfin de la nouvelle. `POST /setup/history-import/skip` passe l'étape. Possible une seule fois, juste après la création du compte.

### Mot de passe oublié : la phrase de secours

Le compte a une **phrase de secours** : 12 mots tirés au hasard dans une liste de 2 048 mots français courants (celle de BIP-39), donnée à sa création puis à chaque nouvelle phrase. Le serveur n'en garde que l'empreinte : il ne peut pas la remontrer. (Elle remplace, depuis le 01/12/2026, les dix codes de secours et le code écrit dans le journal.)

1. `POST /auth/password-reset/verify` avec `{ "phrase" }`, sans être connecté : 204 si la phrase est la bonne, rien n'est modifié (l'interface ne demande le nouveau mot de passe qu'ensuite). Puis `POST /auth/password-reset` avec `{ "phrase", "newPassword" }`, qui revérifie la phrase. Les 12 mots dans l'ordre ; majuscules, accents et séparateurs (espaces, tirets, virgules, retours à la ligne, numéros) ne comptent pas, et chaque mot peut être abrégé à ses quatre premières lettres.
2. Réussite : **toutes** les sessions sont fermées, puis une nouvelle est ouverte (cookie). La phrase reste valable.
3. Une fois connecté, `POST /auth/recovery-phrase` (mot de passe actuel exigé) donne une nouvelle phrase ; l'ancienne ne sert plus.
4. Sans la phrase : en dernier recours, la commande `prod:reset-password` sur le serveur.

Dernier recours, sur le serveur : `npm --prefix backend run auth:reset-password` (`prod:reset-password` en production).

### Se connecter : un cookie, pas une clé

1. `POST /auth/login` avec l'identifiant et le mot de passe du compte (l'identifiant ne tient pas compte des majuscules). Jellyfin n'est pas consulté : la connexion marche même s'il est arrêté.
2. La réponse dépose un **cookie de session** nommé `jfs_session`. Le navigateur, Bruno ou curl le renvoient ensuite automatiquement.
3. Sans ce cookie (ou s'il a expiré), toute requête répond **401** `UNAUTHENTICATED`.

Seules sept adresses fonctionnent sans être connecté : `GET /health`, `POST /auth/login`, `POST /auth/logout`, `POST /auth/password-reset/verify`, `POST /auth/password-reset`, `GET /setup/status` et `POST /setup/account`.

La session dure 7 jours par défaut (`SESSION_TTL_HOURS`) et se prolonge à chaque utilisation.

### L'en-tête de sécurité des écritures

Toute requête qui **modifie** quelque chose (POST, PUT, PATCH, DELETE), y compris la connexion, doit porter l'en-tête :

```
X-Requested-With: jellyfin-stat
```

Sans lui : **403** `CSRF_HEADER_MISSING`. Les lectures (GET) n'en ont pas besoin. Il empêche un site tiers de déclencher une action à votre insu.

### Le format des réponses

- **JSON** partout (100 ko au maximum par requête envoyée).
- **Dates et heures** : instants UTC au format ISO 8601, par exemple `2026-11-23T20:15:03.000Z`. Ajouter 1 h (hiver) ou 2 h (été) pour l'heure de Paris.
- **Dates de période** (statistiques) : `AAAA-MM-JJ`, dans le **fuseau des statistiques** (Europe/Paris par défaut). Les deux bornes sont incluses.
- **Instant de début** (`since`, statistiques) : instant ISO 8601 avec son fuseau, par exemple `2026-11-22T20:00:00Z`. Sert aux 24 heures glissantes.
- **Durées** : en **millisecondes** (`totalPlayMs: 3600000` = 1 h).
- **Positions et durées de médias** : en **ticks** Jellyfin (1 ms = 10 000 ticks ; 1 h = 36 000 000 000 ticks).
- **Identifiants Jellyfin** (utilisateurs, médias, bibliothèques) : 32 caractères hexadécimaux en minuscules, par exemple `b1a2c3d4e5f60718293a4b5c6d7e8f90`.
- **Champs vides** : `null` (jamais absents).

### Les erreurs

Toutes les erreurs ont la même forme :

```json
{ "error": { "code": "VALIDATION_ERROR", "key": "common.invalidData", "message": "Invalid data.", "details": [{ "path": "from", "message": "“from” must come before “to”." }] } }
```

- `code` : la catégorie de l'erreur (tableau ci-dessous), à tester dans un programme ;
- `key` : le message précis (`domaine.nom`, par exemple `auth.tooManyAttempts`), présent sur toute erreur prévue ; liste complète dans `ApiMessageKey` de l'OpenAPI ;
- `params` : les valeurs à insérer dans ce message, s'il en a (`{ "minutes": 15 }`) ;
- `message` : le texte **en anglais** (tout le serveur est en anglais : réponses, journaux, commandes). L'interface affiche plutôt la traduction de `key` dans sa langue ; une erreur sans `key` (erreur technique) s'affiche telle quelle.

Le même principe sert ailleurs : `detailKey` et `detailParams` pour l'état du direct, `lastErrorKey` et `lastErrorParams` pour la dernière erreur du suivi en direct, `errorKey` et `errorParams` pour l'échec d'une restauration, `warningDetails` pour les avertissements du test de Jellyfin, `lastErrorKey` et `messageKey` pour les mises à jour. Les libellés calculés par le serveur sont aussi en anglais (« Total », « Movies », « Shows », « Others », « Unknown library », « Season N », « Other episodes », nom des tâches) ; l'interface les traduit d'après leur identifiant.

| Statut | Code | Signification |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Paramètre ou corps invalide ; `details` liste les champs refusés |
| 400 | `INVALID_JSON` | Le corps n'est pas du JSON valide |
| 400 | `JELLYFIN_API_KEY_MISSING` | Aucune clé API Jellyfin fournie ni enregistrée |
| 401 | `UNAUTHENTICATED` | Pas connecté, ou session expirée |
| 401 | `INVALID_CREDENTIALS` | Identifiant ou mot de passe incorrect |
| 403 | `CSRF_HEADER_MISSING` | En-tête `X-Requested-With` absent sur une écriture |
| 403 | `INVALID_CURRENT_PASSWORD` | Mot de passe actuel incorrect (changement de mot de passe ; la session reste valide) |
| 403 | `RECOVERY_PHRASE_INVALID` | Phrase de secours fausse ou incomplète, ou aucune phrase générée (mot de passe oublié) |
| 404 | `NOT_FOUND` | Élément inconnu, ou adresse inexistante |
| 400 | `RESTORE_CONFIRMATION_INVALID` | Restauration : le nom recopié n'est pas celui de la base |
| 409 | `CONFLICT` | Tâche déjà en cours ou en attente ; suppression d'une lecture en cours, d'une sauvegarde pendant l'écriture d'une sauvegarde, ou d'un import pendant un import ; restauration pendant une sauvegarde, un import ou une autre restauration |
| 409 | `RESTORE_INCOMPATIBLE` | Restauration : le fichier n'est pas une sauvegarde de l'application, ou vient d'une version plus récente |
| 409 | `SETUP_REQUIRED` | Connexion impossible : le compte n'a pas encore été créé |
| 409 | `SETUP_ALREADY_DONE` | Le compte existe déjà (création refusée) |
| 409 | `JELLYFIN_API_KEY_UNREADABLE` | Clé Jellyfin enregistrée illisible (la clé `APP_SECRET_KEY` a changé) |
| 413 | `PAYLOAD_TOO_LARGE` | Requête de plus de 100 ko |
| 429 | `TOO_MANY_ATTEMPTS` | Trop d'échecs (connexion, mot de passe actuel, phrase de secours) ; attendre la durée de l'en-tête `Retry-After` (secondes) |
| 503 | `JELLYFIN_UNAVAILABLE` | Jellyfin injoignable (images) |
| 409 | `UPDATES_UNAVAILABLE` | Mise à jour impossible : dépôt ou jeton GitHub non renseigné, installation hors production (ou en démonstration, installation introuvable, clé de signature absente), aucune version plus récente, version sans archive signée |
| 503 | `MAINTENANCE` | Restauration de la base en cours : toute l'API est indisponible, sauf `/health` et `/maintenance` ; réessayer après le délai de `Retry-After` (secondes) |
| 500 | `INTERNAL_ERROR` | Erreur inattendue (le détail est dans le journal du serveur, jamais dans la réponse) |

### Les listes longues : pagination

Les deux listes longues renvoient des pages de `limit` éléments (50 par défaut, 200 au maximum), mais de deux façons :

- **`/events`, par curseur** : du plus récent au plus ancien. Chaque réponse contient `nextCursor` ; pour la page suivante, refaire la même requête avec `before=<nextCursor>`. `nextCursor: null` signifie que c'est la dernière page.
- **`/history`, par page** : `offset` indique combien de sessions sauter (page 3 de 50 : `offset=100`). La réponse donne `total`, le nombre de sessions correspondant aux filtres, ce qui permet d'afficher « 101 à 150 sur 4 086 ».

---

## 2. Un parcours complet, pas à pas

Dans **Bruno** : choisir l'environnement *Local*, saisir `username` et `password` (ceux du compte créé au premier lancement) dans ses valeurs secrètes, lancer *Authentification › Connexion*, puis n'importe quelle requête.

Avec **curl** (dans Git Bash), le fichier `cookies.txt` conserve le cookie entre les commandes :

```bash
API=http://127.0.0.1:3000/api/v1

# 1. Se connecter (l'en-tête X-Requested-With est obligatoire, c'est une écriture)
curl -s -c cookies.txt -H "Content-Type: application/json" -H "X-Requested-With: jellyfin-stat" \
  -d '{"username":"VOTRE_IDENTIFIANT","password":"VOTRE_MOT_DE_PASSE"}' "$API/auth/login"

# 2. Lire des statistiques (lecture : pas d'en-tête particulier)
curl -s -b cookies.txt "$API/stats/top-media?type=Movie&limit=5"

# 3. Se déconnecter
curl -s -b cookies.txt -X POST -H "X-Requested-With: jellyfin-stat" "$API/auth/logout"
rm cookies.txt
```

---

## 3. Du brut aux statistiques

Comprendre ces quatre étages aide à choisir la bonne adresse :

```
Événements bruts   →   Sessions         →   Visionnages              →   Statistiques
(/events)              (/history)           (calculés, non exposés)      (/stats/…)
ce que Jellyfin        une lecture          reprises d'un même média     totaux, classements,
envoie                 continue             regroupées                   courbes
```

- Un **événement** : démarrage, pause, reprise, progression, arrêt… Rien n'est jamais filtré ni supprimé.
- Une **session** : une lecture continue d'un média, pauses comprises. Même une lecture de 3 s est une session.
- Un **visionnage** : une ou plusieurs sessions du même utilisateur sur le même média, séparées de moins de 4 h, tant que le média n'est pas terminé. Revoir un film terminé crée un nouveau visionnage.
- Les **statistiques** ne comptent que les visionnages **retenus** : au moins 30 s jouées. Un visionnage est **terminé** à 90 % du média. Il est daté par son **début**.

Les seuils (30 s, 90 %, 4 h, Europe/Paris) se modifient avec `PUT /settings/stats`. Les statistiques sont alors recalculées ; l'historique n'est jamais modifié.

**Délai** : une lecture terminée entre dans les statistiques en moins d'une minute. Une lecture en cours n'y est pas encore.

---

## 4. Toutes les adresses

### Système

| Adresse | À quoi elle sert |
|---|---|
| `GET /health` | Le backend répond-il ? `{ "status": "ok" }`. Sans connexion. |
| `GET /maintenance` | L'application est-elle en maintenance (restauration d'une sauvegarde en cours) ? `active` et l'état de la dernière restauration (`restore` : `state`, `step`, dates, `rolledBack`), sans message d'erreur. Sans connexion : l'interface suit la restauration jusqu'au bout, alors que les sessions sont fermées à la fin. |
| `GET /system/info` | Version, environnement, source des données (`jellyfin` ou `demo`), version de Node, durée de fonctionnement et heure de démarrage (`startedAt`), base de données (`reachable`, `version` du serveur, `sizeBytes` : place occupée) et volume des données (`counts` : utilisateurs, bibliothèques, médias, lectures, lectures masquées, événements, visionnages ; `null` si la base est injoignable). |

### Mises à jour

L'application lit les Releases du dépôt GitHub (privé : jeton à portée limitée, permission « Contents » en lecture) et installe une nouvelle version à la demande (phase 27, décision D15). À chaque tag, GitHub joint à la Release l'archive, son empreinte SHA-256 et la signature (Ed25519) de cette empreinte ; l'application vérifie la signature avec sa clé publique, puis l'empreinte de l'archive, avant de lancer l'installation habituelle (`bin/ssh-entry.sh`, dans une unité `systemd-run --user`).

| Adresse | À quoi elle sert |
|---|---|
| `GET /updates` | Version en service (`currentVersion`), dépôt (`repository` ; `repositoryDetected` vrai s'il vient de la version installée, inscrit par GitHub dans l'archive), jeton enregistré (`hasToken` : jamais le jeton), dernière vérification (`lastCheckAt`, `lastError` en anglais, `lastErrorKey` et `lastErrorParams` pour la traduire), dernière Release (`latest` : `tag`, `version`, `notes` en Markdown, `publishedAt`, `url`, `installable` si l'archive signée est jointe), `updateAvailable`, et l'installation (`install` : `state` `downloading`, `verifying`, `installing`, `succeeded` ou `failed`, `message` en anglais, `messageKey` et `messageParams` pour le traduire, `exitCode` : code de sortie du script s'il s'est terminé, `logTail` : fin du journal en cas d'échec). `available` et `unavailableReason` (`not_production`, `demo`, `docker`, `install_not_found`, `signing_key_missing`) disent si l'installation est possible ici. Avec `docker` (image Docker), la mise à jour se fait par `docker compose pull && docker compose up -d` ; les versions sont lues dans le dépôt public inscrit dans l'image, sans jeton. |
| `PUT /updates/settings` | Nouveau jeton (`token` ; sans lui, le jeton enregistré est gardé) et, seulement si la version installée ne connaît pas son dépôt, le dépôt (`repository` : `propriétaire/dépôt`). Un dépôt détecté reste prioritaire sur un dépôt saisi. Le jeton est chiffré en base. La dernière vérification est oubliée. 409 `UPDATES_UNAVAILABLE` sur une installation Docker (rien à saisir). |
| `POST /updates/check` | Interroge GitHub tout de suite. Une erreur de GitHub (jeton refusé, dépôt inaccessible, réseau) est rangée dans `lastError` ; la réponse reste 200. 409 `UPDATES_UNAVAILABLE` sans dépôt ni jeton (sans dépôt inscrit dans l'image pour une installation Docker). |
| `POST /updates/install` | Installe la dernière version : `{ "password": "…" }` (mot de passe du compte, mêmes limites que la connexion). Répond 202 tout de suite ; téléchargement, contrôles et installation se suivent par `GET /updates`. Le serveur redémarre en fin d'installation : l'appel suivant peut échouer quelques secondes. Si la nouvelle version ne répond pas, l'ancienne est remise en service et `install.state` passe à `failed`. |

### Authentification

| Adresse | À quoi elle sert |
|---|---|
| `POST /auth/login` | Se connecter. Corps : `{ "username": "…", "password": "…" }`. Réponse : l'utilisateur et la fin de validité, plus le cookie. Après 5 échecs en 15 minutes depuis une même adresse : 429. Compte pas encore créé : 409 `SETUP_REQUIRED`. |
| `POST /auth/logout` | Se déconnecter (204, sans corps). Réussit même sans session. |
| `GET /auth/me` | Qui suis-je ? `{ "user": { "id": "account", "name" }, "expiresAt" }`. |
| `PUT /auth/password` | Changer le mot de passe. Corps : `{ "currentPassword", "newPassword" }` (12 caractères au moins). Réponse 204. Les **autres** sessions ouvertes sont fermées. Mot de passe actuel faux : 403 `INVALID_CURRENT_PASSWORD`. |
| `POST /auth/password-reset` | Sans connexion. Mot de passe oublié. Corps : `{ "phrase", "newPassword" }` : la phrase de secours (12 mots dans l'ordre, saisie tolérante). Réponse 200 : l'utilisateur, la fin de validité, et le cookie. Toutes les autres sessions sont fermées ; la phrase reste valable. Phrase fausse : 403 `RECOVERY_PHRASE_INVALID` ; mêmes limites d'essais que la connexion. |
| `POST /auth/password-reset/verify` | Sans connexion. Première étape : `{ "phrase" }` ; 204 si c'est la bonne phrase, rien n'est modifié. Phrase fausse : 403 `RECOVERY_PHRASE_INVALID` ; les échecs comptent dans la limite d'essais. |
| `GET /auth/recovery-phrase` | État de la phrase de secours : `{ "configured", "createdAt" }` (jamais la phrase). `configured` est faux juste après la migration 0014 : générer la phrase. |
| `POST /auth/recovery-phrase` | Nouvelle phrase de 12 mots. Corps : `{ "currentPassword" }`. Réponse 201 : `{ "words", "createdAt" }`, à noter tout de suite. L'ancienne phrase ne sert plus. Mot de passe faux : 403 `INVALID_CURRENT_PASSWORD`. |

### Premier lancement

| Adresse | À quoi elle sert |
|---|---|
| `GET /setup/status` | Sans connexion. `{ "accountCreated", "jellyfinConfigured", "jellyfinRequired", "historyImportPending" }` : le compte existe-t-il, la connexion Jellyfin est-elle enregistrée, est-elle obligatoire (`false` en mode démonstration), et la reprise d'un historique est-elle encore proposée. |
| `POST /setup/account` | Sans connexion, **une seule fois**. Corps : `{ "username", "password" }`, sans code. Réponse 201 : l'utilisateur, la fin de validité, la phrase de secours (`recoveryPhrase`, 12 mots, donnée une seule fois) et le cookie. La reprise d'un historique devient proposée. |
| `GET /setup/history-import` | `{ "pending", "restore" }` : l'étape est-elle encore proposée, et la reprise en cours ou la dernière (avec son message d'erreur `error`). |
| `POST /setup/history-import` | **Une seule fois**, juste après la création du compte (sinon 409 `CONFLICT`). Corps brut (`Content-Type: application/octet-stream`) : la sauvegarde SQL d'une autre installation, `.sql.gz` ou `.sql`, 2 Go au plus. Réponse 202 ; voir « Reprendre l'historique d'une autre installation » plus bas. |
| `POST /setup/history-import/skip` | Passer l'étape : l'utilisateur commence à zéro (204). |

### Paramètres

| Adresse | À quoi elle sert |
|---|---|
| `GET /settings/jellyfin` | Adresse du serveur Jellyfin et présence d'une clé (`hasApiKey`). La clé n'est **jamais** renvoyée. `source` : `database` (saisie dans l'application) ou `none`. |
| `PUT /settings/jellyfin` | Enregistrer l'adresse et la clé API. Corps : `{ "url": "http://127.0.0.1:8096/jellyfin", "apiKey": "…" }`. Sans `apiKey`, la clé déjà enregistrée est conservée. Le suivi en direct redémarre, et les synchronisations (catalogue complet, nouveautés, rattrapage par le journal d'activité) se lancent aussitôt (suivre leur avancement dans `GET /sync/status`). |
| `POST /settings/jellyfin/test` | Tester la connexion. Sans corps : la configuration enregistrée. Avec `url` (et éventuellement `apiKey`) : ces valeurs, sans rien enregistrer. Répond **toujours 200** ; le résultat est dans `ok` (`true` avec la version du serveur et ses avertissements `warnings`, en anglais, et `warningDetails`, leurs clés ; ou `false` avec un code d'erreur et sa `key`). |
| `GET /settings/stats` | Réglages des statistiques et état du calcul (voir ci-dessous). |
| `PUT /settings/stats` | Modifier un ou plusieurs réglages des statistiques. |
| `GET /settings/exclusions` | Utilisateurs exclus des statistiques et bibliothèques non suivies (voir ci-dessous). |
| `PUT /settings/exclusions` | Remplacer les deux listes d'exclusions. |

Réponse de `GET /settings/stats` :

```json
{
  "settings": { "minPlaySeconds": 30, "completionPercent": 90, "completionRemainingMinutes": 10, "resumeWindowHours": 4, "resumeMinPercent": 5, "resumeMaxDays": 30, "watchDate": "end", "timezone": "Europe/Paris", "version": 1 },
  "state": { "watchCount": 215, "outdatedCount": 0, "pendingSessionCount": 0, "rebuildRunning": false, "rebuildQueued": false }
}
```

| Réglage | Sens | Valeurs permises |
|---|---|---|
| `minPlaySeconds` | Durée jouée minimale d'un visionnage retenu | 0 à 3 600 secondes (entier) |
| `completionPercent` | Seuil « terminé » | 1 à 100 % |
| `completionRemainingMinutes` | Temps restant « terminé » (générique) : un média dont il reste au plus cette durée est aussi terminé, s'il a été vu à 75 % au moins. 10 par défaut | 0 à 30 min, entier (0 = jamais) |
| `resumeWindowHours` | Écart maximal pour regrouper deux sessions | 0 à 168 heures (0 = jamais) |
| `resumeMinPercent` | **Reprise par position** : au-delà de cet écart, une session qui démarre à au moins cette part du média continue le visionnage non terminé précédent ; en dessous, le média a été recommencé | 1 à 50 % (5 par défaut, seuil sous lequel Jellyfin ne garde pas la position) |
| `resumeMaxDays` | Délai maximal d'une reprise par position | 0 à 365 jours (30 par défaut ; 0 = jamais) |
| `watchDate` | Date d'un visionnage en plusieurs fois : jour, heure et période des statistiques, date et tri de l'historique par visionnage | `end` (fin de la dernière lecture, par défaut) ou `start` (début de la première) |
| `timezone` | Fuseau des dates et heures locales | nom IANA, par exemple `Europe/Paris` ou `UTC` |

Exemple de reprise par position : un film de 2 h regardé 45 min le lundi, puis repris à 45 min le vendredi, forme **un seul visionnage** (départ à 37 %, au-delà de 5 %, moins de 30 jours après). Recommencé au début le vendredi, il en forme deux. Les sessions importées de Jellystat ne sont regroupées ainsi que si elles repartent à ±10 min de l'endroit où la précédente s'est arrêtée (départ + durée, ou part vue × durée si son départ est inconnu) : Jellystat garde la position de départ de la dernière partie des lectures qu'il a fusionnées. Les applis Android notent souvent 0 au départ d'une reprise : quand un autre épisode de la série démarre dans les 10 min après la fin, la lecture est allée au bout et son départ est déduit (durée − temps joué). Les lectures rattrapées par le journal d'activité, sans position, ne suivent que `resumeWindowHours`.

`state` : `watchCount` = visionnages calculés ; `outdatedCount` = calculés avec d'anciens réglages (recalcul à venir) ; `pendingSessionCount` = lectures terminées pas encore prises en compte ; `rebuildRunning` / `rebuildQueued` = recalcul complet en cours ou en attente.

`PUT /settings/stats` n'attend que les champs à changer, par exemple `{ "completionPercent": 95 }`. La réponse ajoute `rebuildRequested: true` si un réglage a changé (recalcul lancé), `false` sinon. Un champ inconnu est refusé (400).

**Exclusions.** `GET /settings/exclusions` renvoie tous les utilisateurs (`excluded` : exclu des statistiques, `isAdministrator`, `archived`, `primaryImageTag` : photo de profil) et les bibliothèques présentes dans Jellyfin (`tracked` : suivie ; `supported` : `false` pour une bibliothèque jamais parcourue, comme l'audio, les livres ou les listes de lecture). Une bibliothèque supprimée de Jellyfin n'est pas listée et `PUT` ne change pas son état de suivi. `PUT /settings/exclusions` attend les **deux listes complètes** :

```json
{ "excludedUserIds": ["b2…"], "untrackedLibraryIds": [] }
```

Un utilisateur absent de la liste est réintégré ; une bibliothèque absente redevient suivie. Si quelque chose change, les statistiques sont recalculées entièrement (`rebuildRequested: true`). L'historique garde toutes les lectures : une exclusion ne retire que des statistiques. Une bibliothèque non suivie disparaît aussi du catalogue (`/items`). Un identifiant inconnu est refusé (400, liste dans `details`).

### Événements bruts

`GET /events` : les événements tels que reçus, du plus récent au plus ancien.

| Paramètre | Sens |
|---|---|
| `limit`, `before` | Pagination (voir §1) |
| `type` | `start`, `pause`, `resume`, `progress`, `stop`, `item_change`, `stream_change`, `gap`, `imported` |
| `sessionId` | Session de l'historique (nombre) |
| `jellyfinSessionId` | Session côté Jellyfin |
| `userId`, `itemId` | Utilisateur, média |

Chaque événement porte sa date (`occurredAt`), sa source (`websocket`, `polling`, `activity_log`, `jellystat_import`, `demo`), la position, l'état de pause, la méthode de lecture et `payload` : les données d'origine (`null` pour les progressions, pour limiter le volume).

### Direct

`GET /live/status` : état du suivi en temps réel.

- `realtime.mode` : `websocket` (abonnement Jellyfin), `polling` (interrogation régulière, mode de secours) ou `idle` (inactif : Jellyfin non configuré) ;
- `realtime.activePlaybacks` : lectures en cours ;
- `realtime.detail` : explication de l'état, en anglais ; `detailKey` et `detailParams` permettent de la traduire ;
- `events` : compteurs (reçus, enregistrés, doublons ignorés, rejetés, en attente, perdus).

`GET /live/sessions` : lectures en cours, pour la page « En direct » (interrogée toutes les 3 s).

- `realtime` : état du suivi (`mode`, `connected`, `lastSnapshotAt`, `detail`, `detailKey`, `detailParams`). Si le suivi est inactif, la liste peut être incomplète ;
- `sessions` : une entrée par lecture, de la plus récente à la plus ancienne :
  - `state` (`playing` ou `paused`), `positionTicks` (position, en ticks Jellyfin : 10 000 000 par seconde), `item.runtimeTicks` (durée du média) ;
  - `user`, `item`, `series` (pour un épisode ; son affiche convient mieux), `device` (nom, application et version) ;
  - `startedAt` et `playDurationMs` : début de la session et temps **réellement joué** jusqu'à maintenant, pauses exclues (`null` les toutes premières secondes, avant la création de la session) ; `sessionId` : la session correspondante dans `/history` ;
  - `playMethod` (`DirectPlay`, `DirectStream`, `Transcode`), `streams` (libellés Jellyfin des pistes vidéo, audio et sous-titres lues) et `transcoding` (codecs, résolution, débit, accélération matérielle, raisons ; `null` sans transcodage).

L'adresse IP du lecteur n'est jamais renvoyée. La réponse n'est jamais mise en cache (`Cache-Control: no-store`).

### Historique

| Adresse | À quoi elle sert |
|---|---|
| `GET /history` | Toutes les sessions, **même très courtes**, avec recherche, filtres, tri et pagination (voir ci-dessous). Réponse : `items` (la page) et `total`. Dans chaque session, `item.deleted` dit si le média a été supprimé de Jellyfin (ou n'est connu que par l'historique). |
| `GET /history/watches` | Les mêmes sessions, **regroupées par visionnage** : un film vu en deux fois ne fait qu'une ligne (voir ci-dessous). Mêmes paramètres que `GET /history`. Réponse : `items` (la page de visionnages) et `total`. |
| `GET /history/filters` | Valeurs à proposer dans les filtres : utilisateurs ayant au moins une session, applications et méthodes de lecture présentes. |
| `GET /history/{id}` | Une session et ses événements bruts (1 000 au plus), dans l'ordre chronologique. |
| `PATCH /history/{id}` | **Masquer** une session (`{ "hidden": true }`) ou la rendre visible (`{ "hidden": false }`). Rien n'est supprimé. Une session masquée sort des statistiques, recalculées aussitôt pour cet utilisateur et ce média, et de l'historique par défaut. Réponse : `{ "session": … }`. |
| `POST /history/hide` | Masquer (ou rendre visibles) **plusieurs** sessions : `{ "ids": [11, 12], "hidden": true }`, 1 à 500 identifiants. Les inconnus sont ignorés. Réponse : `{ "updated": 2 }` (sessions trouvées). |
| `DELETE /history/{id}` | **Supprimer définitivement** une session : elle disparaît de la base avec ses événements bruts, et les statistiques de cet utilisateur pour ce média sont recalculées. Réponse 204. 409 si la lecture est en cours ou en pause. Irréversible, sauf restauration d'une sauvegarde. |
| `POST /history/delete` | Supprimer définitivement **plusieurs** sessions, en une fois : `{ "ids": [11, 12, 13] }` (1 à 500). Les lectures en cours et les identifiants inconnus sont laissés. Réponse : `{ "deleted": 2, "skipped": 1 }`. |

Paramètres de `GET /history`, tous facultatifs et combinables :

| Paramètre | Effet |
|---|---|
| `limit`, `offset` | Taille de la page (50 par défaut, 200 au maximum) et nombre de sessions à sauter. |
| `sort`, `order` | Tri : `startedAt` (début, par défaut), `playDuration` (temps joué), `user` (nom), `item` (titre ; nom de la série pour un épisode). Sens : `desc` (par défaut) ou `asc`. |
| `q` | Recherche dans le titre du média, le nom de la série et le nom de l'utilisateur. Ni la casse ni les accents ne comptent : `serie` trouve « Série ». |
| `media` | Même recherche, mais dans le titre du média et le nom de la série seulement (pas dans l'utilisateur). Combinable avec `q`. |
| `userId` | Un ou plusieurs utilisateurs : répéter le paramètre (`?userId=b1…&userId=c2…`, 100 au plus, doublons ignorés). |
| `libraryId`, `mediaType`, `state` | Bibliothèque (celle de la session, ou à défaut celle du média) ; `Movie` ou `Episode` ; `active`, `paused`, `ended`, `interrupted`. |
| `itemId` | Un média ; pour une série ou une saison, toutes les lectures de ses épisodes. |
| `client`, `playMethod` | Application (valeur exacte, voir `/history/filters`) ; `DirectPlay`, `DirectStream` ou `Transcode`. |
| `from`, `to`, `since` | Sessions commencées entre deux jours locaux (fuseau des statistiques, bornes incluses), ou depuis un instant. |
| `includeShort` | `false` : retire les **lectures courtes**, celles dont le visionnage n'est pas compté dans les statistiques (sous la durée minimale, 30 s par défaut). Par défaut `true` : tout est renvoyé. |
| `hidden` | Sessions masquées : `exclude` (par défaut, absentes), `include` (avec les autres) ou `only` (seulement elles). |

Champs utiles d'une session : `user.primaryImageTag` (étiquette de la photo de l'utilisateur, à passer à `/images/users/{id}`, `null` sans photo ; aussi dans les utilisateurs de `/history/filters`), `playDurationMs` (temps joué), `pauseDurationMs`, `maxPositionTicks` et `runtimeTicks` (jusqu'où dans le média), `isEstimated` (valeurs estimées : import ou rattrapage), `hasGap` (période non observée), `endReason` (`stopped`, `item_changed`, `session_lost`, `backend_restart`, `imported`), `counted` (`true` : comptée dans les statistiques ; `false` : lecture courte ; `null` : pas rattachée à un visionnage, par exemple lecture en cours, utilisateur exclu ou session masquée), `hiddenAt` (date du masquage, `null` si la session est visible), `transcoding` (détail de la conversion pour une session `Transcode` ou `DirectStream`, au même format que dans `/live/sessions` : codecs, résolution, débit envoyés, `isVideoDirect` et `isAudioDirect` pour la vidéo ou l'audio transmis tels quels, accélération matérielle, `reasons` comme `AudioCodecNotSupported` ; `null` en lecture directe, ou quand Jellyfin ne l'a pas fourni : import sans détail, rattrapage).

**Historique par visionnage** (`GET /history/watches`) : les sessions d'un même utilisateur sur un même média sont regroupées comme dans les statistiques. Une session rejoint la précédente si elle commence moins de 4 heures après sa fin (réglage « fenêtre de reprise » de `/settings/stats`) et si le visionnage n'était pas encore terminé. Chaque élément donne :

- `key` : `w412` pour le visionnage 412, ou `s9051` pour la session 9051 restée seule (en cours, masquée, utilisateur exclu, bibliothèque non suivie : ces sessions ne sont rattachées à aucun visionnage) ;
- `watchId` : le numéro du visionnage, ou `null` ;
- `completed` : `true` si le visionnage est **terminé** selon la règle des statistiques (au moins 90 %, ou au plus 10 minutes restantes pour le générique : voir `/settings/stats`), `false` sinon, `null` sans visionnage ;
- `completion`, `completionEstimated` : part vue selon les statistiques (0 à 1, `null` sans visionnage ou sans durée connue) ; `completionEstimated: true` quand elle vient du temps joué ÷ durée, faute de position (import Jellystat, rattrapage) ;
- `watchedAt` : date du visionnage selon le réglage `watchDate` de `/settings/stats` : début de la première session affichée, ou fin de la dernière (session en cours : son dernier événement). Le tri `sort=startedAt` (par défaut) suit cette date ;
- `startedAt`, `playDurationMs` : début de la première session et durée cumulée ;
- `sessions` : les sessions, de la plus ancienne à la plus récente, au même format que `GET /history`.

Piège : les filtres portent sur **chaque session**. Un film commencé sur le téléviseur et repris sur le téléphone, filtré sur `client=Android TV`, ne montre que la session du téléviseur. `limit`, `offset` et `total` comptent des visionnages, pas des sessions ; le tri `playDuration` porte sur la durée cumulée.

**Exemple** : les épisodes de la série d'identifiant `d1…` regardés par Alice en novembre, du plus long au plus court, sans les lectures courtes :

```
GET /api/v1/history?itemId=d1…&userId=b1…&from=2026-11-01&to=2026-11-30&sort=playDuration&includeShort=false
```

Recherche, tri et filtres avancés : phase 14.

### Synchronisation

| Adresse | À quoi elle sert |
|---|---|
| `GET /sync/status` | Les tâches planifiées : dernière et prochaine exécution, dernier résultat, en cours ou en attente. |
| `GET /sync/runs` | Historique des exécutions (`job`, `limit` jusqu'à 100) avec leurs compteurs et erreurs. |
| `POST /sync/jobs/{name}/run` | Lancer une tâche tout de suite (202). 409 si elle est déjà en cours ou en attente. Possible même si la tâche est suspendue. |
| `PATCH /sync/jobs/{name}` | Régler une tâche (champs facultatifs) : `enabled` (`false` = suspendue), `intervalMinutes` (tâche à intervalle, dans ses bornes `intervalBounds`), `dailyHour` (tâche quotidienne, heure locale 0 à 23). La prochaine exécution est recalculée aussitôt. Réponse : `{ "job": … }`. |

| Tâche (`name`) | Rôle | Fréquence |
|---|---|---|
| `catalog_full` | Catalogue complet (utilisateurs, bibliothèques, films, séries…) | 24 h |
| `catalog_recent` | Nouveautés et modifications du catalogue | 1 h |
| `activity_reconcile` | Rattrapage des lectures manquées (journal d'activité de Jellyfin) | 15 min |
| `stats_rebuild` | Recalcul complet des statistiques | chaque nuit à 4 h (heure modifiable), et après un changement de réglage ou d'exclusion |
| `backup` | Sauvegarde de la base (SQL et JSONL), voir « Sauvegardes » | à 3 h (heure modifiable), chaque nuit, chaque lundi ou le 1er du mois |

Chaque tâche de `/sync/status` indique son rythme : `schedule` vaut `interval` (la tâche revient `intervalMinutes` après la fin de la précédente ; bornes dans `intervalBounds`) ou `daily` (chaque jour à `dailyHour`, heure locale du fuseau des statistiques). Exemples :

```
PATCH /api/v1/sync/jobs/catalog_recent   { "intervalMinutes": 30 }
PATCH /api/v1/sync/jobs/activity_reconcile   { "enabled": false }
PATCH /api/v1/sync/jobs/stats_rebuild   { "dailyHour": 5 }
```

Un réglage inadapté (intervalle d'une tâche quotidienne, heure d'une tâche à intervalle), hors bornes ou inconnu est refusé (400).

### Médias

| Adresse | À quoi elle sert |
|---|---|
| `GET /libraries` | Toutes les bibliothèques connues, triées par nom (archivées et non suivies comprises) : `id`, `name`, `collectionType` (`movies`, `tvshows`, `books`, `playlists`…), `isTracked`, `archived` ; leurs chiffres (`watchCount`, `totalPlayMs`, `userCount`, `lastWatchedAt`, et `lastWatchedTitle` : titre du dernier visionnage, le film ou la série d'un épisode) sur la période `from`, `to`, `since` (toutes périodes confondues sans filtre) ; leur contenu non archivé : `itemCounts` (médias par type), `sizeBytes` (taille des fichiers, en octets) et `contentRuntimeMs` (somme des durées des films et des épisodes, en ms). La somme des bibliothèques, plus la « Bibliothèque inconnue » de `/stats/overview`, est égale au total. |
| `GET /items` | Catalogue des films (`type=Movie`) ou des séries (`type=Series`), page par page (`limit` 1 à 100, 24 par défaut ; `offset` ; réponse `{ period, total, items }`). Recherche `q` dans le titre ; `libraryId` ; `sort` = `title` (par défaut), `plays`, `duration`, `added` (date d'ajout ; pour une série, celle de son **dernier épisode** ajouté : une nouvelle saison la fait remonter), `year`, `lastWatched` ; `order` = `asc` ou `desc` (par défaut : croissant pour le titre, décroissant sinon). Les chiffres de chaque entrée (`watchCount`, `totalPlayMs`, `userCount`, `lastWatchedAt`) suivent `from`, `to`, `since` ; ceux d'une série sont ceux de ses épisodes. Les médias supprimés de Jellyfin sont exclus sauf avec `includeDeleted=true`. |
| `GET /items/{id}` | Fiche d'un film, d'une série, d'une saison ou d'un épisode : année, durée (`runtimeTicks`), dates de sortie et d'ajout, note, classification, statut d'une série (`Continuing` en cours, `Ended` terminée), genres, `backdropImageTag` (fond d'écran), bibliothèque, série. Un film ou un épisode a son `file` : **nom du fichier seulement** (jamais le chemin, qui contient le dossier du compte sur le serveur), taille, conteneur, définition, débit et pistes (`streams` : vidéo, audio, sous-titres, avec le libellé de Jellyfin, la langue, le codec, pour la vidéo `videoRange` : plage dynamique `SDR`, `HDR10`, `HDR10Plus`, `DOVI`…, et pour l'audio `channels` : nombre de canaux, 6 pour du 5.1). Une série ou une saison a son `content` : saisons, épisodes, taille. `replacedBy` : pour une fiche supprimée de Jellyfin puis recréée, la fiche qui la remplace (`id`, `name`, `type`, `seriesId`), `null` sinon. 404 si inconnu. |
| `POST /items/{id}/merge` | **Rattacher une série, un film ou un épisode supprimé ou importé** à la fiche qui le remplace : corps `{ "targetId": "…" }`. Voir ci-dessous. Réponse `{ movedSessions, unmatchedSessions }`. |
| `GET /items/{id}/episodes` | Série : ses saisons (`seasons` ; une saison sans nom dans Jellyfin porte un nom calculé en anglais, « Season N » ou « Other episodes », signalé par `placeholder` : `season` ou `otherEpisodes`), chaque épisode avec ses chiffres de toutes les périodes (épisodes supprimés compris, signalés par `archived` ou `isPlaceholder`), `episodeCount` (épisodes présents dans Jellyfin) et `progress` : pour chaque utilisateur, épisodes vus, terminés, temps et dernier épisode commencé. 404 si ce n'est pas une série. |
| `GET /items/recently-added` | Films et épisodes récemment ajoutés à Jellyfin, du plus récent au plus ancien. Paramètres : `type` (`Movie` ou `Episode` ; absent = les deux), `limit` (1 à 50, 12 par défaut), `libraryId`. Un épisode indique sa série (`series`). |
| `GET /images/items/{id}/{type}` | Image d'un média relayée depuis Jellyfin : `type` = `Primary` (affiche), `Backdrop` (fond), `Thumb` (vignette) ou `Logo`. Paramètres : `tag` (version de l'image, fournie par les autres réponses : `primaryImageTag`) et `width` (largeur, arrondie à 80, 160, 240, 320, 480, 640, 960, 1280 ou 1920). |
| `GET /images/users/{id}` | Photo de profil d'un utilisateur (paramètre `tag`). |

**Médias recréés par Jellyfin.** Quand les fichiers d'une série ou d'un film sont supprimés puis remis (pack d'une saison complète, changement de bibliothèque…), Jellyfin crée une nouvelle fiche, avec de nouveaux identifiants ; l'ancienne est archivée avec ses lectures. Après chaque synchronisation du catalogue, l'application rattache d'elle-même l'ancienne fiche à la nouvelle quand **une seule** correspond : un identifiant IMDb, TMDB ou TVDB en commun (lus dans Jellyfin), sinon même nom, même année et même bibliothèque ; un identifiant contradictoire écarte la fiche. Sinon, `POST /items/{id}/merge` le fait à la main (`id` : la fiche supprimée ; `targetId` : une fiche présente du même type) :

- film ou épisode : toutes ses lectures passent sur la fiche choisie ;
- série : chaque épisode est retrouvé par son numéro de saison et d'épisode, sinon par son titre ; ses lectures passent sur le nouvel épisode. Un épisode sans équivalent garde les siennes (`unmatchedSessions`) ;
- les statistiques sont recalculées avant la réponse ; l'ancienne fiche indique `replacedBy`. Les événements bruts ne changent pas.

**Fiches minimales de l'import Jellystat.** Une lecture importée sous un ancien identifiant que Jellyfin ne connaît plus (fichier remplacé, épisode ajouté avant ses métadonnées) n'a qu'une fiche minimale, sans bibliothèque : elle reste hors statistiques. Après chaque synchronisation du catalogue, un film est rattaché au **seul** film présent du même titre (sans tenir compte des majuscules, des apostrophes ni des caractères invisibles) ; un épisode l'est si sa série porte le nom d'une seule série présente et si un seul épisode y porte son titre, ou, pour un nom générique « Épisode 4 », l'épisode 4 le plus récent diffusé avant la lecture. Les autres se rattachent avec `POST /items/{id}/merge`, épisode compris.

Erreurs : 404 si `id` est inconnu ; 409 si `id` n'est pas une série, un film ou un épisode supprimé ou importé, ou si `targetId` n'est pas une autre fiche présente du même type.

Les images ne sont pas stockées par l'application : le navigateur les garde en cache **un an** quand `tag` est fourni (il change quand l'image change), **une heure** sinon. Elles s'utilisent directement dans une balise `<img>` (le cookie de session suit). Réponses : l'image (200), 404 si elle n'existe pas (**toujours en mode démonstration**, qui n'a pas d'images), 503 si Jellyfin ne répond pas. Le SVG est refusé.

### Imports Jellystat

L'import se lance **depuis l'interface** (Paramètres → Données) ou **en ligne de commande** : `npm --prefix backend run import:jellystat -- --file <chemin> [--apply]`. Dans les deux cas : d'abord une simulation (rien n'est écrit), puis l'import réel ; rien n'est jamais dupliqué.

| Adresse | À quoi elle sert |
|---|---|
| `GET /imports` | Les 50 derniers imports (simulation `dry_run` ou import réel `apply`) avec leur rapport (`null` pendant l'import) et `canApply` (simulation importable) ; `current` : import en cours lancé depuis l'interface (`sha256` du fichier, `linesRead`). |
| `POST /imports` | Envoyer un export : corps brut, compressé (`Content-Type: application/gzip`) ou non (`application/x-ndjson`), nom d'origine dans `X-File-Name` (encodé). Réponse 202 : la **simulation** démarre en arrière-plan. 409 si un import est en cours, 413 au-delà de 200 Mo envoyés (2 Go décompressés). |
| `POST /imports/{id}/apply` | Importer réellement une simulation réussie dont le fichier est encore présent (202). Le fichier est supprimé après l'import. |
| `GET /imports/{id}` | Un import et ses 1 000 premières anomalies. |
| `DELETE /imports/{id}` | Retirer un import (ou une simulation) de la liste, avec ses anomalies (204). **Les lectures importées restent.** Le fichier envoyé est effacé quand plus aucun import ne s'y rapporte : une simulation retirée ne peut plus être importée. 409 pendant un import. |

Exemple d'envoi (depuis un terminal, fichier compressé à la volée) :

```
gzip -c jellystat.jsonl | curl -X POST "https://<serveur>/jellyfin-stat/api/v1/imports" \
  -H "X-Requested-With: jellyfin-stat" -H "Content-Type: application/gzip" \
  -H "X-File-Name: jellystat.jsonl" -b "<cookie de session>" --data-binary @-
```

### Sauvegardes

Chaque sauvegarde produit **deux fichiers compressés** (gzip) dans le dossier `BACKUP_DIR` du serveur :

- **SQL** (`.sql.gz`, produit par `mariadb-dump`) : toute la base, **restaurable** ;
- **JSONL** (`.jsonl.gz`) : export lisible des données (catalogue, lectures, événements, imports) ; une première ligne d'en-tête (`format`, `appVersion`, `schema`, `exportedAt`), puis une ligne par enregistrement : `{ "table": "playback_sessions", "row": { … } }`. Ni jetons de connexion, ni paramètres (clé API), ni statistiques (recalculables). Pour consulter ou réutiliser les données ailleurs : il ne se restaure pas.

| Adresse | À quoi elle sert |
|---|---|
| `GET /backups` | Réglages (`settings`), tâche planifiée `backup` (`job` : heure `dailyHour`, `nextRunAt`) et sauvegardes **présentes sur le serveur**, de la plus récente à la plus ancienne, une par sauvegarde : `id` (nom commun des fichiers), `createdAt`, `beforeRestore` (sauvegarde de sécurité prise avant une restauration), `imported` (envoyée depuis une autre installation, datée de sa réception), `beforeMigration` (prise au démarrage de l'image Docker avant d'appliquer des migrations : SQL seul, jamais supprimée par la rotation), `sql` et `jsonl` (`fileName`, `sizeBytes`, ou `null` si le fichier manque). Aussi : `lastFailure` (dernier échec, s'il n'y a pas de sauvegarde plus récente), `restore` (dernière restauration, avec son message d'erreur) et `databaseName` (à recopier pour restaurer). |
| `POST /backups` | Sauvegarder tout de suite (202, en arrière-plan). 409 si une sauvegarde est déjà en cours ou en attente. |
| `GET /backups/{id}/download?format=sql` | Télécharger un des deux fichiers (`format=sql` ou `format=jsonl`, obligatoire ; `application/gzip`, en pièce jointe). 404 si le fichier n'existe plus. |
| `POST /backups/{id}/restore` | **Restaurer** la sauvegarde (202, en arrière-plan) : corps `{ "confirm": "<nom de la base>" }`. Voir ci-dessous. |
| `DELETE /backups/{id}` | Supprimer une sauvegarde : ses deux fichiers (204). 409 pendant l'écriture d'une sauvegarde. |
| `GET /settings/backups` | `{ "settings": { "frequency": "daily", "retention": 5 } }`. |
| `PUT /settings/backups` | Modifier `frequency` (`daily` chaque nuit, `weekly` chaque lundi, `monthly` le 1er du mois) et/ou `retention` (1 à 60 sauvegardes gardées). L'heure se règle avec `PATCH /sync/jobs/backup` (`dailyHour`). |

L'identifiant d'une sauvegarde est le nom commun de ses fichiers, sans extension : `jellyfin-stat-<base>-AAAAMMJJ-HHMMSS` (date UTC), suivi de `-avant-restauration` pour une sauvegarde de sécurité, ou de `-importee` pour une sauvegarde envoyée depuis une autre installation (fichier SQL seul). La liste est lue dans le dossier des sauvegardes, pas dans la base : une restauration n'y change rien. Après chaque sauvegarde réussie, seules les `retention` plus récentes sont gardées, avec leurs deux fichiers ; une sauvegarde de sécurité ne déclenche pas cette rotation, et une sauvegarde importée n'est jamais supprimée par elle.

**Restauration** (`POST /backups/{id}/restore`), sans arrêter le backend :

1. vérifications, sans rien modifier : nom de la base recopié (400 `RESTORE_CONFIRMATION_INVALID`), fichier SQL présent (404), fichier produit par l'application et par une version qui n'est pas plus récente (409 `RESTORE_INCOMPATIBLE`), aucune sauvegarde, aucun import ni aucune autre restauration en cours (409 `CONFLICT`) ;
2. maintenance : toute l'API répond 503 `MAINTENANCE`, sauf `/health` et `/maintenance`. Le suivi en direct, les tâches planifiées et les statistiques sont suspendus ;
3. sauvegarde de sécurité de l'état actuel (`…-avant-restauration`) ;
4. chargement du fichier SQL, migrations manquantes appliquées ;
5. **toutes les sessions sont fermées** : il faut se reconnecter, avec le mot de passe en vigueur à la date de la sauvegarde. Les statistiques sont reconstruites, puis tout reprend.

Si une étape échoue après la sauvegarde de sécurité, celle-ci est rechargée : la base revient à son état d'avant (`rolledBack: true`) et la session reste ouverte. Suivre l'avancement avec `GET /maintenance` (`step` : `safety_backup`, `restore`, `migrate`, `stats`, `rollback`).

**Reprendre l'historique d'une autre installation** (`POST /setup/history-import`, dernière étape de l'assistant de premier lancement). Cas d'usage : installer l'application sur un nouveau serveur, relié au même Jellyfin, et y retrouver l'historique de l'ancien. Le fichier envoyé rejoint la liste des sauvegardes (`…-importee`), puis il est restauré comme ci-dessus (mêmes vérifications, maintenance, sauvegarde de sécurité, retour en arrière), avec trois différences :

- le **compte**, sa phrase de secours et les **sessions de connexion** de la nouvelle installation sont gardés : personne n'est déconnecté ;
- ses **paramètres** sont gardés (connexion Jellyfin, sauvegardes, mises à jour). Seuls viennent du fichier les réglages des statistiques et le curseur du journal d'activité de Jellyfin, pour que les lectures faites depuis la sauvegarde soient rattrapées ;
- un fichier refusé (pas une sauvegarde de l'application, version plus récente) est retiré de la liste.

Le catalogue, les utilisateurs, les appareils, les lectures, les événements, les imports et l'historique des synchronisations viennent du fichier. Suivre l'avancement avec `GET /maintenance`, puis lire le résultat (et le message d'erreur) avec `GET /setup/history-import`.

La restauration existe aussi en ligne de commande, backend arrêté : `npm run prod:backup-restore -- --file <fichier>` affiche ce qui serait restauré ; il faut ajouter `--confirm <nom de la base>` pour remplacer réellement le contenu de la base.

---

## 5. Les statistiques en détail

### Les filtres communs

Presque toutes les adresses `/stats/…` acceptent ces filtres, combinables :

| Filtre | Exemple | Sens |
|---|---|---|
| `from`, `to` | `from=2026-11-01&to=2026-11-30` | Période, dates locales incluses. Absentes = sans limite. |
| `userId` | `userId=b1a2…` | Un seul utilisateur |
| `itemId` | `itemId=c1d2…` | Un seul média : un film, un épisode, une **saison** ou une **série** (tous leurs épisodes) |
| `libraryId` | `libraryId=a1b2…` | Une seule bibliothèque |
| `mediaType` | `mediaType=Movie` | `Movie` (films) ou `Episode` (épisodes de séries) |
| `since` | `since=2026-11-22T20:00:00Z` | Visionnages **commencés depuis cet instant** (24 heures glissantes) ; combinable avec `from` et `to` |

Chaque réponse rappelle la période utilisée : `"period": { "from", "to", "since", "timezone" }`.

### Quelle adresse pour quelle question ?

| Je veux… | Adresse |
|---|---|
| Les grands totaux | `GET /stats/overview` |
| Le temps passé dans chaque bibliothèque | `GET /stats/overview` (champ `byLibrary`) |
| Les statistiques d'une seule bibliothèque | n'importe quelle adresse `/stats/…` avec `libraryId=…` |
| La liste des bibliothèques (noms et identifiants) | `GET /libraries` |
| Les totaux des 24 dernières heures | `GET /stats/overview?since=<maintenant moins 24 h>` |
| Les totaux du mois de novembre | `GET /stats/overview?from=2026-11-01&to=2026-11-30` |
| Les films les plus regardés | `GET /stats/top-media?type=Movie` |
| Les films sur lesquels on passe le plus de temps | `GET /stats/top-media?type=Movie&sort=duration` |
| Les séries les plus regardées | `GET /stats/top-media?type=Series` |
| Les épisodes les plus regardés | `GET /stats/top-media?type=Episode` |
| Films et séries dans un même classement | `GET /stats/top-media` |
| Les utilisateurs les plus actifs | `GET /stats/top-users` |
| Tous les utilisateurs, avec leurs chiffres et leur rang (même ceux qui n'ont rien regardé) | `GET /users` |
| Les applications utilisées | `GET /stats/top-clients` |
| Lecture directe ou transcodage | `GET /stats/play-methods` |
| Les genres préférés | `GET /stats/genres` |
| L'activité heure par heure (24 dernières heures) | `GET /stats/timeseries?granularity=hour` |
| L'activité jour par jour | `GET /stats/timeseries?granularity=day` |
| … semaine par semaine, mois par mois, année par année | `granularity=week`, `month`, `year` |
| Films et épisodes en deux courbes, par mois | `GET /stats/timeseries?granularity=month&groupBy=mediaType` |
| Une courbe par bibliothèque ou par utilisateur | `groupBy=library` ou `groupBy=user` |
| Quand regarde-t-on (jour × heure) | `GET /stats/heatmap` |
| Ce mois-ci par rapport au mois dernier | `GET /stats/compare?from=…&to=…&previousFrom=…&previousTo=…` |
| La fiche d'un utilisateur | `GET /users/{id}/stats` |
| La fiche d'un film, d'un épisode, d'une saison ou d'une série | `GET /items/{id}/stats` |
| La fiche d'une bibliothèque | `GET /libraries/{id}/stats` |
| Toutes les bibliothèques avec leur contenu, leur taille et leurs chiffres du mois | `GET /libraries?from=2026-11-01&to=2026-11-30` |
| Le catalogue des films, du plus regardé au moins regardé | `GET /items?type=Movie&sort=plays` |
| Chercher une série par son titre | `GET /items?type=Series&q=dinosaures` |
| La fiche complète d'un film (informations, fichier, pistes) | `GET /items/{id}` |
| Les saisons, les épisodes vus et la progression de chacun dans une série | `GET /items/{id}/episodes` |
| Rattacher les lectures d'une série, d'un film ou d'un épisode supprimé puis remis dans Jellyfin, ou venu de l'import Jellystat | `POST /items/{id}/merge` |
| Qui a regardé une série, et combien de temps | `GET /stats/top-users?itemId={id de la série}&sort=duration` |
| L'activité d'un film mois par mois | `GET /stats/timeseries?itemId={id}&granularity=month` |
| Les films ajoutés récemment | `GET /items/recently-added?type=Movie` |
| L'affiche d'un film (dans une balise `<img>`) | `GET /images/items/{id}/Primary?tag=…&width=240` |

### Vue d'ensemble — `GET /stats/overview`

```json
{
  "period": { "from": null, "to": null, "timezone": "Europe/Paris" },
  "totals": {
    "watchCount": 215, "totalPlayMs": 391140000, "completedCount": 54,
    "userCount": 6, "itemCount": 110,
    "firstWatchedAt": "2026-11-20T17:20:31.331Z", "lastWatchedAt": "2026-11-23T17:16:31.331Z"
  },
  "byMediaType": [
    { "mediaType": "Episode", "watchCount": 120, "totalPlayMs": 150000000 },
    { "mediaType": "Movie", "watchCount": 95, "totalPlayMs": 241140000 }
  ],
  "byLibrary": [
    { "libraryId": "a1b2…", "name": "Séries", "watchCount": 80, "totalPlayMs": 120000000 },
    { "libraryId": "c3d4…", "name": "Films", "watchCount": 60, "totalPlayMs": 150000000 },
    { "libraryId": null, "name": "Unknown library", "watchCount": 5, "totalPlayMs": 9000000 }
  ]
}
```

`watchCount` = visionnages retenus ; `completedCount` = dont terminés ; `userCount` = utilisateurs actifs ; `itemCount` = films et épisodes distincts.

`byLibrary` classe les bibliothèques du plus grand temps de visionnage au plus petit. « Unknown library » (`libraryId` nul, « Bibliothèque inconnue » dans l'interface française) regroupe les visionnages de médias **supprimés de Jellyfin**, connus seulement par l'import Jellystat : l'export ne dit pas dans quelle bibliothèque ils étaient. Elle est toujours en dernier, et la somme des bibliothèques est égale au total.

### Classements — `/stats/top-media`, `/stats/top-users`

| Paramètre | Valeurs | Par défaut |
|---|---|---|
| `type` (top-media seulement) | `Movie`, `Series`, `Episode` ; absent = films et séries mélangés | absent |
| `sort` | `plays` (nombre de visionnages) ou `duration` (temps passé) | `plays` |
| `limit` | 1 à 100 | 10 |

Chaque entrée de `top-media` contient le média (`media` : nom, type, année, `primaryImageTag` pour l'affiche, `isPlaceholder` si le média a disparu de Jellyfin), puis `watchCount`, `totalPlayMs`, `completedCount`, `userCount` et `lastWatchedAt`.

### Liste des utilisateurs — `GET /users`

**Tous** les comptes connus, y compris les archivés (supprimés de Jellyfin) et les exclus des statistiques, avec leurs chiffres sur la période : zéro s'ils n'ont rien regardé. Filtres : `from`, `to`, `since`, `libraryId`, `mediaType` (un `userId` éventuel est ignoré). Pas de pagination : la liste est complète.

```json
{
  "period": { "from": "2026-11-01", "to": "2026-11-30", "since": null, "timezone": "Europe/Paris" },
  "activeUserCount": 1,
  "items": [
    {
      "user": { "id": "b1a2…", "name": "Alice", "primaryImageTag": null, "archived": false, "isAdministrator": true, "excludedFromStats": false },
      "watchCount": 3, "totalPlayMs": 15660000, "completedCount": 2, "itemCount": 3,
      "lastWatchedAt": "2026-11-22T00:20:00.000Z",
      "rank": { "duration": 1, "plays": 1 }
    },
    {
      "user": { "id": "b2a2…", "name": "Bruno", "primaryImageTag": null, "archived": false, "isAdministrator": false, "excludedFromStats": true },
      "watchCount": 0, "totalPlayMs": 0, "completedCount": 0, "itemCount": 0, "lastWatchedAt": null,
      "rank": { "duration": null, "plays": null }
    }
  ]
}
```

- Ordre : du plus grand temps de visionnage au plus petit, puis par nom.
- `rank.duration` (par temps) et `rank.plays` (par nombre de visionnages) : 1 = premier. Les ex aequo partagent le rang et le suivant est décalé (1, 1, 3). `null` pour qui n'a rien regardé sur la période.
- `activeUserCount` = nombre d'utilisateurs ayant au moins un visionnage : c'est le `userCount` de `/stats/overview`. De même, la somme des `watchCount`, `totalPlayMs` et `completedCount` est égale aux totaux de `/stats/overview` avec les mêmes filtres.
- Un utilisateur exclu des statistiques a toujours des zéros : ses lectures restent dans `/history`.

### Répartitions — `/stats/top-clients`, `/stats/play-methods`

Elles comptent des **sessions** (un film repris sur deux appareils compte une session pour chacun) : `{ "key", "sessionCount", "totalPlayMs", "userCount" }`. `key` vaut `null` quand l'information est inconnue (lectures importées ou rattrapées). `limit` : 20 par défaut.

### Évolution — `GET /stats/timeseries`

| Paramètre | Valeurs | Par défaut |
|---|---|---|
| `granularity` | `hour`, `day`, `week`, `month`, `year` | `day` |
| `groupBy` | `none` (une courbe « Total »), `mediaType`, `library`, `user` | `none` |
| `from`, `to`, `since` | période | 24 heures (par heure), 30 jours, 12 semaines, 12 mois ou 5 ans jusqu'à maintenant |

```json
{
  "period": { "from": "2026-11-09", "to": "2026-11-23", "timezone": "Europe/Paris" },
  "granularity": "week",
  "groupBy": "mediaType",
  "periods": ["2026-W46", "2026-W47", "2026-W48"],
  "series": [
    { "key": "Movie", "label": "Movies", "values": [ { "watchCount": 1, "totalPlayMs": 3600000 }, { "watchCount": 2, "totalPlayMs": 12060000 }, { "watchCount": 0, "totalPlayMs": 0 } ] },
    { "key": "Episode", "label": "Shows", "values": [ { "watchCount": 0, "totalPlayMs": 0 }, { "watchCount": 0, "totalPlayMs": 0 }, { "watchCount": 2, "totalPlayMs": 4500000 } ] }
  ]
}
```

- `periods` donne l'axe horizontal : `2026-11-23T14` (heure locale), `2026-11-23` (jour), `2026-W48` (semaine ISO, du lundi au dimanche), `2026-11` (mois), `2026` (année).
- Par heure : de `since` (ou de `from` à minuit, sinon il y a 24 heures) jusqu'à maintenant (ou la fin de `to`). Par jour, semaine, mois ou année, `since` seul fixe la première date.
- Chaque courbe a **exactement une valeur par période**, dans le même ordre ; une période sans lecture vaut 0.
- Au-delà de 1 000 périodes (par exemple 3 ans jour par jour) : 400, choisir une granularité plus large.

### Carte de chaleur — `GET /stats/heatmap`

Toujours **168 cases** (7 jours × 24 heures) : `{ "dow", "hour", "watchCount", "totalPlayMs" }`, avec `dow` de 1 (lundi) à 7 (dimanche) et `hour` de 0 à 23, heure locale de **début** du visionnage.

### Comparaison — `GET /stats/compare`

- `from` et `to` sont **obligatoires** : la période étudiée.
- `previousFrom` et `previousTo` (à donner ensemble) : la période de référence. Sans eux, l'API prend la période de même durée juste avant (`from=2026-11-21&to=2026-11-23` est comparé au 18–20 novembre).
- Réponse : les totaux des deux périodes, et `change` = l'évolution en % (`300` = trois fois plus ; `-50` = moitié moins ; `null` si la période de référence est vide).

### Genres — `GET /stats/genres`

`items` : `{ "genre", "watchCount", "totalPlayMs" }`, du plus regardé au moins regardé (`limit` 20 par défaut) ; `withoutGenre` : visionnages de médias sans genre.

### Fiches — `/users/{id}/stats`, `/items/{id}/stats`, `/libraries/{id}/stats`

Chaque fiche renvoie l'élément, ses totaux (`totals`) et quatre fenêtres (`windows`) :

```json
"windows": [
  { "key": "today", "watchCount": 0, "totalPlayMs": 0 },
  { "key": "last7Days", "watchCount": 2, "totalPlayMs": 12060000 },
  { "key": "last30Days", "watchCount": 3, "totalPlayMs": 15660000 },
  { "key": "all", "watchCount": 3, "totalPlayMs": 15660000 }
]
```

- `/items/{id}/stats` accepte un film, un épisode, une **saison** ou une **série** (statistiques de tous leurs épisodes).
- `/libraries/{id}/stats` ajoute `itemCounts` : nombre de médias par type (`Movie`, `Series`, `Season`, `Episode`).
- Identifiant inconnu : 404 ; identifiant mal formé : 400.

---

## 6. Les pièges à connaître

1. **`type` et `mediaType` ne sont pas la même chose.** Le filtre `mediaType` (partout) n'accepte que `Movie` ou `Episode`. Le paramètre `type` (classement `/stats/top-media` seulement) accepte en plus `Series`, qui regroupe les épisodes par série.
2. **Une série se compte en épisodes vus.** Dans `top-media?type=Series`, une série dont on a vu 10 épisodes compte 10 visionnages.
3. **Un média peut avoir plusieurs genres.** Un film « Drame » et « Comédie » compte dans les deux : la somme des genres dépasse le total. Les épisodes prennent les genres de leur série.
4. **Un visionnage appartient au jour de son début.** Un film commencé à 23 h 30 et fini à 1 h compte entièrement pour le premier jour.
5. **Les dates de période sont locales, les instants sont en UTC.** `from=2026-11-23` désigne le 23 novembre à Paris ; `lastWatchedAt: "2026-11-22T23:20:00.000Z"` est le 23 novembre à 0 h 20 à Paris.
6. **Les lectures courtes et en cours ne sont pas dans les statistiques**, mais elles sont dans `/history`. Une lecture terminée apparaît dans les statistiques en moins d'une minute.
   La durée minimale s'applique au **visionnage**, pas à chaque session : une session de 10 s suivie, peu après, de la suite du même film fait partie d'un visionnage compté. Elle n'est donc pas « courte » et reste visible avec `includeShort=false`.
7. **Classements par sessions ou par visionnages.** `top-clients` et `play-methods` comptent des sessions ; tous les autres comptent des visionnages.
8. **Bibliothèque et type ne se recoupent pas forcément.** `byMediaType` compte les films et les épisodes ; `byLibrary` suit vos bibliothèques Jellyfin. Un dessin animé rangé dans « Films Animé » est un `Movie` : il compte dans « Films » côté type, et dans « Films Animé » côté bibliothèque. Filtrer par `libraryId` ne garde pas les visionnages de bibliothèque inconnue.
9. **Une série se mesure en épisodes.** `/items?type=Series` et `itemId={série}` comptent les visionnages de ses épisodes : « 5 visionnages » = 5 épisodes vus (un épisode revu compte deux fois). La progression (`/items/{id}/episodes`) compte, elle, des épisodes **distincts**.
10. **Le chemin des fichiers n'est jamais renvoyé.** Seul le nom du fichier (`fileName`) l'est.
11. **Masquer ou supprimer.** Une session masquée (`PATCH /history/{id}`, `POST /history/hide`) disparaît des statistiques et de `/history`, mais reste en base avec ses événements : `hidden=only` la retrouve, `{ "hidden": false }` la rétablit. Une session supprimée (`DELETE /history/{id}`, `POST /history/delete`) est effacée pour de bon, événements compris ; une lecture importée de Jellystat puis supprimée revient si l'on importe de nouveau le même export. Les exclusions d'utilisateurs ou de bibliothèques ne touchent pas à l'historique.
12. **`PUT /settings/exclusions` remplace les listes.** Envoyer seulement l'utilisateur à exclure réintègre tous les autres : relire d'abord `GET /settings/exclusions`.
13. **Créer le compte aussitôt.** Tant que le compte n'existe pas, n'importe qui pouvant joindre l'application peut le créer : le faire juste après le premier démarrage, avant d'ouvrir l'accès sur Internet.
14. **Une sauvegarde n'est pas une archive éternelle.** La rotation supprime les sauvegardes les plus anciennes : téléchargez celles à garder. Seul le fichier `.sql.gz` se restaure.
15. **Une restauration ferme toutes les sessions.** Après `POST /backups/{id}/restore`, le cookie de session ne vaut plus rien : suivre la fin avec `GET /maintenance` (public), puis se reconnecter avec le mot de passe de la date de la sauvegarde.

---

## 7. Lire la spécification OpenAPI

[`backend/openapi.yaml`](../backend/openapi.yaml) décrit chaque adresse, chaque paramètre et chaque réponse possible, avec un exemple.

- C'est un fichier texte (YAML) lisible directement ; des extensions VS Code et des outils comme Swagger UI l'affichent sous forme de documentation navigable.
- Bruno propose l'import d'une spécification OpenAPI comme nouvelle collection. **Non testé avec ce fichier** (OpenAPI 3.1) : la collection `bruno/` du dépôt reste la référence pour les tests.
- Un fichier OpenAPI peut aussi alimenter un générateur de client typé pour le frontend (à décider plus tard).

Le fichier a été vérifié le 23/11/2026 (phase 12) : les 34 adresses du code y figurent, et les réponses réelles des 34 opérations (64 appels, erreurs comprises) respectent les schémas décrits. Le 24/11/2026, `GET /libraries`, le champ `byLibrary` et le filtre `libraryId` de `/history` y ont été ajoutés (35 opérations) ; leurs réponses sont vérifiées par les tests d'intégration, pas encore par un appel réel à travers le serveur. Le 24/11/2026 (phase 14), `/history` a reçu la recherche, les filtres, le tri et la pagination par page, et `GET /history/filters` a été ajouté (37 opérations au total, toutes présentes dans le fichier) ; ces réponses ont été appelées à travers le serveur réel, sur une base temporaire contenant l'import Jellystat. Au 26/11/2026 (phase 24) : 56 opérations, toutes présentes dans le fichier (inventaire des routes sans écart), et chacune a sa requête dans la collection Bruno.

**Règle du projet** : chaque nouvel endpoint, ou chaque modification d'un endpoint, met à jour `backend/openapi.yaml`, ce guide et la collection Bruno.
