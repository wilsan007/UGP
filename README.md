# Suivi des dons — UGP

Suivi des dons reçus et des projets qu'ils financent. Le plan complet est dans
[PLAN_IMPLEMENTATION.md](PLAN_IMPLEMENTATION.md) ; il se lit en entier avant de coder.

| Dossier | Contenu |
|---|---|
| `plan/` | Référence **testée**, en lecture seule : SQL (rôles, 27 tables, RLS, règles, tests) et noyau Django |
| `backend/` | Copie du noyau Django (`plan/noyau`), là où s'écrit le serveur |
| `infra/` | Base PostgreSQL 16 de développement (Docker), préparation des rôles |
| `frontend/` | Interface React (lot 3) |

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

`UGP_ROLE=proprietaire` n'est posé qu'à la main, pour `migrate`, l'amorçage et les tests.
Le serveur, lui, tourne toujours sous `ugp_app` et refuse de démarrer avec un rôle qui
contournerait la RLS.

## Vérifications

```bash
./plan/sql/verifier.sh        # la base, sur un conteneur jetable
./backend/verifier.sh         # le noyau Django, sur un conteneur jetable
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
