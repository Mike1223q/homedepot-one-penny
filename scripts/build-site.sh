#!/usr/bin/env bash
# Assemble the static site: web app + latest scan data.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p _site/data
cp -r web/. _site/
if compgen -G "data/*.json" > /dev/null; then cp data/*.json _site/data/; fi
echo "site built in _site/"
