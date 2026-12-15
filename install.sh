#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SKILL_SRC="$(cd "$ROOT/skills/gantt-diagram-dashboard" && pwd -P)"
MODE="global"
ACTION="install"

usage() {
  cat <<'EOF'
Usage: ./install.sh [--global|--project] [--uninstall]

  --global     Link the skill into ~/.agents/skills, ~/.codex/skills,
               and ~/.claude/skills (default).
  --project    Link into ./.agents/skills, ./.codex/skills,
               and ./.claude/skills for the current project.
  --uninstall  Remove symlinks owned by this checkout only.
EOF
}

for arg in "$@"; do
  case "$arg" in
    --global) MODE="global" ;;
    --project) MODE="project" ;;
    --uninstall) ACTION="uninstall" ;;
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

if [ "$ACTION" = "install" ]; then
  chmod +x "$ROOT/skills/gantt-diagram-dashboard/scripts/gantt-dashboard.mjs"
  for base in "${BASES[@]}"; do
    mkdir -p "$base"
    dest="$base/gantt-diagram-dashboard"
    if [ -L "$dest" ]; then
      current="$(readlink "$dest")"
      if [ "$current" = "$SKILL_SRC" ]; then
        echo "Already linked: $dest"
        continue
      fi
      echo "Refusing to replace existing symlink: $dest -> $current" >&2
      exit 1
    fi
    if [ -e "$dest" ]; then
      echo "Refusing to replace existing path: $dest" >&2
      exit 1
    fi
    ln -s "$SKILL_SRC" "$dest"
    echo "Linked: $dest -> $SKILL_SRC"
  done
else
  for base in "${BASES[@]}"; do
    dest="$base/gantt-diagram-dashboard"
    if [ -L "$dest" ] && [ "$(readlink "$dest")" = "$SKILL_SRC" ]; then
      rm "$dest"
      echo "Removed: $dest"
    elif [ -L "$dest" ]; then
      echo "Skipped symlink owned by another checkout: $dest" >&2
    else
      echo "No managed link at: $dest"
    fi
  done
fi
