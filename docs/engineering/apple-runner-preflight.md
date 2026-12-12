# Apple runner preflight receipt (NOH-143)

Package 03 of the Expo platform migration (NOH-140). Recorded 2026-12-05 on the owner's own Mac at
repository SHA `663f3da68b63663320e52d349b3a0a446e1764d5`. Read-only inventory plus one unsigned simulator
build and the native Mac tests. No signing, notarization, TestFlight, App Store Connect or production
access was exercised, and nothing was installed.

## Tool versions

| Tool | Result |
| --- | --- |
| macOS / Xcode | Darwin 27.2.0 (arm64); Xcode 27.1 (27A9275); `xcode-select` -> `/Applications/Xcode.app/Contents/Developer` |
| Swift | 6.4 |
| Simulator runtimes | iOS 27.0 (24A434) with iPhone 18 Pro / Pro Max and five iPad devices; iOS 27.1 (24A94425) installed with no devices created |
| CocoaPods | 1.17.0 (needs a UTF-8 locale, see Findings) |
| Java | OpenJDK 22.0.1 |
| Maestro | **not installed** (`maestro: command not found`) |
| Rust | rustc 1.97.0 via rustup (stable default; 1.95.0 and 1.98.1 also present); targets aarch64-apple-darwin, x86_64-apple-darwin, aarch64-apple-ios, aarch64-apple-ios-sim |
| Node / pnpm | v22.23.3 / 11.1.2 |
| Docker Compose | v5.8.1 |
| Code-signing identities | 1 valid: an Apple Development identity. No Apple Distribution, Developer ID or installer identity. |
| Physical iPhone (devicectl) | One paired iPhone 17 Pro, state `unavailable` (not connected or locked) |

## Readiness

| Channel | Status | Evidence and blocker | Owner |
| --- | --- | --- | --- |
| iPhone simulator build and launch | **Ready** | `build:simulator` succeeded and the app installed and launched on the iPhone 18 Pro simulator (below). | NOH-147 |
| iPhone simulator automation (Maestro flow) | **Blocked** | Maestro CLI is missing and there is no checked-in Maestro flow directory in `apps/mobile`. Java 22 is present. Installing Maestro needs the owner's approval; the supported Java version must be confirmed when pinning. | NOH-147 |
| Signed physical iPhone | **Blocked** | The only paired device is unavailable and only a development identity exists. No distribution identity, provisioning, TestFlight or App Store Connect access was verified (out of scope here). | NOH-162 |
| Mac Apple Silicon | **Ready for build and test** | `test:native` passed. An arm64 release build is installed in `/Applications`. Release signing and notarization not verified. | NOH-161 |
| Mac Intel | **Blocked** | The x86_64 Rust target is installed, but no Intel hardware or runner exists and no Intel artifact was built or tested. | NOH-161 |
| Mac signed release, notarization, updater | **Not checked** | Requires the trusted release runner and credentials. | NOH-161 |

## Simulator launch

- Command: `LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 pnpm --filter @personal-os/mobile build:simulator`
  (Expo prebuild, `pod install`, Release `xcodebuild`, ad-hoc signed, `generic/platform=iOS Simulator`).
- Result: `** BUILD SUCCEEDED **`. Wall time was roughly two hours on this Mac because the script builds
  Release with `-jobs 2`; schedule it as a long job.
- App: `apps/mobile/build/DerivedData/Build/Products/Release-iphonesimulator/nohmi.app` (git-ignored),
  bundle id `app.personal-os.mobile`, version 0.1.0.
- Launched on iPhone 18 Pro (iOS 27.0) via `xcrun simctl install` and `launch`; the Today screen rendered.
  The launch was not isolated: the Release build rendered signed-in account data, so confirm the API
  origin before using it for any mutating test.

## Mac native tests

`pnpm --filter @personal-os/desktop test:native`: passed. Cargo 78 passed, 0 failed; Swift 115 tests,
0 failures. `build:expo-demo` was not run (out of scope for this preflight).

## Previous build artifacts

- `apps/desktop/src-tauri/target`: no `.app`, `.dmg` or `.ipa` present (no target directory in either checkout).
- `~/Library/Developer/Xcode/Archives`: directory does not exist; no archives.
- `/Applications/nohmi.app`: installed Mac build, version 0.1.72, arm64 only. Usable as an upgrade fixture source;
  no Intel build exists locally.
- `apps/mobile/build/DerivedData`: the simulator build above only.

## Findings

- `pod install` fails under a non-UTF-8 locale (`Unicode Normalization not appropriate for ASCII-8BIT`).
  Run iOS builds with `LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8`. Consider setting this in `ios-build.mjs`.
- iOS 27.1 runtime has no simulator device; only 27.0 devices are usable.

## Needs the owner

1. Approval to install a pinned Maestro CLI (and confirm its supported Java version).
2. Connect and unlock the physical iPhone, and confirm enrolled distribution signing and provisioning access.
3. Provide or designate Intel Mac hardware or runner for NOH-161.
