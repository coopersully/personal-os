#!/bin/bash
# Type-checks the iPhone widget and notification extensions and the app's Siri intents,
# without an Xcode project, so Swift that cannot compile is caught before someone builds the app.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
target="$(sed -n 's/.*deploymentTarget: "\(.*\)".*/\1/p' "$root/targets/widgets/expo-target.config.js")"
xcrun --sdk iphonesimulator swiftc -typecheck -swift-version 5 -parse-as-library \
  -application-extension -module-name NohmiWidgets \
  -target "$(uname -m)-apple-ios$target-simulator" \
  "$root"/targets/widgets/*.swift "$root"/targets/widgets/_shared/*.swift
# The app builds the shared files and the Siri intents itself, outside the extension.
xcrun --sdk iphonesimulator swiftc -typecheck -swift-version 5 -parse-as-library \
  -module-name nohmi -target "$(uname -m)-apple-ios$target-simulator" \
  "$root"/native/app-shortcuts/*.swift "$root"/targets/widgets/_shared/*.swift
# The extension that puts workspace icons and senders on notifications.
xcrun --sdk iphonesimulator swiftc -typecheck -swift-version 5 -parse-as-library \
  -application-extension -module-name NohmiNotifications \
  -target "$(uname -m)-apple-ios$target-simulator" "$root"/targets/notifications/*.swift
echo "iPhone widgets, Siri intents and notifications type-check"
