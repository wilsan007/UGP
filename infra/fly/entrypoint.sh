#!/bin/sh
# Démarrage de l'image de production : contrôle du rôle, gunicorn, puis nginx au premier plan.
# Le plan (§12) exige `check --database` AVANT de servir : le rôle doit être ugp_app, sans BYPASSRLS.
set -eu
cd /app/backend
export HOME=/tmp   # l'utilisateur `ugp` n'a pas de répertoire personnel (gunicorn y écrit son socket)

python manage.py check --database default --fail-level ERROR

# Une demande passe surtout son temps à attendre la base : quatre fils par processus en servent d'autres pendant ce temps.
gunicorn config.wsgi:application \
  --bind 127.0.0.1:8000 \
  --workers "${GUNICORN_WORKERS:-3}" \
  --threads "${GUNICORN_THREADS:-4}" \
  --timeout 60 \
  --access-logfile - \
  --error-logfile - &

# nginx n'est lancé qu'une fois gunicorn à l'écoute : pas de 502 au premier contrôle de santé.
python - <<'PY'
import socket, time
for _ in range(60):
    try:
        socket.create_connection(("127.0.0.1", 8000), 1).close()
        break
    except OSError:
        time.sleep(0.5)
PY

exec nginx -c /etc/nginx/nginx.conf -g 'daemon off;'
