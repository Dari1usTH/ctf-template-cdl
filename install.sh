#!/usr/bin/env bash
# Check the host dependencies of the author interface and build its Docker image.
# Usage: ./install.sh [--check]
#   --check  only check the dependencies, without building the image.
# This script does not install packages or change the system. To install Docker
# Engine and the Compose v2 plugin, follow https://docs.docker.com/engine/install/.
set -Eeuo pipefail

script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
docker_docs=https://docs.docker.com/engine/install/
check_only=false

usage() {
    echo 'Usage: ./install.sh [--check]' >&2
    exit 1
}

[[ $# -le 1 ]] || usage
case ${1:-} in
    '')
        ;;
    --check)
        check_only=true
        ;;
    *)
        usage
        ;;
esac

missing=()
for tool in od docker; do
    command -v "$tool" >/dev/null || missing+=("$tool")
done
if command -v docker >/dev/null && ! docker compose version >/dev/null 2>&1; then
    missing+=('docker compose v2')
fi
if (( ${#missing[@]} )); then
    echo "Missing dependencies: ${missing[*]}" >&2
    echo "Install Docker Engine and Compose v2: $docker_docs" >&2
    exit 1
fi

if [[ "$check_only" == true ]]; then
    echo 'Dependencies ready.'
    exit 0
fi

if ! docker info >/dev/null 2>&1; then
    echo 'Docker is installed, but its daemon is not reachable.' >&2
    echo 'Start Docker and make sure your user may run docker commands.' >&2
    echo "Linux users: ${docker_docs}linux-postinstall/" >&2
    exit 1
fi

docker compose --project-name ctf-author --project-directory "$script_dir" \
    -f "$script_dir/compose.yaml" build
echo 'Dependencies ready. Run ./run.sh.'
