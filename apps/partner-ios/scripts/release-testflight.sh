#!/usr/bin/env bash
set -euo pipefail

# Release JYT Partner (iOS) to TestFlight using an App Store Connect API key.
#
# Required environment variables:
#   TEAM_ID            Apple Developer Team ID (10 characters)
#   ASC_KEY_ID         App Store Connect API Key ID
#   ASC_ISSUER_ID      App Store Connect API Issuer ID
#   ASC_KEY_PATH       Path to the downloaded AuthKey_<KEYID>.p8 file
#
# Optional:
#   VERSION            Marketing version override (default: project MARKETING_VERSION)
#   BUILD_NUMBER       Build number override (default: project CURRENT_PROJECT_VERSION)
#   SKIP_UPLOAD=1      Archive and export only; do not upload
#   SIGNING_STYLE      "automatic" (default) or "manual"
#   PROVISIONING_PROFILE  Provisioning profile name (required when SIGNING_STYLE=manual)
#   SIGNING_CERTIFICATE   Distribution certificate name (default: "Apple Distribution")
#   KEYCHAIN_PATH      Keychain containing the distribution identity (manual signing)

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PROJECT="$ROOT/JYTPartner.xcodeproj"
SCHEME="JYTPartner"
BUILD_DIR="$ROOT/build"
ARCHIVE="$BUILD_DIR/JYTPartner.xcarchive"
EXPORT_DIR="$BUILD_DIR/export"
IPA="$EXPORT_DIR/JYTPartner.ipa"

for var in TEAM_ID ASC_KEY_ID ASC_ISSUER_ID ASC_KEY_PATH; do
  if [[ -z "${!var:-}" ]]; then
    echo "error: $var is not set" >&2
    exit 1
  fi
done

if [[ ! -f "$ASC_KEY_PATH" ]]; then
  echo "error: API key not found at $ASC_KEY_PATH" >&2
  exit 1
fi

SIGNING_STYLE="${SIGNING_STYLE:-automatic}"
SIGNING_CERTIFICATE="${SIGNING_CERTIFICATE:-Apple Distribution}"

if [[ "$SIGNING_STYLE" == "manual" && -z "${PROVISIONING_PROFILE:-}" ]]; then
  echo "error: PROVISIONING_PROFILE is required when SIGNING_STYLE=manual" >&2
  exit 1
fi

mkdir -p "$BUILD_DIR"
KEYS_DIR="$BUILD_DIR/private_keys"
mkdir -p "$KEYS_DIR"
KEY_ABS="$(cd "$(dirname "$ASC_KEY_PATH")" && pwd)/$(basename "$ASC_KEY_PATH")"
ln -sf "$KEY_ABS" "$KEYS_DIR/AuthKey_${ASC_KEY_ID}.p8"
export API_PRIVATE_KEYS_DIR="$KEYS_DIR"

VERSION_ARGS=()
if [[ -n "${VERSION:-}" ]]; then
  VERSION_ARGS+=(MARKETING_VERSION="$VERSION")
fi
if [[ -n "${BUILD_NUMBER:-}" ]]; then
  VERSION_ARGS+=(CURRENT_PROJECT_VERSION="$BUILD_NUMBER")
fi

AUTH_ARGS=(
  -allowProvisioningUpdates
  -authenticationKeyPath "$KEY_ABS"
  -authenticationKeyID "$ASC_KEY_ID"
  -authenticationKeyIssuerID "$ASC_ISSUER_ID"
)

SIGNING_ARGS=()
OTHER_SIGNING_ARGS=()
if [[ "$SIGNING_STYLE" == "manual" ]]; then
  SIGNING_ARGS+=(
    CODE_SIGN_STYLE=Manual
    CODE_SIGN_IDENTITY="$SIGNING_CERTIFICATE"
    PROVISIONING_PROFILE_SPECIFIER="$PROVISIONING_PROFILE"
  )
  if [[ -n "${KEYCHAIN_PATH:-}" ]]; then
    security unlock-keychain -p "" "$KEYCHAIN_PATH" || true
    OTHER_SIGNING_ARGS+=(OTHER_CODE_SIGN_FLAGS="--keychain $KEYCHAIN_PATH")
  fi
fi

echo "==> Archiving $SCHEME (team $TEAM_ID, $SIGNING_STYLE signing)"
xcodebuild archive \
  -project "$PROJECT" \
  -scheme "$SCHEME" \
  -configuration Release \
  -destination 'generic/platform=iOS' \
  -archivePath "$ARCHIVE" \
  "${AUTH_ARGS[@]}" \
  DEVELOPMENT_TEAM="$TEAM_ID" \
  ${SIGNING_ARGS[@]+"${SIGNING_ARGS[@]}"} \
  ${OTHER_SIGNING_ARGS[@]+"${OTHER_SIGNING_ARGS[@]}"} \
  ${VERSION_ARGS[@]+"${VERSION_ARGS[@]}"} \
  | tee "$BUILD_DIR/archive.log"

if [[ "$SIGNING_STYLE" == "manual" ]]; then
  PROVISIONING_BLOCK="<key>provisioningProfiles</key>
  <dict>
    <key>com.jyt.partner</key>
    <string>${PROVISIONING_PROFILE}</string>
  </dict>
  <key>signingCertificate</key>
  <string>${SIGNING_CERTIFICATE}</string>"
else
  PROVISIONING_BLOCK=""
fi

cat > "$BUILD_DIR/ExportOptions.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>method</key>
  <string>app-store-connect</string>
  <key>destination</key>
  <string>export</string>
  <key>signingStyle</key>
  <string>${SIGNING_STYLE}</string>
  <key>teamID</key>
  <string>${TEAM_ID}</string>
  ${PROVISIONING_BLOCK}
  <key>uploadSymbols</key>
  <true/>
</dict>
</plist>
PLIST

echo "==> Exporting .ipa"
rm -rf "$EXPORT_DIR"
xcodebuild -exportArchive \
  -archivePath "$ARCHIVE" \
  -exportPath "$EXPORT_DIR" \
  -exportOptionsPlist "$BUILD_DIR/ExportOptions.plist" \
  "${AUTH_ARGS[@]}" \
  ${OTHER_SIGNING_ARGS[@]+"${OTHER_SIGNING_ARGS[@]}"} \
  | tee "$BUILD_DIR/export.log"

if [[ "${SKIP_UPLOAD:-0}" == "1" ]]; then
  echo "==> SKIP_UPLOAD=1; IPA left at $IPA"
  exit 0
fi

echo "==> Validating .ipa"
xcrun altool --validate-app \
  -f "$IPA" \
  -t ios \
  --api-key "$ASC_KEY_ID" \
  --api-issuer "$ASC_ISSUER_ID" \
  | tee "$BUILD_DIR/validate.log"

echo "==> Uploading to App Store Connect"
xcrun altool --upload-app \
  -f "$IPA" \
  -t ios \
  --api-key "$ASC_KEY_ID" \
  --api-issuer "$ASC_ISSUER_ID" \
  | tee "$BUILD_DIR/upload.log"

echo "==> Uploaded. Track processing in App Store Connect > TestFlight."
