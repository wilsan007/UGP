# Suivi des dons — UGP

Suivi des dons reçus et des projets qu'ils financent. Le plan complet est dans
[PLAN_IMPLEMENTATION.md](PLAN_IMPLEMENTATION.md) ; il se lit en entier avant de coder.

| Dossier | Contenu |
|---|---|
| `plan/` | Référence **testée**, en lecture seule : SQL (rôles, 27 tables, RLS, règles, tests) et noyau Django |
| `backend/` | Copie du noyau Django (`plan/noyau`), là où s'écrit le serveur |
| `infra/` | Base PostgreSQL 16 de développement (Docker), préparation des rôles, `nginx.conf` de production |
| `SECURITE.md` | Tableau du §11 : chaque menace, sa parade et sa preuve |
| `frontend/` | Interface React (lot 3 ; écrans Tableau de bord, Dons, Projets, PTBA, Décaissements, mises à jour trimestrielles, Besoins de financement avec les taux de change, notifications et Administration ; lots 4 à 10) |

## Installation (lot 0)

Prérequis : Docker, [uv](https://docs.astral.sh/uv/), Node 24, Git.

```bash
# 1. La base de développement : 127.0.0.1:55600, volume nommé ugp-db-data
cd infra
cp .env.example .env          # puis remplir les trois mots de passe (openssl rand -hex 24)
docker compose up -d
./initialiser.sh              # bases ugp et test_ugp, rôles, mots de passe, droits

# 2. Le serveur
cd ../backend
cp .env.example .env          # puis remplir : SECRET_KEY, DATABASE_URL, DATABASE_OWNER_URL
UGP_ROLE=proprietaire uv run python manage.py migrate
UGP_ROLE=proprietaire uv run python manage.py createcachetable
```

```bash
# 3. L'interface : http://localhost:5173 (le serveur doit tourner sur le port 8000)
cd backend && uv run python manage.py runserver      # dans un premier terminal
cd frontend && npm ci && npm run dev                 # dans un second
```

Port 8000 déjà pris par un autre projet : `runserver 8001` d'un côté, `UGP_API=http://127.0.0.1:8001 npm run dev` de l'autre.

`UGP_ROLE=proprietaire` n'est posé qu'à la main, pour `migrate`, l'amorçage et les tests.
Le serveur, lui, tourne toujours sous `ugp_app` et refuse de démarrer avec un rôle qui
contournerait la RLS.

## Commandes

| Commande | Rôle |
|---|---|
| `manage.py amorcer` | Devises, organisation, entité centrale, circuit à trois étapes, premier administrateur (mot de passe affiché une fois) |
| `manage.py donnees_demo` | 4 ministères, 6 dons, 8 projets, PTBA, rapports et décaissements fictifs (refuse si `DEBUG` est faux) |
| `manage.py alertes` | Alertes du jour pour chaque compte actif (sous `ugp_app` : la RLS borne chaque compte) |
| `manage.py purger_fichiers` | Efface les pièces jointes sans ligne en base, vieilles de plus de 24 h |
| `manage.py donnees_charge` | 200 dons, 500 projets, 20 000 décaissements fictifs pour mesurer le tableau de bord |

`amorcer`, `donnees_demo` et `purger_fichiers` se lancent avec `UGP_ROLE=proprietaire`.

## Import de listes (Excel/CSV)

Les **dons**, les **projets** et les **donateurs** s'importent depuis un tableur (`.xlsx` ou `.csv`) par le
bouton « Importer » de leur écran (gestionnaire ; administrateur aussi pour les donateurs). Le modèle à
remplir se télécharge depuis l'écran : il donne les colonnes, un exemple, et une feuille « Notice » avec
les valeurs acceptées. Le donateur, l'entité et le domaine se désignent par leur **code**.

Deux temps, comme la reprise de TOMOTO :

1. **Contrôler** lit le fichier et dit chaque refus (ligne, colonne, motif) **sans rien écrire** ;
2. **Importer** n'est proposé que si aucune ligne n'est refusée ; le serveur refait le même contrôle.

Une ligne refusée et **rien n'est importé**. Chaque ligne passe par le sérialiseur de la saisie
(`DonSaisie`, `ProjetSaisie`, `DonateurSaisie`) puis par les déclencheurs : aucune règle n'est
contournée. Un don importé est un **brouillon** : son activation suit le chemin habituel (convention
jointe). 2 000 lignes au plus, 10 Mo au plus.

| Adresse | Rôle |
|---|---|
| `GET /api/imports/<donateurs\|dons\|projets>/modele.xlsx` | le modèle à remplir |
| `POST /api/imports/<genre>?controler=1` | le rapport de contrôle, sans écriture |
| `POST /api/imports/<genre>` | l'import, tout ou rien (422 avec le rapport en cas de refus) |

## Plusieurs organisations (tenants)

Une organisation est un tenant : ses bailleurs, dons, projets, documents, comptes et audit ne se voient que d'elle.
La base l'impose (RLS forcée sur `org_id`, clés étrangères bornées à l'organisation), pas seulement l'API. Aucune route
web ne crée ni ne suspend une organisation ; un courriel ne sert qu'à un compte, toutes organisations confondues.

| Commande | Rôle | Effet |
|---|---|---|
| `manage.py creer_organisation --nom … --admin … [--gestionnaire …]` | `UGP_ROLE=proprietaire` | Un tenant vide, son circuit, ses comptes (mots de passe provisoires affichés une fois) |
| `manage.py charger_portefeuille --gestionnaire … --classeur pip.xlsx [--piece etude.docx]` | `ugp_app` | Les conventions d'un PIP et ses documents, tout ou rien |
| `manage.py suspendre_organisation <id> [--rouvrir]` | `UGP_ROLE=proprietaire` | Ferme ou rouvre l'accès du tenant, sans rien effacer |

## Base Supabase (distante)

Le site peut tourner sur une base Supabase (PostgreSQL managé). Trois différences avec la base locale :

| Sujet | Base locale (Docker) | Supabase |
|---|---|---|
| Rôles | `ugp_owner` (BYPASSRLS) + `ugp_app` | `postgres` migre et amorce (il contourne déjà la RLS) ; `ugp_app`, créé par `infra/supabase_roles.sql`, sert le site |
| Connexion | `127.0.0.1:55600` | pooler `aws-1-eu-west-1.pooler.supabase.com` : port **5432** (session) pour les migrations, **6543** (transaction) pour le site |
| Réglages | — | `POOLER=1` (pas de requêtes préparées nommées), `DB_SSLMODE=require` |

`infra/supabase_roles.sql` ne touche pas au schéma `public` (l'API REST de Supabase s'en sert) et crée
`ugp_owner` seulement si le compte `postgres` en a le droit ; sinon le propriétaire reste `postgres`.

1. Écrire le mot de passe dans `backend/.env.supabase` (`0600`, ignoré par git), sans qu'il passe par
   l'historique du shell ni par un chat :

```sh
cd backend && umask 077 && printf 'Mot de passe Supabase : ' && read -rs MDP && echo && \
  MDP_ENCODE=$(MDP="$MDP" python3 -c 'import os,urllib.parse;print(urllib.parse.quote(os.environ["MDP"], safe=""))') && \
  printf 'SUPABASE_MDP=%s\nSECRET_KEY=%s\n' "$MDP_ENCODE" "$(openssl rand -hex 40)" > .env.supabase && \
  unset MDP MDP_ENCODE && chmod 600 .env.supabase && ls -l .env.supabase
```

2. `./supabase.sh` : rôles, schéma, migrations 0001 → 0006, puis `check --database default` sous
   `ugp_app` (le rôle du site ne doit pas pouvoir contourner la RLS). Les mots de passe de `ugp_owner`
   et d'`ugp_app` sont tirés au hasard à la première exécution et ajoutés à `backend/.env.supabase`.

3. Modes courts, une fois la base en place :

```sh
./supabase.sh verifier   # contrôles seuls (rôle du site, search_path, check --database)
./supabase.sh amorcer    # devises, organisation, circuit, premier administrateur (mot de passe affiché une fois)
./supabase.sh demo       # jeu de démonstration fictif (4 ministères, 6 dons, 8 projets)
./supabase.sh servir     # API locale sur 127.0.0.1:8000, branchée sur Supabase avec ugp_app
```

Pour l'interface contre cette base : `cd frontend && UGP_API=http://127.0.0.1:8000 npm run dev`.

Le mot de passe provisoire du premier administrateur peut être gardé hors du dépôt dans
`backend/.amorcer.txt` (`0600`, ignoré par git) ; à supprimer après la première connexion.

## Mise en ligne (Fly.io)

L'application tourne sur **https://ugp.fly.dev** : un seul conteneur, nginx sert l'interface et relaie
`/api` vers gunicorn ; la base est celle de Supabase (rôle `ugp_app`).

| Élément | Valeur |
|---|---|
| App / région | `ugp` · `fra` (Francfort, au plus près de Supabase en `eu-west-1`) |
| Machine | 1 × shared-cpu-1x, 1 Go ; s'arrête après inactivité (`min_machines_running = 0`) |
| Volume | `ugp_fichiers` (1 Go) monté sur `/srv/ugp/fichiers` : les pièces jointes |
| Secrets Fly | `SECRET_KEY`, `DATABASE_URL` (rôle `ugp_app`) — jamais dans `fly.toml` |
| Contrôle de santé | `GET /api/sante` toutes les 30 s |
| Jeton d'API | `infra/.env.fly` (`0600`, ignoré par git) |

```sh
fly deploy -a ugp        # construit l'image (Vite + Python) et remplace la machine
fly logs -a ugp          # journaux
fly ssh console -a ugp   # console dans le conteneur
```

Le conteneur tourne **sans root** (utilisateur `ugp`), n'écrit que dans `/tmp` et le volume des pièces
jointes, et refuse de démarrer si `manage.py check --database default` échoue (le rôle doit être
`ugp_app`, sans BYPASSRLS). ClamAV est installé dans l'image : sans base à jour, un dépôt de pièce
jointe est refusé (§8.3). Les en-têtes du §11 sont posés par le nginx du conteneur.

### Double facteur suspendu pendant la recette

Le plan (§5) rend le code à usage unique obligatoire pour `administrateur`, `gestionnaire`, `decideur`
et `responsable_entite`. Il est **suspendu sur Fly le temps de la recette** :

```sh
fly secrets set DOUBLE_FACTEUR=0 -a ugp      # suspend ; le défaut du code reste : obligatoire
fly secrets unset DOUBLE_FACTEUR -a ugp      # rétablit l'obligation (redémarre la machine)
```

Tant qu'il est suspendu, un mot de passe suffit pour ces quatre rôles : ne pas laisser l'adresse
ouverte. Preuves : `test_lot11.py::test_le_double_facteur_peut_etre_suspendu_par_reglage` (effet du
réglage) et `test_noyau.py::test_double_facteur_exige_puis_active` (le défaut reste l'obligation).

## Vérifications

```bash
./plan/sql/verifier.sh        # la base, sur un conteneur jetable
./backend/verifier.sh         # le noyau Django, sur un conteneur jetable
```

```bash
cd frontend
npm run typecheck && npm run lint && npm test && npm run build
```

Les mêmes commandes tournent en intégration continue (`.github/workflows/ci.yml`).

Pour lancer `pytest` contre la base de développement, il faut viser `test_ugp`
(les tests refusent de tourner sur une base dont le nom ne commence pas par `test_`) :

```bash
cd backend
set -a && . ./.env && set +a
export DATABASE_URL="${DATABASE_URL%/ugp}/test_ugp" DATABASE_OWNER_URL="${DATABASE_OWNER_URL%/ugp}/test_ugp"
UGP_ROLE=proprietaire uv run pytest -q
uv run ruff check .
```
