# App Store screenshots

Raw captures of the partner app, taken against demo fixtures — no account,
no backend, no network. Two personas, three display sizes:

| Folder | Screen | Pixels (portrait) | Simulator |
| --- | --- | --- | --- |
| `appstore-6.9` | iPhone 6.9" | 1320 × 2868 | iPhone 16 Pro Max |
| `appstore-6.3` | iPhone 6.3" | 1206 × 2622 | iPhone 16 Pro |
| `appstore-6.1` | iPhone 6.1" | 1179 × 2556 | iPhone 16 |
| `appstore-ipad-13` | iPad 13" | 2064 × 2752 | iPad Pro 13-inch (M5) |

Each folder holds the same two sets:

| Folder | Persona | Tabs |
| --- | --- | --- |
| `commerce/` | manufacturer / weaver | Home · Orders · (+) · Designs · Profile (10 shots) |
| `individual/` | individual partner | Home · Tasks · (+) · Folders · Profile (7 shots) |

App Store Connect takes at most 10 screenshots per display size. The demo
build opens Add a product already filled in (`DemoFixtures.addProductPrefill`),
since every simulator has a different photo library.

Every PNG keeps its native simulator resolution, so it lands inside one of
the sizes App Store Connect accepts for that display class (the 6.1"/6.3"
slot takes 1179×2556 or 1206×2622 — both are provided). The iOS 26 simulator
renders the 6.1" iPhone one pixel narrow (1178×2556); `capture.sh` repeats the
last pixel column so the file is exactly 1179×2556 — same pixels, no
resampling.

## Regenerating

```bash
# 1. Build the demo variant and install it on the target simulator.
DEVICE=<udid> ./build-demo.sh

# 2. Capture. Pass a persona or run both.
DEVICE=<udid> OUT="$PWD/appstore-6.3" ./capture.sh all
```

`DEVICE` selects the simulator (defaults to the iPhone 16 Pro Max). `OUT`
selects the output root (defaults to `appstore-6.9`). The status bar is
overridden to 9:41 / full battery so the shots are consistent. If a flow
step fails, whatever was captured up to that point is still kept and the run
reports the count.

On iPad, run the `-ipad` flows (the keyboard lifts the login form, so the tap points differ):

```bash
DEVICE=<ipad-udid> ./build-demo.sh
DEVICE=<ipad-udid> OUT="$PWD/appstore-ipad-13" FLOWS=-ipad ./capture.sh all
```

Check the output matches the expected pixels:

```bash
./verify-sizes.sh appstore-6.9 appstore-6.3 appstore-6.1
```

## How the demo data works

`JYTPartner/DemoFixtures.swift` is compiled only with
`SWIFT_ACTIVE_COMPILATION_CONDITIONS="DEBUG DEMO_SCREENSHOTS"`, so release
builds contain no fixtures. When present it answers the endpoints the app
calls (`partners/me`, `partners/details`, the store and its products, orders, designs, production runs, inventory orders,
incoming deliveries, tasks, folders, payment submissions) with realistic
textile-business JSON, and short-circuits login/refresh.

Launch arguments, used by the Maestro flows:

- `-DemoPersona individual|manufacturer` — which workspace `/partners/me`
  reports, which drives the tab set.
- `-DemoSignedOut YES` — clears the keychain token so the run starts on login.

Imagery is loaded from Unsplash at capture time, so the machine running
`capture.sh` needs network access.

## Flows

`flows/*.yaml` are Maestro flows: they launch the app with the persona
argument, sign in, and name each screenshot. Filenames map to the order in
the folder; the raw PNGs are what you upload to App Store Connect, uncropped
and unframed.

Only one simulator should be booted while a flow runs — Maestro picks up a
stray booted device otherwise. Shut down the others first:

```bash
xcrun simctl shutdown all
```
