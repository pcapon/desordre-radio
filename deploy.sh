#!/usr/bin/env bash
# Deploys the site stack on the VPS from the images GitHub Actions pushed to GHCR.
# Run by .github/workflows/deploy.yml over SSH, or by hand:
#   ./deploy.sh            → images tagged "latest"
#   ./deploy.sh <sha>      → images of that commit (rollback)
#
# Downtime: frontend 0 (docker rollout), Strapi a few seconds and only when its
# image changed (Caddy holds requests meanwhile), AzuraCast never touched.
set -euo pipefail
cd "$(dirname "$0")"

export IMAGE_TAG="${1:-latest}"
REGISTRY=ghcr.io/pcapon/desordre-radio   # same names as docker-compose.yml

caddyfile_before=$(sha256sum Caddyfile)
git pull --ff-only --quiet origin main

docker compose pull --quiet frontend strapi

# Image ID of the running container vs the image we just pulled.
changed() {
  local cid running wanted
  cid=$(docker compose ps -q "$1")
  [ -z "$cid" ] && return 0
  running=$(docker inspect --format '{{.Image}}' "$cid")
  wanted=$(docker image inspect --format '{{.Id}}' "$REGISTRY-$1:$IMAGE_TAG")
  [ "$running" != "$wanted" ]
}

if [ -z "$(docker compose ps -q frontend)" ]; then
  echo "First deploy: starting the whole stack"
  docker compose up -d
else
  # Strapi first: a new frontend may rely on new CMS fields.
  if changed strapi; then
    echo "Strapi: new image, restarting"
    docker compose up -d --no-deps strapi
  fi
  if changed frontend; then
    echo "Frontend: new image, rolling out"
    docker rollout frontend
  fi
  # A bind-mounted file keeps its old inode after git pull: recreate to reload.
  if [ "$(sha256sum Caddyfile)" != "$caddyfile_before" ]; then
    echo "Caddyfile changed: recreating caddy"
    docker compose up -d --no-deps --force-recreate caddy
  fi
fi

# Old images (any commit can be pulled again from GHCR for a rollback).
docker image prune -af --filter "until=72h" >/dev/null
echo "Deployed ${IMAGE_TAG}"
