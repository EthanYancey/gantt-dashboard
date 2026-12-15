#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SKILL_SRC="$(cd "$ROOT/skills/gantt-dashboard" && pwd -P)"
MODE="global"
ACTION="install"
ADAPTERS=0

usage() {
  cat <<'EOF'
Usage: ./install.sh [--global|--project] [--with-adapters] [--uninstall]

  --global     Link the skill into ~/.agents/skills, ~/.codex/skills,
               and ~/.claude/skills (default).
  --project    Link into ./.agents/skills, ./.codex/skills,
               and ./.claude/skills for the current project.
  --with-adapters
               Also install opt-in host adapters:
               global: managed SessionStart hooks in ~/.codex/hooks.json
                       and ~/.claude/settings.json when those hosts exist;
               project: managed blocks in existing AGENTS.md / CLAUDE.md.
               Uninstall with --with-adapters removes only managed entries.
  --uninstall  Remove symlinks owned by this checkout only.
EOF
}

for arg in "$@"; do
  case "$arg" in
    --global) MODE="global" ;;
    --project) MODE="project" ;;
    --uninstall) ACTION="uninstall" ;;
    --with-adapters) ADAPTERS=1 ;;
    -h|--help) usage; exit 0 ;;
    *)
      echo "Unknown option: $arg" >&2
      usage >&2
      exit 2
      ;;
  esac
done

if [ ! -d "$SKILL_SRC" ]; then
  echo "Skill directory not found: $SKILL_SRC" >&2
  exit 1
fi

if [ "$MODE" = "global" ]; then
  BASES=("$HOME/.agents/skills" "$HOME/.codex/skills" "$HOME/.claude/skills")
else
  BASES=("$PWD/.agents/skills" "$PWD/.codex/skills" "$PWD/.claude/skills")
fi

NODE_BIN=""
if [ "$ADAPTERS" -eq 1 ]; then
  NODE_BIN="$(command -v node || true)"
  if [ -z "$NODE_BIN" ]; then
    echo "Node.js 20+ is required for --with-adapters." >&2
    exit 1
  fi
  if [ ! -f "$SKILL_SRC/scripts/install-adapters.mjs" ]; then
    echo "Adapter installer not found: $SKILL_SRC/scripts/install-adapters.mjs" >&2
    exit 1
  fi
  "$NODE_BIN" "$SKILL_SRC/scripts/install-adapters.mjs" \
    --mode "$MODE" --action preflight --home "$HOME" --cwd "$PWD"
fi

RETIRED_LINKS=()
for base in "${BASES[@]}"; do
  [ -d "$base" ] || continue
  for link in "$base"/*; do
    [ -L "$link" ] || continue
    [ "$link" = "$base/gantt-dashboard" ] && continue
    target="$(readlink "$link")"
    case "$target" in
      "$ROOT"/skills/*)
        if [ "$(dirname "$target")" = "$ROOT/skills" ] && [ "$(basename "$target")" != "gantt-dashboard" ]; then
          RETIRED_LINKS+=("$link")
        fi
        ;;
    esac
  done
done

if [ "$ACTION" = "install" ]; then
  DESTINATIONS=()
  for base in "${BASES[@]}"; do
    dest="$base/gantt-dashboard"
    DESTINATIONS+=("$dest")
    if [ -L "$dest" ]; then
      current="$(readlink "$dest")"
      case "$current" in
        /*) ;;
        *) current="$(dirname "$dest")/$current" ;;
      esac
      if [ -d "$current" ]; then
        current="$(cd "$current" && pwd -P)"
      fi
      if [ "$current" = "$SKILL_SRC" ]; then
        continue
      fi
      echo "Refusing to replace existing symlink: $dest -> $current" >&2
      exit 1
    fi
    if [ -e "$dest" ]; then
      echo "Refusing to replace existing path: $dest" >&2
      exit 1
    fi
  done

  CREATED=()
  for dest in "${DESTINATIONS[@]}"; do
    mkdir -p "$(dirname "$dest")"
    if [ -L "$dest" ]; then
      echo "Already linked: $dest"
      continue
    fi
    if ! ln -s "$SKILL_SRC" "$dest"; then
      for created in "${CREATED[@]}"; do
        rm -f "$created"
      done
      exit 1
    fi
    CREATED+=("$dest")
    echo "Linked: $dest -> $SKILL_SRC"
  done

  if [ "${#RETIRED_LINKS[@]}" -gt 0 ]; then
    for link in "${RETIRED_LINKS[@]}"; do
      if [ -L "$link" ]; then
        rm "$link"
        echo "Removed retired link: $link"
      fi
    done
  fi

  if [ "$ADAPTERS" -eq 1 ]; then
    if ! "$NODE_BIN" "$SKILL_SRC/scripts/install-adapters.mjs" \
      --mode "$MODE" --action install --home "$HOME" --cwd "$PWD"; then
      for created in "${CREATED[@]}"; do
        rm -f "$created"
      done
      exit 1
    fi
  fi
else
  if [ "$ADAPTERS" -eq 1 ]; then
    "$NODE_BIN" "$SKILL_SRC/scripts/install-adapters.mjs" \
      --mode "$MODE" --action uninstall --home "$HOME" --cwd "$PWD"
  fi

  if [ "${#RETIRED_LINKS[@]}" -gt 0 ]; then
    for link in "${RETIRED_LINKS[@]}"; do
      if [ -L "$link" ]; then
        rm "$link"
        echo "Removed retired link: $link"
      fi
    done
  fi

  for base in "${BASES[@]}"; do
    dest="$base/gantt-dashboard"
    current=""
    if [ -L "$dest" ]; then
      current="$(readlink "$dest")"
      case "$current" in
        /*) ;;
        *) current="$(dirname "$dest")/$current" ;;
      esac
      if [ -d "$current" ]; then
        current="$(cd "$current" && pwd -P)"
      fi
    fi
    if [ -L "$dest" ] && [ "$current" = "$SKILL_SRC" ]; then
      rm "$dest"
      echo "Removed: $dest"
    elif [ -L "$dest" ]; then
      echo "Skipped symlink owned by another checkout: $dest" >&2
    else
      echo "No managed link at: $dest"
    fi
  done
fi
