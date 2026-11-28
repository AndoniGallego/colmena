#!/usr/bin/env bash
# Chequeos locales antes de mergear (no depende de CI).
#
# Uso:
#   scripts/verificar.sh                 # todo: ruff, pytest, vitest, vue-tsc
#   scripts/verificar.sh --back          # solo backend (ruff + pytest)
#   scripts/verificar.sh --front         # solo front (vitest + vue-tsc)
#   scripts/verificar.sh --back -- backend/tests/test_x.py -k algo
#       lo que va despues de -- se le pasa a pytest (corrida parcial: no avisa de conocidas que pasan)
#
# Falla (exit 1) si aparece una falla que no esta en scripts/fallas-conocidas.txt (back) o
# scripts/fallas-conocidas-front.txt (front). Si una conocida pasa, avisa: sacala de la lista.
# La suite completa del back tarda unos 13 minutos en el sandbox.
# El front necesita frontend/node_modules (symlink al del repo principal en los worktrees).
set -u
cd "$(dirname "$0")/.."

back=1
front=1
pytest_args=()
while [ $# -gt 0 ]; do
  case "$1" in
    --back) front=0 ;;
    --front) back=0 ;;
    --) shift; pytest_args=("$@"); break ;;
    *) echo "opcion desconocida: $1" >&2; exit 2 ;;
  esac
  shift
done

estado=0
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

if [ "$back" = 1 ]; then
  echo "== ruff =="
  if command -v ruff >/dev/null 2>&1; then
    ruff check backend || estado=1
  else
    uv run --with ruff ruff check backend || { echo "ruff no disponible (necesita red la primera vez)"; estado=1; }
  fi
  echo "== pytest backend =="
  completa=1
  [ ${#pytest_args[@]} -gt 0 ] && completa=0
  if [ ${#pytest_args[@]} -eq 0 ]; then
    uv run pytest backend/tests -q -p no:cacheprovider -rfE --tb=no > "$tmp/pytest.txt" 2>&1
  else
    uv run pytest -q -p no:cacheprovider -rfE --tb=no "${pytest_args[@]}" > "$tmp/pytest.txt" 2>&1
  fi
  tail -n 3 "$tmp/pytest.txt"
  python3 -I scripts/verificar_fallas.py back "$tmp/pytest.txt" scripts/fallas-conocidas.txt "$completa" || estado=1
fi

if [ "$front" = 1 ]; then
  echo "== vitest =="
  (cd frontend && npx vitest run --reporter=json --outputFile="$tmp/vitest.json" > "$tmp/vitest.log" 2>&1)
  if [ -s "$tmp/vitest.json" ]; then
    python3 -I scripts/verificar_fallas.py front "$tmp/vitest.json" scripts/fallas-conocidas-front.txt 1 || estado=1
  else
    echo "vitest no produjo resultado:"; tail -n 20 "$tmp/vitest.log"; estado=1
  fi
  echo "== vue-tsc =="
  (cd frontend && npx vue-tsc --noEmit) || estado=1
fi

if [ "$estado" = 0 ]; then echo "verificar: OK"; else echo "verificar: FALLA"; fi
exit "$estado"
