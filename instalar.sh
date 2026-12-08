#!/usr/bin/env bash
# Instala Colmena. Acá solo se mira lo mínimo para arrancar el instalador (Linux, systemd y uv);
# la tabla completa de requisitos la muestra `orquestador instalar` (o `./instalar.sh --chequear`).
set -euo pipefail
cd "$(dirname "$0")"

UV_OFICIAL='curl -LsSf https://astral.sh/uv/install.sh | sh'

sistema="$(uname -s)"
if [[ "$sistema" != "Linux" ]]; then
  echo "Colmena solo funciona en Linux (esta máquina es $sistema). No toqué nada."
  exit 1
fi

if ! command -v systemctl >/dev/null 2>&1; then
  echo "Colmena corre como servicio de systemd de usuario y acá no hay systemctl. No toqué nada."
  exit 1
fi

if ! command -v uv >/dev/null 2>&1; then
  echo "Falta uv (obligatorio): instala y arranca Colmena."
  echo "Se instala sin sudo con su método oficial:"
  echo "  $UV_OFICIAL"
  resp=""
  read -r -p "¿Corro ese comando para instalar uv? (s/N): " resp || true
  case "$resp" in
    s | S | si | sí | y | yes) ;;
    *)
      echo "No instalé uv. Instalalo y volvé a correr ./instalar.sh"
      exit 1
      ;;
  esac
  sh -c "$UV_OFICIAL"
  export PATH="$HOME/.local/bin:$PATH"
  if ! command -v uv >/dev/null 2>&1; then
    echo "Instalé uv pero no lo encuentro en el PATH: abrí otra terminal y volvé a correr ./instalar.sh"
    exit 1
  fi
fi

uv sync
exec uv run orquestador instalar "$@"
