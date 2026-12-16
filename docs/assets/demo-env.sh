#!/bin/sh
# Shared by the tape and seed before any Pitbox or installer command.
# Paths: workspace-root, harness-env, harness-paths, connect and skills@1.11.0.
DEMO_HOME=/tmp/pitbox-demo-home
export HOME="$DEMO_HOME" USERPROFILE="$DEMO_HOME" PITBOX_ROOT=/tmp/pitbox-demo
export CLAUDE_CONFIG_DIR="$DEMO_HOME/.claude" CODEX_HOME="$DEMO_HOME/.codex"
export XDG_CONFIG_HOME="$DEMO_HOME/.config" XDG_STATE_HOME="$DEMO_HOME/.local/state"
export XDG_CACHE_HOME="$DEMO_HOME/.cache" XDG_DATA_HOME="$DEMO_HOME/.local/share"
export APPDATA="$DEMO_HOME/.config" LOCALAPPDATA="$DEMO_HOME/.local"
export FLATPAK_XDG_CONFIG_HOME="$DEMO_HOME/.config"
export VIBE_HOME="$DEMO_HOME/.vibe" HERMES_HOME="$DEMO_HOME/.hermes"
export AUTOHAND_HOME="$DEMO_HOME/.autohand" GROK_HOME="$DEMO_HOME/.grok"
export SARVAM_HOME="$DEMO_HOME/.sarvam" SKILL_LAB_CONFIG="$DEMO_HOME/.skill-lab/config.toml"
export TMPDIR="$DEMO_HOME/tmp" TMP="$DEMO_HOME/tmp" TEMP="$DEMO_HOME/tmp"
export npm_config_cache="$DEMO_HOME/.npm" npm_config_userconfig="$DEMO_HOME/.npmrc"
export npm_config_prefix="$DEMO_HOME/.npm-global" npm_config_globalconfig="$DEMO_HOME/.npm-global/npmrc"
export NPM_CONFIG_CACHE="$npm_config_cache" NPM_CONFIG_USERCONFIG="$npm_config_userconfig"
export NPM_CONFIG_PREFIX="$npm_config_prefix" NPM_CONFIG_GLOBALCONFIG="$npm_config_globalconfig"
export GIT_CONFIG_GLOBAL="$DEMO_HOME/.gitconfig" GIT_CONFIG_SYSTEM="$DEMO_HOME/.gitconfig-system"
unset PITBOX_DEBUG PITBOX_NPM_CLI_DIR SKILLS_CLI_SPEC SKILLS_DOWNLOAD_URL SKILLS_API_URL
unset BASH_ENV ENV PITBOX_PACKAGE
unset NODE_OPTIONS NODE_PATH GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_COMMON_DIR
unset GIT_OBJECT_DIRECTORY GIT_ALTERNATE_OBJECT_DIRECTORIES GIT_CONFIG_COUNT
export DISABLE_TELEMETRY=1 DO_NOT_TRACK=1
