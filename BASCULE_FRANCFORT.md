# Passer le site de l'Ohio à Francfort

**État : service créé** (01/01/2027, sur accord) : `srv-dcrqqu3l550s73blvnfg`, [tableau de bord](https://dashboard.render.com/web/srv-dcrqqu3l550s73blvnfg).
Il attend `SECRET_KEY` et `DATABASE_URL` (étape 3). L'ancien site sert toujours.

**Pourquoi.** La base est en Irlande (Supabase, `eu-west-1`), le site dans l'Ohio (Render). Chaque page fait 10 à
25 allers-retours entre les deux. Distance simulée : 1,3 à 2,8 s par page depuis l'Ohio, 0,4 à 1,4 s depuis Francfort.

**Le principe.** Render ne change pas la région d'un service : on en crée un second, à côté de l'ancien, sur la même
base. L'ancien continue de servir jusqu'à ce que le nouveau soit vérifié. On déménage **la version déjà en ligne**
(`4789fae`) : aucune migration, aucune donnée touchée. Le travail non publié se met en ligne ensuite, à part.

## Le nouveau service

| Réglage | Valeur |
|---|---|
| Nom | `ugp-francfort` (libre le 01/01/2027) → `https://ugp-francfort.onrender.com` |
| Région | `frankfurt` |
| Dépôt, branche | `https://github.com/wilsan007/UGP`, `main` |
| Construction | Docker, `./Dockerfile` |
| Machine | `0.5c-512mb`, comme aujourd'hui (voir « À décider ») |
| Contrôle de santé | `/api/sante` (absent de l'ancien service) |
| Déploiement automatique | **non** : une migration doit toujours passer avant le code qui la demande |

| Variable | Valeur |
|---|---|
| `ALLOWED_HOSTS` | `ugp-francfort.onrender.com` |
| `CSRF_TRUSTED_ORIGINS` | `https://ugp-francfort.onrender.com` |
| `PORT` | `8080` |
| `NUM_PROXIES` | `1` |
| `POOLER` | `1` |
| `DB_SSLMODE` | `require` |
| `ANTIVIRUS` | `1` |
| `DOSSIER_FICHIERS` | `/srv/ugp/fichiers` |
| `DOUBLE_FACTEUR` | `0` (suspendu à la demande du responsable ; ne pas le remettre sans sa demande) |
| `SECRET_KEY` | **secret, saisi par le responsable** : copier celui de l'ancien service |
| `DATABASE_URL` | **secret, saisi par le responsable** : copier celui de l'ancien service (rôle `ugp_app`, port 6543) |

Garder la même `SECRET_KEY` : les liens de réinitialisation déjà envoyés restent valables. Chacun devra se reconnecter,
car l'adresse change.

## Les étapes

| # | Étape | Qui |
|---|---|---|
| 1 | Noter les pièces déposées en ligne depuis le 30/12 à 20 h 19 UTC et les télécharger (voir « Pièces jointes ») | Responsable |
| 2 | **Fait.** Créer `ugp-francfort` avec les réglages ci-dessus, sans les deux secrets | Claude |
| 3 | Dans Render, recopier `SECRET_KEY` et `DATABASE_URL` de l'ancien service vers le nouveau, puis « Save and deploy » | Responsable |
| 4 | Vérifier : commandes ci-dessous, puis connexion, tableau de bord, un projet, un export | Claude et responsable |
| 5 | Donner la nouvelle adresse aux utilisateurs | Responsable |
| 6 | Suspendre l'ancien service, sans le supprimer | Claude, **sur accord** |
| 7 | Une semaine plus tard, supprimer l'ancien service | Responsable |

Avant l'étape 3, le premier déploiement **échoue** : c'est normal, `SECRET_KEY` manque.

```bash
curl -s https://ugp-francfort.onrender.com/api/sante
```

```bash
for i in 1 2 3 4 5 6; do curl -s -o /dev/null -w "%{time_starttransfer}\n" https://ugp-francfort.onrender.com/api/sante; done
```

Le premier doit rendre `{"etat":"ok"}`. Le second se compare à l'ancien site : 0,4 à 1,2 s le 01/01/2027.

## Revenir en arrière

À tout moment avant l'étape 7 : reprendre (« Resume ») l'ancien service et redonner son adresse. Les deux sites écrivent
dans la même base, rien n'est à recopier. Seules les pièces jointes déposées entre-temps resteraient sur l'autre site.

## Pièces jointes

Le service actuel **n'a pas de disque** : les fichiers déposés en ligne disparaissent à chaque déploiement, et ne suivront
pas à Francfort. La base garde leur nom, mais le téléchargement échoue. Un disque Render monté sur `/srv/ugp/fichiers`
règle ce défaut ; il se crée dans le tableau de bord Render et se paie en plus. Avec un disque, un déploiement coupe le
site quelques instants.

## À décider

1. **Disque pour les pièces jointes** : conseillé avant tout usage réel.
2. **Mémoire** : le site seul tient dans 512 Mo (gunicorn mesuré à 230 Mo sur un Mac, sous 72 demandes dont 24 exports).
   L'antivirus, lui, charge toute sa base à chaque dépôt : 512 Mo sont sans doute trop peu (non essayé). Pour déposer des
   pièces en ligne, prévoir `1c-2g`.
3. **Adresse** : un nom de domaine propre éviterait de changer d'adresse à chaque déménagement.

## Ensuite : publier le travail en attente

À part, et sur accord : commiter, sauvegarder Supabase, jouer `0018` à `0021`, pousser, déployer à la main. Avant de
pousser, couper le déploiement automatique de l'ancien service s'il sert encore.
