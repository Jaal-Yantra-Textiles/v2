# Releasing JYT Partner for iOS

Bundle ID: `com.jyt.partner`
Release backend: `https://v3.jaalyantra.com`

The `Release` configuration is what ships. `Debug` points at
`http://localhost:9000`.

## One-time setup

1. **Apple Developer Program** membership is required (a free Personal Team
   cannot upload to TestFlight/App Store).
2. In **App Store Connect → Apps**, create the app record for
   `com.jyt.partner` if it does not exist. TestFlight builds attach to this
   record.
3. In **App Store Connect → Users and Access → Integrations → App Store
   Connect API**, create a key with the **Admin** role and download the `.p8`
   file. Admin is needed so `-allowProvisioningUpdates` can create the Apple
   Distribution certificate and provisioning profile. Note the **Key ID** and
   **Issuer ID**.
4. Note your **Team ID** from <https://developer.apple.com/account> →
   Membership details.

## Build and upload

From `apps/partner-ios`:

```bash
export TEAM_ID=XXXXXXXXXX
export ASC_KEY_ID=XXXXXXXXXX
export ASC_ISSUER_ID=xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx
export ASC_KEY_PATH=/absolute/path/to/AuthKey_XXXXXXXXXX.p8

./scripts/release-testflight.sh
```

The script archives, exports an App Store `.ipa`, validates it, and uploads it
to App Store Connect.

Useful options:

```bash
# Build/export only, no upload
SKIP_UPLOAD=1 ./scripts/release-testflight.sh

# Override version/build for this run
VERSION=0.4.0 BUILD_NUMBER=5 ./scripts/release-testflight.sh

# Manual distribution signing (needed when the team has no registered device,
# so automatic signing cannot create a development profile)
SIGNING_STYLE=manual \
PROVISIONING_PROFILE="JYT Partner App Store" \
SIGNING_CERTIFICATE="Apple Distribution" \
KEYCHAIN_PATH=/path/to/build.keychain-db \
./scripts/release-testflight.sh
```

### Manual signing setup (first release / no registered devices)

Automatic signing requires a registered device to mint a development profile.
For a team with no devices, create an Apple Distribution certificate and an
`IOS_APP_STORE` provisioning profile once via the App Store Connect API (or the
developer portal), install the identity into a keychain, and pass
`SIGNING_STYLE=manual` as above. The generated cert/profile are reusable for
subsequent uploads.

Version and build number live in `JYTPartner.xcodeproj` (`MARKETING_VERSION`,
`CURRENT_PROJECT_VERSION`). App Store Connect rejects duplicate build numbers,
so bump `CURRENT_PROJECT_VERSION` for every upload.

## After upload

1. Wait for **App Store Connect → TestFlight** processing to finish.
2. Add internal testers and distribute the build.
3. For App Store review, fill in metadata, screenshots, privacy details, and
   submit the build.

## What the project already handles

- App icon (1024×1024, no alpha) generated from the Android “Luna” asset.
- Camera / microphone / photo-library usage descriptions.
- Privacy manifest declaring `UserDefaults` (`CA92.1`).
- `ITSAppUsesNonExemptEncryption = false` (standard HTTPS only).
- Push entitlement resolved per configuration: `development` for Debug,
  `production` for Release.
- iPad runs in full-screen portrait mode (`UIRequiresFullScreen`).

## Notes

- Debug builds use the `development` APNs environment; Release uses
  `production`.
- `NSAllowsLocalNetworking` is enabled only so Debug can reach localhost over
  HTTP. Production traffic uses HTTPS.
