#!/usr/bin/env bash
set -Eeuo pipefail
script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
if ! command -v docker >/dev/null; then
    echo 'Docker is required.' >&2
    exit 1
fi
docker compose --project-name ctf-author --project-directory "$script_dir" \
    -f "$script_dir/compose.yaml" down --remove-orphans
echo 'CTF Author stopped.'
