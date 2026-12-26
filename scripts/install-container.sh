#!/bin/sh
set -eu

if [ "$(id -u)" -ne 0 ]; then
  echo "Ejecuta este instalador con sudo: sudo ./scripts/install-container.sh" >&2
  exit 1
fi

if [ ! -r /etc/os-release ]; then
  echo "No se pudo identificar el sistema operativo; este instalador requiere Debian." >&2
  exit 1
fi

. /etc/os-release
if [ "${ID:-}" != "debian" ]; then
  echo "Este instalador automático está preparado para Debian. Instala Docker Engine y Compose manualmente." >&2
  exit 1
fi

if ! command -v docker >/dev/null 2>&1; then
  apt-get update
  apt-get install -y docker.io docker-compose
elif ! docker compose version >/dev/null 2>&1; then
  if dpkg-query -W -f='${Status}' docker.io 2>/dev/null | grep -q 'install ok installed'; then
    apt-get update
    apt-get install -y docker-compose
  elif apt-cache show docker-compose-plugin >/dev/null 2>&1; then
    apt-get update
    apt-get install -y docker-compose-plugin
  else
    echo "No se encontró Compose v2 para la instalación actual de Docker." >&2
    exit 1
  fi
fi

systemctl enable --now docker

script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
cd "$script_dir/.."
docker compose up -d --build
printf 'Orbital NOC está disponible en http://127.0.0.1:5000\n'
