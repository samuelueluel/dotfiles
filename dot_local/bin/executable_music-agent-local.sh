#!/usr/bin/env bash
# Music Agent: dedicated local Pi session with music skill and Last.fm MCP
set -euo pipefail

MODEL_PICKER="${PI_LOCAL_MODEL_PICKER:-$HOME/.local/bin/pi-pick-local-model}"
MODEL_LOADER="${PI_LOCAL_MODEL_LOADER:-$HOME/.local/bin/lem-load-model}"
HALOGEN="${PI_HALOGEN:-$HOME/.local/bin/halogen}"

# Detached tmux launchers do not source .zshrc; keep every gum menu on the
# same New Mexico palette as ordinary pi/beta.
export GUM_CHOOSE_CURSOR_FOREGROUND="#1AAAD4"
export GUM_CHOOSE_SELECTED_FOREGROUND="#1AAAD4"
export GUM_CHOOSE_HEADER_FOREGROUND="#DA9E8A"

command -v "$MODEL_PICKER" >/dev/null 2>&1 || {
  printf 'Local Music Agent: model picker not found: %s\n' "$MODEL_PICKER" >&2
  exit 1
}
command -v "$MODEL_LOADER" >/dev/null 2>&1 || {
  printf 'Local Music Agent: model loader not found: %s\n' "$MODEL_LOADER" >&2
  exit 1
}

# Match ordinary pi/beta: every new local Music Agent session chooses its
# local model, even when that model is already resident in Lemonade.
model_id=$("$MODEL_PICKER") || exit 1
[[ -n "$model_id" ]] || exit 1

# Start the model on its own engine, exactly as the ordinary pi command does.
# No cloud model is a fallback.
case "$model_id" in
  halogen/*)
    hal_variant=ht43
    [[ "$model_id" == *iq4* ]] && hal_variant=iq4
    [[ "$model_id" == *q4xl* ]] && hal_variant=q4xl
    [[ "$model_id" == *qwen4* ]] && hal_variant=qwen4
    [[ "$model_id" == *nemochonk* ]] && hal_variant=nemo
    "$HALOGEN" ensure "$hal_variant"
    model_flag="$model_id"
    ;;
  *)
    "$HALOGEN" stop 2>/dev/null || true
    "$MODEL_LOADER" "$model_id"
    model_flag="local/$model_id"
    ;;
esac

PI_STATE_DIR="$HOME/.pi/running"
mkdir -p "$PI_STATE_DIR"
STATE_FILE="$PI_STATE_DIR/$$.state"
export PI_STATE_FILE="$STATE_FILE"
printf 'type=pi\nmodel=%s\nthinking=xhigh\ncwd=Music\nsandbox=unsandboxed\n' \
  "$model_flag" > "$STATE_FILE"
trap 'rm -f "$STATE_FILE"' EXIT INT TERM

printf '\033]2;Local Music Agent\007'

cd "$HOME"
exec pi \
  --tui-mode fullscreen \
  --model "$model_flag" \
  --append-system-prompt "$HOME/.pi/agent/APPEND_SYSTEM_MUSIC.md" \
  --no-skills \
  --skill /var/home/samuel/.agents/skills/music \
  --mcp-config /var/home/samuel/.config/music/mcp.json \
  "$@"
