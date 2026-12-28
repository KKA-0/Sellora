#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
OUT_DIR="$PROJECT_ROOT/sellora/src-tauri/binaries"

if [ -n "${1:-}" ]; then
    TARGET_TRIPLE="$1"
else
    ARCH="$(uname -m)"
    OS="$(uname -s)"
    case "$OS-$ARCH" in
        Darwin-arm64)  TARGET_TRIPLE="aarch64-apple-darwin" ;;
        Darwin-x86_64) TARGET_TRIPLE="x86_64-apple-darwin" ;;
        Linux-x86_64)  TARGET_TRIPLE="x86_64-unknown-linux-gnu" ;;
        Linux-aarch64) TARGET_TRIPLE="aarch64-unknown-linux-gnu" ;;
        *)
            echo "Unsupported platform: $OS-$ARCH" >&2
            exit 1
            ;;
    esac
fi

BIN_NAME="sellora-api"

if command -v uv >/dev/null 2>&1; then
    UV_BIN="uv"
elif [ -f "$HOME/.local/bin/uv" ]; then
    UV_BIN="$HOME/.local/bin/uv"
else
    echo "Error: 'uv' is not installed." >&2
    exit 1
fi

echo "Building Python sidecar ($BIN_NAME for $TARGET_TRIPLE)..."
mkdir -p "$OUT_DIR"
rm -rf "$OUT_DIR/$BIN_NAME"

cd "$SCRIPT_DIR"
"$UV_BIN" sync --group build
"$UV_BIN" run --group build pyinstaller \
    --noconfirm \
    --clean \
    --onedir \
    --name "$BIN_NAME" \
    --paths "$SCRIPT_DIR" \
    --distpath "$OUT_DIR" \
    --workpath "$SCRIPT_DIR/build/pyinstaller" \
    --specpath "$SCRIPT_DIR/build" \
    --exclude-module watchfiles \
    --exclude-module pytest \
    --exclude-module ruff \
    --exclude-module tkinter \
    --exclude-module _tkinter \
    --exclude-module matplotlib \
    --exclude-module IPython \
    --hidden-import uvicorn.logging \
    --hidden-import uvicorn.loops.auto \
    --hidden-import uvicorn.protocols.http.auto \
    --hidden-import uvicorn.lifespan.on \
    "$SCRIPT_DIR/main.py"

chmod +x "$OUT_DIR/$BIN_NAME/$BIN_NAME"
echo "Sidecar built at: $OUT_DIR/$BIN_NAME/$BIN_NAME"
