#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
shopt -s globstar nullglob
files=(wordpress/**/*.php)
checked=0
for file in "${files[@]}"; do
  [[ "$file" == wordpress/vendors/* ]] && continue
  php -l "$file"
  ((checked += 1))
done
echo "Checked $checked WordPress PHP files"
((checked > 0))
