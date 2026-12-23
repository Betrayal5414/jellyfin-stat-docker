# Collection Bruno : API Jellyfin Stat

Requêtes prêtes à l'emploi pour tester l'API REST du backend, avec leurs tests automatiques.
Pour comprendre l'API : guide [`doc/API.md`](../doc/API.md) ; référence technique : [`backend/openapi.yaml`](../backend/openapi.yaml).
Format : fichiers `.bru`, pris en charge par Bruno (application et CLI). Validée avec `@usebruno/cli` 4.3.0.

## Avant de commencer : créer le compte

Rien n'est à écrire dans `backend/.env` pour se connecter. Le compte de l'application se crée
au **premier lancement**, dans l'interface :

1. Démarrer le backend (`npm run backend:dev`) et le frontend (`npm start`).
2. Ouvrir <http://localhost:4200> : l'assistant « Premier lancement » s'affiche.
3. Recopier le **code de configuration** affiché dans le terminal du backend
   (`Code de configuration à saisir dans l'assistant : ABCD-EFGH-JKLM`), choisir un identifiant
   et un mot de passe (12 caractères au moins).
4. Saisir l'adresse de Jellyfin et sa clé API (*Tableau de bord* → *Avancé* → *Clés API*).

Ce sont cet identifiant et ce mot de passe que Bruno utilise (secrets `username` et `password`).

**Ne jamais écrire de valeur dans les fichiers `bruno/environments/*.bru`** : ils sont versionnés
et ne doivent contenir que les noms des variables.

## Ouvrir la collection

1. Installer Bruno : <https://www.usebruno.com/downloads>.
2. *Open Collection* → choisir ce dossier `bruno/`.
3. Choisir l'environnement **Local** (en haut à droite).
4. Renseigner les secrets de l'environnement (*Environments* → *Local*) :
   - `username` : identifiant du compte créé au premier lancement ;
   - `password` : son mot de passe ;
   - `jellyfinUrl` : adresse du serveur Jellyfin, avec son sous-chemin (ex. `https://<votre-serveur>/jellyfin`) ;
   - `jellyfinApiKey` : clé API créée dans Jellyfin (*Tableau de bord* → *Clés API*).

   Les valeurs des secrets restent dans Bruno, sur votre poste. Elles ne sont jamais écrites
   dans les fichiers du dépôt : seuls les noms des variables y figurent.
5. Démarrer le backend (`npm run backend:dev`), puis exécuter les requêtes.

Le cookie de session renvoyé par **Connexion** est conservé par Bruno et envoyé automatiquement
aux requêtes suivantes.

## Environnements

| Environnement | `baseUrl` | Usage |
|---|---|---|
| Local | `http://127.0.0.1:3000/api/v1` | Backend lancé sur le poste (`PORT=3000`) |
| Production | secret, à renseigner : `https://<votre-serveur>/jellyfin-stat/api/v1` | Serveur de production (non versionné : l’URL révèle le serveur) |

## Exécuter toute la collection en ligne de commande

Depuis la racine du projet, backend démarré :

```bash
read -s -p "Mot de passe : " PW; echo
read -s -p "Clé API Jellyfin : " KEY; echo
npm run api:test -- --env-var username=VOTRE_IDENTIFIANT --env-var "password=$PW" \
  --env-var "jellyfinUrl=https://VOTRE_SERVEUR/jellyfin" --env-var "jellyfinApiKey=$KEY"
unset PW KEY
```

Ordre d'exécution :

1. *Système* : santé, accès refusé sans session, état du premier lancement (le compte doit exister), seconde création du compte refusée, phrase de secours fausse refusée (vérification seule, puis mot de passe oublié) ;
2. *Authentification* : connexion, session, informations système, mot de passe trop court refusé, état de la phrase de secours, nouvelle phrase refusée faute du bon mot de passe (la phrase en cours reste valable) ;
3. *Paramètres* : enregistrer, lire et tester la connexion Jellyfin ; lire et réenregistrer les exclusions (sans rien changer), exclusion inconnue refusée ;
4. *Événements bruts* : derniers événements de lecture enregistrés ;
5. *Direct* : état du suivi en temps réel (mode, lectures en cours, compteurs), puis détail des lectures en cours ;
6. *Historique* : sessions de lecture reconstituées, détail de la plus récente avec ses événements, sessions d'une bibliothèque, historique regroupé par visionnage ; masquage de la plus récente, liste des sessions masquées, puis retour à l'état visible ; masquage en lot puis retour à l'état visible ; suppression d'une session inconnue et suppression en lot vide refusées (aucune donnée effacée) ;
7. *Synchronisation* : état des tâches, lancement des nouveautés, historique des exécutions, réglage d'une tâche (mêmes valeurs : rien ne change), réglage invalide refusé ;
8. *Imports* : imports Jellystat déjà lancés, rapport détaillé du plus récent, envoi d'un export minimal (simulation seule, rien n'est écrit), envoi d'un type non accepté et import d'une simulation inconnue refusés ; retrait d'un import inconnu refusé ;
9. *Sauvegardes* : liste, réglages (relus puis réenregistrés à l'identique), réglage invalide refusé, téléchargement du fichier SQL de la plus récente, lancement d'une sauvegarde, suppression d'une sauvegarde inconnue refusée, restauration refusée faute de bonne confirmation (rien n'est restauré), état de la maintenance, état de la reprise d'un historique, reprise refusée hors du premier lancement ;
10. *Statistiques* : une requête par question, en sous-dossiers (voir ci-dessous) ;
11. *Catalogue* : films et épisodes ajoutés récemment, affiche du premier film (image relayée depuis Jellyfin ; 404 en mode démonstration), image invalide refusée, liste des bibliothèques (contenu, taille, chiffres), catalogue des films et des séries, fiche d'un film, épisodes et progression d'une série, photo d'un utilisateur ;
12. *Fin de session* : déconnexion, vérification de la révocation.

Attention : *Enregistrer la connexion Jellyfin* écrit la configuration dans la base visée par
l'environnement. *Statistiques › Paramètres › Enregistrer les paramètres* renvoie les valeurs
qu'il vient de lire : il ne change rien tant que vous ne modifiez pas son corps (une valeur
différente relance le calcul des statistiques, sans toucher à l'historique).

La ligne de commande n'exécute les sous-dossiers qu'avec l'option `-r` (déjà incluse dans
`npm run api:test`).

## Le dossier *Statistiques*

Chaque requête répond à une question ; son onglet *Docs* explique ce qu'elle renvoie et les
paramètres à modifier. Les dates (aujourd'hui, 1er du mois, 30 derniers jours, mois précédent) sont
calculées automatiquement par le script du dossier *Statistiques* (ainsi que l'instant « il y a 24 heures » du paramètre `since`). Les identifiants utilisés par
*Fiches* et *Exemples de filtres* sont ceux du premier de chaque classement : exécuter d'abord
*Classements* et *Évolution*.

| Sous-dossier | Requêtes |
|---|---|
| 1. Paramètres | lire, enregistrer (à l'identique), saisie invalide refusée |
| 2. Vue d'ensemble | 24 dernières heures, depuis toujours, mois en cours, 30 derniers jours, films seulement, épisodes seulement, par bibliothèque |
| 3. Classements | films (visionnages, temps passé), séries (visionnages, temps passé), épisodes, films et séries mélangés, utilisateurs les plus actifs, liste de tous les utilisateurs du mois (avec leur rang), applications, méthodes de lecture, genres |
| 4. Évolution dans le temps | par heure (24 h), par jour, semaine, mois, année ; films et épisodes par mois ; par bibliothèque ; par utilisateur ; période choisie |
| 5. Habitudes et comparaisons | carte de chaleur (tout, séries), 7 derniers jours contre les 7 précédents, mois en cours contre mois précédent |
| 6. Fiches | un utilisateur, un film, une série, une bibliothèque |
| 7. Exemples de filtres combinés | séries préférées d'un utilisateur ce mois-ci, activité d'un utilisateur par jour, films d'une bibliothèque sur 30 jours, genres d'un utilisateur |

## Règle du projet

Chaque nouvel endpoint de l'API est ajouté à cette collection, dans le dossier de son domaine,
avec au moins un test sur le statut HTTP et sur la forme de la réponse, et documenté dans
`backend/openapi.yaml` et `doc/API.md`.
