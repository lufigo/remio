#!/bin/sh
# Builds the Mac app from GitHub on this Mac (D-081, D-088): Developer ID build, notarized DMG, Sparkle signature, appcast.
# It publishes nothing: it prints the commands to upload the files, you run them yourself.
#   apple/Tools/mac-dmg.sh 1.0.0                      everything: archive, export, notarization of the app, DMG
#   apple/Tools/mac-dmg.sh 1.0.0 /path/to/Remio.app   from an app already notarized from Xcode (Organizer > Distribute App >
#                                                      Direct Distribution > Export Notarized App): only DMG, signature, appcast
# Once per Mac, see docs/APPLE.md (Mac, vydání ručně):
#   - certificate "Developer ID Application" in the login keychain and the profile "remio Developer ID" installed
#   - xcrun notarytool store-credentials remio-notary --key AuthKey_XXXX.p8 --key-id XXXX --issuer <issuer id>
#   - Sparkle keys: apple/Tools/sparkle-tools.sh prints the folder with generate_keys, which puts the private key in the keychain
set -eu

VERSION=${1:-}
APP_IN=${2:-}
case "$VERSION" in
  [0-9]*.[0-9]*.[0-9]*) ;;
  *) echo "usage: $0 <major.minor.patch> [notarized Remio.app], for example $0 1.0.0" >&2; exit 2 ;;
esac
[ -z "$APP_IN" ] || [ -d "$APP_IN" ] || { echo "$APP_IN is not an app" >&2; exit 2; }
IFS=. read -r MAJOR MINOR PATCH <<EOF
$VERSION
EOF
# Sparkle compares this number, so it only ever grows: XXYYZZ99 for a final version, the same formula as the release
# workflow (D-109). This script makes only final versions; betas go through a mac-vX.Y.Z-beta.N tag.
BUILD=$(( (MAJOR * 10000 + MINOR * 100 + PATCH) * 100 + 99 ))
TAG="mac-v$VERSION"
PROFILE_NAME="remio Developer ID"
TEAM=F6C5G3SW4P
NOTARY_PROFILE=${NOTARY_PROFILE:-remio-notary}
REPO=${REPO:-lufigo/remio}

ROOT=$(cd "$(dirname "$0")/../.." && pwd)
OUT="$ROOT/apple/dist/$TAG" # dist/ is in .gitignore
SPM="$ROOT/apple/dist/spm"  # a clean clone of the packages (a stale state in DerivedData loses Sparkle.xcframework)
rm -rf "$OUT" && mkdir -p "$OUT/dmg"
cd "$ROOT"

security find-identity -v -p codesigning | grep -q "Developer ID Application" ||
  { echo "No 'Developer ID Application' certificate in the keychain." >&2; exit 1; }
xcrun notarytool history --keychain-profile "$NOTARY_PROFILE" >/dev/null 2>&1 ||
  { echo "Notary profile '$NOTARY_PROFILE' is missing: xcrun notarytool store-credentials $NOTARY_PROFILE ..." >&2; exit 1; }
[ -n "$APP_IN" ] || [ -d apple/RemioCore/Frameworks/RemioFFI.xcframework ] || sh apple/Tools/build-rust.sh

echo "== Sparkle tools"
SPARKLE_BIN=$(sh "$ROOT/apple/Tools/sparkle-tools.sh")
[ -x "$SPARKLE_BIN/sign_update" ] || { echo "Sparkle tools not found in $SPARKLE_BIN" >&2; exit 1; }
if [ -z "$APP_IN" ]; then
# The public key of the Sparkle pair in the keychain goes into the app; the private one never leaves the keychain.
PUBLIC_KEY=${SPARKLE_PUBLIC_KEY:-$("$SPARKLE_BIN/generate_keys" -p)}
[ -n "$PUBLIC_KEY" ] || { echo "No Sparkle key: run $SPARKLE_BIN/generate_keys" >&2; exit 1; }

echo "== Archive $VERSION ($BUILD)"
xcodebuild archive -project apple/Remio.xcodeproj -scheme Remio-DMG -configuration Release \
  -destination 'generic/platform=macOS' -archivePath "$OUT/Remio.xcarchive" -clonedSourcePackagesDirPath "$SPM" \
  MARKETING_VERSION="$VERSION" CURRENT_PROJECT_VERSION="$BUILD" SPARKLE_PUBLIC_KEY="$PUBLIC_KEY" \
  OTHER_CODE_SIGN_FLAGS="--timestamp" -quiet
cat > "$OUT/export.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>method</key><string>developer-id</string>
  <key>teamID</key><string>$TEAM</string>
  <key>signingStyle</key><string>manual</string>
  <key>signingCertificate</key><string>Developer ID Application</string>
  <key>provisioningProfiles</key><dict><key>cz.remio.app</key><string>$PROFILE_NAME</string></dict>
</dict></plist>
PLIST
xcodebuild -exportArchive -archivePath "$OUT/Remio.xcarchive" -exportPath "$OUT/export" -exportOptionsPlist "$OUT/export.plist" -quiet
codesign --verify --deep --strict --verbose=2 "$OUT/export/Remio.app"

echo "== Notarizing the app"
ditto -c -k --keepParent "$OUT/export/Remio.app" "$OUT/Remio.zip"
xcrun notarytool submit "$OUT/Remio.zip" --keychain-profile "$NOTARY_PROFILE" --wait
xcrun stapler staple "$OUT/export/Remio.app"
rm "$OUT/Remio.zip"

APP="$OUT/export/Remio.app"
else
  echo "== Checking $APP_IN"
  mkdir -p "$OUT/export"
  ditto "$APP_IN" "$OUT/export/Remio.app" # a copy, the original stays as it was
  APP="$OUT/export/Remio.app"
  codesign --verify --deep --strict --verbose=2 "$APP"
  xcrun stapler validate "$APP" || { echo "The app is not notarized and stapled: export it with Export Notarized App." >&2; exit 1; }
  plist="$APP/Contents/Info"
  [ -n "$(defaults read "$plist" SUPublicEDKey 2>/dev/null)" ] || { echo "The app has no SUPublicEDKey: set SPARKLE_PUBLIC_KEY in the Remio-DMG target." >&2; exit 1; }
  [ "$(defaults read "$plist" CFBundleShortVersionString)" = "$VERSION" ] || { echo "The app version is not $VERSION." >&2; exit 1; }
  [ "$(defaults read "$plist" CFBundleVersion)" = "$BUILD" ] || { echo "The app build is $(defaults read "$plist" CFBundleVersion), the appcast needs $BUILD." >&2; exit 1; }
fi

echo "== DMG"
DMG="$OUT/remio-$VERSION.dmg"
cp -R "$APP" "$OUT/dmg/remio.app"
ln -s /Applications "$OUT/dmg/Applications"
hdiutil create -volname remio -srcfolder "$OUT/dmg" -fs HFS+ -format UDZO "$DMG" >/dev/null
codesign --sign "Developer ID Application" --timestamp "$DMG"
xcrun notarytool submit "$DMG" --keychain-profile "$NOTARY_PROFILE" --wait
xcrun stapler staple "$DMG"
spctl --assess --type execute --verbose=2 "$APP"
spctl --assess --type open --context context:primary-signature --verbose=2 "$DMG"

echo "== Sparkle signature and appcast"
SIG=$("$SPARKLE_BIN/sign_update" "$DMG") # prints sparkle:edSignature="..." length="..."
case "$SIG" in
  'sparkle:edSignature="'*'" length="'*'"') ;;
  *) echo "unexpected sign_update output: $SIG" >&2; exit 1 ;;
esac
cat > "$OUT/appcast.xml" <<XML
<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0" xmlns:sparkle="http://www.andymatuschak.org/xml-namespaces/sparkle">
  <channel>
    <title>remio</title>
    <item>
      <title>remio $VERSION</title>
      <pubDate>$(LC_ALL=C date -u '+%a, %d %b %Y %H:%M:%S +0000')</pubDate>
      <sparkle:version>$BUILD</sparkle:version>
      <sparkle:shortVersionString>$VERSION</sparkle:shortVersionString>
      <sparkle:minimumSystemVersion>15.0</sparkle:minimumSystemVersion>
      <sparkle:fullReleaseNotesLink>https://github.com/$REPO/releases/tag/$TAG</sparkle:fullReleaseNotesLink>
      <enclosure url="https://github.com/$REPO/releases/download/$TAG/remio-$VERSION.dmg" type="application/octet-stream" $SIG/>
    </item>
  </channel>
</rss>
XML
xmllint --noout "$OUT/appcast.xml"
(cd "$OUT" && shasum -a 256 "remio-$VERSION.dmg" > SHA256SUMS)

cat <<DONE

Done: $OUT/remio-$VERSION.dmg and $OUT/appcast.xml

Upload (creates the tags $TAG and, the first time, mac-appcast; run it only when you want to publish):
  gh release create $TAG --repo $REPO --latest=false --title "remio Mac $VERSION" --generate-notes "$OUT/remio-$VERSION.dmg" "$OUT/SHA256SUMS"
  gh release view mac-appcast --repo $REPO >/dev/null 2>&1 || gh release create mac-appcast --repo $REPO --latest=false --title "remio Mac update feed" --notes "The appcast of the Mac app (Sparkle). Do not edit."
  gh release upload mac-appcast "$OUT/appcast.xml" --repo $REPO --clobber
Upload the DMG first and the appcast last: the appcast is what makes installed apps look for the update.
DONE
