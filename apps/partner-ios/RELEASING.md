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

## Automated releases (GitHub Actions)

`.github/workflows/partner-ios-release.yml` archives, exports, and uploads to
TestFlight automatically:

- **push to `main`** touching `apps/partner-ios/**` → build + upload
- **Run workflow** (manual) → optional `version` override, or `skip_upload`

Store these repository secrets (Settings → Secrets and variables → Actions):

| Secret | Value |
| --- | --- |
| `PARTNER_IOS_TEAM_ID` | Apple Developer Team ID |
| `PARTNER_IOS_ASC_KEY_ID` | App Store Connect API Key ID |
| `PARTNER_IOS_ASC_ISSUER_ID` | App Store Connect API Issuer ID |
| `PARTNER_IOS_ASC_KEY_P8_BASE64` | `base64 -i AuthKey_<KEYID>.p8` |
| `PARTNER_IOS_DIST_CERT_P12_BASE64` | `base64 -i distribution.p12` |
| `PARTNER_IOS_DIST_CERT_PASSWORD` | password used when exporting the `.p12` |
| `PARTNER_IOS_PROVISIONING_PROFILE_BASE64` | `base64 -i JYTPartner.mobileprovision` |

Until all seven exist the job **skips with a notice** instead of failing.

The CI build number is derived from the workflow run
(`100 + run_number * 10 + run_attempt`), so CI uploads never collide with each
other.

⚠️ **A manual upload after CI must pass a higher `BUILD_NUMBER`.** The project
file holds a low build number (e.g. `4`), while CI builds start above `100`.
App Store Connect rejects a build number that is not higher than the last one
for the same version, so check the latest build in TestFlight and run e.g.
`BUILD_NUMBER=<latest + 1> ./scripts/release-testflight.sh`.

The distribution certificate and App Store provisioning profile expire yearly.
When the profile expires, refresh `PARTNER_IOS_PROVISIONING_PROFILE_BASE64`.

## After upload

1. Wait for **App Store Connect → TestFlight** processing to finish.
2. Add internal testers and distribute the build.
3. For App Store review, fill in metadata, screenshots, privacy details, and
   submit the build.

## What the project already handles

- App icon (1024×1024, no alpha) generated from the Android “Luna” asset.
- Camera / microphone / photo-library usage descriptions.
- Privacy manifest declaring `UserDefaults` (`CA92.1`) and the data the app
  sends (email, phone, photos/videos, user ID, push token; linked, not tracking).
  Keep the App Store Connect privacy answers in step with it.
- `ITSAppUsesNonExemptEncryption = false` (standard HTTPS only).
- Push entitlement resolved per configuration: `development` for Debug,
  `production` for Release.
- iPad runs in full-screen portrait mode (`UIRequiresFullScreen`).

## Notes

- Debug builds use the `development` APNs environment; Release uses
  `production`.
- **Push reaches iPhones only if the backend has APNs configured**:
  `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_PRIVATE_KEY` (the `.p8` PEM) and
  `APNS_BUNDLE_ID=com.jyt.partner`. Leave `APNS_ENV` unset for TestFlight/App
  Store builds (production); set `APNS_ENV=sandbox` only for Debug builds.
  Without these the backend logs `APNs not configured … skipping iOS push`.
- `NSAllowsLocalNetworking` is enabled only so Debug can reach localhost over
  HTTP. Production traffic uses HTTPS.
