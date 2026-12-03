#!/bin/sh
# Builds the website copy of Foyer into web/dist. The extension itself needs no build.
set -eu
cd "$(dirname "$0")"
rm -rf dist
mkdir -p dist
cp -R ../css ../js ../fonts dist/
cp ../newtab.html dist/index.html
cp ../favicon.svg ../icon16.png ../icon48.png ../icon128.png dist/
cp _headers dist/
echo "built web/dist"
