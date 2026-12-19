#!/bin/sh
# Downloads the command line tools of Sparkle (generate_keys, sign_update) into apple/dist/sparkle and checks them against
# the checksum that Sparkle's Package.swift pins for the same version as the app (D-088). Prints the bin folder.
set -eu
VERSION=2.11.0
SHA256=f5328479d1cc4474e22ee872b4bba05f1db736490aedf9edfa50cf07f98a6c15 # the zip of $VERSION, same as in the package manifest
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
DIR="$ROOT/apple/dist/sparkle-$VERSION"
if [ ! -x "$DIR/bin/sign_update" ]; then
  mkdir -p "$DIR"
  ZIP="$DIR/Sparkle-for-Swift-Package-Manager.zip"
  curl -fsSL -o "$ZIP" "https://github.com/sparkle-project/Sparkle/releases/download/$VERSION/Sparkle-for-Swift-Package-Manager.zip"
  [ "$(shasum -a 256 "$ZIP" | cut -d' ' -f1)" = "$SHA256" ] || { echo "Checksum of the Sparkle download does not match." >&2; rm -f "$ZIP"; exit 1; }
  unzip -q -o "$ZIP" 'bin/*' -d "$DIR"
  rm "$ZIP"
fi
echo "$DIR/bin"
