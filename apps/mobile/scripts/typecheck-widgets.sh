#!/bin/bash
# Type-checks the iPhone widget extension (widgets, Live Activity and App Intents) without an Xcode
# project, so Swift that cannot compile is caught before someone builds the app.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
target="$(sed -n 's/.*deploymentTarget: "\(.*\)".*/\1/p' "$root/targets/widgets/expo-target.config.js")"
xcrun --sdk iphonesimulator swiftc -typecheck -swift-version 5 -parse-as-library \
  -application-extension -module-name NohmiWidgets \
  -target "$(uname -m)-apple-ios$target-simulator" \
  "$root"/targets/widgets/*.swift "$root"/targets/widgets/_shared/*.swift
echo "iPhone widgets type-check"
