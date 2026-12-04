#!/usr/bin/env bash
set -euo pipefail

# Reset OpenCode Buddy state for VS Code family editors.
#
#   ./scripts/reset-plugin-state.sh            # policy + metrics
#   ./scripts/reset-plugin-state.sh --policy   # unban only
#   ./scripts/reset-plugin-state.sh --dry-run

MODE="all"
DRY=0

for arg in "$@"; do
  case "$arg" in
    --policy)  MODE="policy" ;;
    --dry-run) DRY=1 ;;
    -h|--help) sed -n '4,8p' "$0"; exit 0 ;;
    *) echo "unknown arg: $arg" >&2; exit 2 ;;
  esac
done

targets=()
for app in "Code" "Code - Insiders" "Cursor" "VSCodium"; do
  targets+=("$HOME/Library/Application Support/$app/User/globalStorage/senjuobito.opencode-buddy")
  targets+=("$HOME/.config/$app/User/globalStorage/senjuobito.opencode-buddy")
done
targets+=("$HOME/.opencode-buddy")

clean() {
  local path="$1"
  [ -e "$path" ] || return 0
  if [ "$DRY" = "1" ]; then
    echo "would remove: $path"
  else
    rm -rf "$path"
    echo "removed: $path"
  fi
}

for t in "${targets[@]}"; do
  if [ "$MODE" = "policy" ]; then
    clean "$t/policy"
    clean "$t/banned.json"
  else
    clean "$t/policy"
    clean "$t/metrics"
    clean "$t/dev"
  fi
done

if [ "$DRY" = "0" ]; then
  echo
  echo "done. reload the window to take effect:"
  echo "  Command Palette -> Developer: Reload Window"
fi
