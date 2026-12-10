#!/usr/bin/env bash
#
# Local warm build for PKTube: sync the native shell, rebuild the embedded JS,
# compile one ABI and sign with the same release key as CI. This reuses the
# Gradle/native caches on this Mac, so a JS-only change lands in a few minutes
# instead of the cold GitHub Actions build.
#
# Usage: scripts/build-local.sh [--install] [--prebuild]
#   --install   also runs `adb install -r` on the connected device.
#   --prebuild  regenerate android/ from app.config.ts (plugins/manifest).
#
set -euo pipefail
cd "$(dirname "$0")/.."

export JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk@17}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
SIGNING_DIR="${PKTUBE_SIGNING_DIR:-$HOME/.config/pktube/release-signing}"
INSTALL=false
PREBUILD=false
for arg in "$@"; do
  case "$arg" in
    --install) INSTALL=true ;;
    --prebuild) PREBUILD=true ;;
  esac
done

[[ -x "$JAVA_HOME/bin/java" ]] || {
  echo "Java 17 not found; set JAVA_HOME." >&2
  exit 1
}
[[ -d "$ANDROID_HOME" ]] || {
  echo "Android SDK not found at $ANDROID_HOME." >&2
  exit 1
}

mkdir -p android
printf 'sdk.dir=%s\n' "$ANDROID_HOME" > android/local.properties

VERSION=$(node -p "require('./package.json').version")
VERSION_CODE=$(node -p "require('./package.json').versionCode")
# Regenerate the shell only when asked or when the version moved: a JS-only
# change then reuses the whole native build instead of rerunning prebuild.
if $PREBUILD || [[ ! -f android/app/build.gradle ]] || ! grep -q "versionName \"$VERSION\"" android/app/build.gradle; then
  bun expo prebuild -p android --no-install
else
  sed -i '' -E \
    -e "s/versionCode [0-9]+/versionCode $VERSION_CODE/" \
    -e "s/versionName \"[^\"]*\"/versionName \"$VERSION\"/" \
    android/app/build.gradle
fi
bun run bundle

(
  cd android
  ./gradlew :app:assembleFullRelease -PreactNativeArchitectures=arm64-v8a --build-cache
)

UNSIGNED="android/app/build/outputs/apk/full/release/app-full-arm64-v8a-release-unsigned.apk"
OUT="../releases/PKTube-${VERSION}-arm64.apk"
mkdir -p ../releases

if [[ -s "$SIGNING_DIR/release.keystore" ]]; then
  BUILD_TOOLS=$(ls "$ANDROID_HOME/build-tools" | sort -V | tail -1)
  "$ANDROID_HOME/build-tools/$BUILD_TOOLS/apksigner" sign \
    --ks "$SIGNING_DIR/release.keystore" \
    --ks-pass "file:$SIGNING_DIR/store-password" \
    --key-pass "file:$SIGNING_DIR/key-password" \
    --ks-key-alias "$(cat "$SIGNING_DIR/alias")" \
    --out "$OUT" \
    "$UNSIGNED"
  "$ANDROID_HOME/build-tools/$BUILD_TOOLS/apksigner" verify --print-certs "$OUT" | head -3
else
  BUILD_TOOLS=$(ls "$ANDROID_HOME/build-tools" | sort -V | tail -1)
  "$ANDROID_HOME/build-tools/$BUILD_TOOLS/apksigner" sign \
    --ks android/app/debug.keystore \
    --ks-pass pass:android \
    --key-pass pass:android \
    --ks-key-alias androiddebugkey \
    --out "$OUT" \
    "$UNSIGNED"
  echo "Warning: signed with the debug key; uninstall the release app before installing." >&2
fi

echo "APK: $OUT"
if $INSTALL; then
  adb install -r "$OUT"
fi
