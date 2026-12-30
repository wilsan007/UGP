# syntax=docker/dockerfile:1
# Production : l'interface construite par Vite, servie par nginx, et Django sous gunicorn.
# Un seul conteneur : nginx écoute sur 8080 (Fly termine le TLS) et relaie /api vers gunicorn.

FROM node:24-slim AS interface
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 UV_LINK_MODE=copy
COPY --from=ghcr.io/astral-sh/uv:0.13.7 /uv /usr/local/bin/uv

# nginx sert l'interface. ClamAV est l'antivirus du §8.3 : sans base à jour, un dépôt de pièce
# jointe est refusé (le défaut est la fermeture, jamais l'acceptation).
RUN apt-get update \
    && apt-get install -y --no-install-recommends nginx clamav ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && sed -i '/^NotifyClamd/d' /etc/clamav/freshclam.conf \
    && (freshclam --quiet || true)

WORKDIR /app/backend
COPY backend/pyproject.toml backend/uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project
COPY backend/ ./
COPY infra/fly/nginx.conf /etc/nginx/nginx.conf
COPY infra/fly/entrypoint.sh /entrypoint.sh
COPY --from=interface /app/frontend/dist /srv/ugp/frontend

RUN useradd --system --uid 10001 ugp \
    && mkdir -p /srv/ugp/fichiers \
    && chown -R ugp:ugp /srv/ugp /app \
    && chmod +x /entrypoint.sh

ENV PATH="/app/backend/.venv/bin:$PATH"
USER ugp
EXPOSE 8080
CMD ["/entrypoint.sh"]
