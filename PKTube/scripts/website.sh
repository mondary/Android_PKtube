#!/usr/bin/env bash
# Builds the deployable landing bundle: the content of store/website/ is what
# goes to the FTP, flat, without a project folder.
set -euo pipefail
cd "$(dirname "$0")/.."
out=store/website
rm -rf "$out"
mkdir -p "$out/assets/shots" "$out/assets/fonts" "$out/assets/vendor" "$out/gifs" "$out/videos"
cp store/index.html "$out/index.html"
cp store/assets/icon.png store/assets/banner-1544x500.png store/assets/card-1200x630.png store/assets/app.js "$out/assets/"
cp store/assets/shots/*.webp "$out/assets/shots/"
cp store/assets/fonts/*.woff2 "$out/assets/fonts/"
cp store/assets/vendor/*.js "$out/assets/vendor/"
cp store/gifs/*.gif "$out/gifs/"
cp store/videos/*.mp4 "$out/videos/"
echo "bundle: $out ($(du -sh "$out" | cut -f1))"
