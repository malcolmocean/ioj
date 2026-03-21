#!/bin/bash
# Copies web app files into Android assets before building
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
WEB_SRC="$SCRIPT_DIR/.."
ASSETS="$SCRIPT_DIR/app/src/main/assets/web"

rm -rf "$ASSETS"
mkdir -p "$ASSETS/modes"

cp "$WEB_SRC"/index.html "$ASSETS/"
cp "$WEB_SRC"/style.css "$ASSETS/"
cp "$WEB_SRC"/app.js "$ASSETS/"
cp "$WEB_SRC"/claude.js "$ASSETS/"
cp "$WEB_SRC"/storage.js "$ASSETS/"
cp "$WEB_SRC"/modes/*.js "$ASSETS/modes/"

echo "Synced web files to $ASSETS"
