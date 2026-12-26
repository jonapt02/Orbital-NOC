#!/bin/sh
set -eu

default_vault="${ORBITAL_VAULTS_DIR}/Orbital-Vault"
welcome_note="${default_vault}/Bienvenido a Orbital NOC.md"

if [ ! -f "$welcome_note" ]; then
  mkdir -p "$default_vault"
  cp "/app/seed/Bienvenido a Orbital NOC.md" "$welcome_note"
fi

exec "$@"
