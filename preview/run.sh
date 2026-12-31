#!/bin/bash
# Temporary: renders the widgets to pictures on a macOS runner.
set -uo pipefail
root=$PWD; out=$root/preview/out; mkdir -p "$out" /tmp/pv/ios /tmp/pv/mac
{
echo "== iPhone type-check"; bash apps/mobile/scripts/typecheck-widgets.sh
echo "== Mac widgets"; bash apps/desktop/macos/scripts/build-widgets.sh
} > /tmp/build.log 2>&1; grep -E "error|==|type-check" /tmp/build.log | sort -u | head -80 > "$out/build.txt"
srcs=(); while read -r f; do sed -e 's/^@main struct PersonalOsWidgets/struct PersonalOsWidgets/' -e '/PersonalOsWidgets.swift/!s/widgetFamily) private/pvFamily) private/' "$f" > "/tmp/pv/mac/$(basename "$f")"; done < apps/desktop/macos/build/sources.txt
xcrun swiftc -swift-version 5 -parse-as-library -target "$(uname -m)-apple-macosx14.0" /tmp/pv/mac/*.swift preview/Shared.swift preview/Mac.swift -o /tmp/pv/macrender > /tmp/mac.log 2>&1
grep error /tmp/mac.log | sort -u | head -40 > "$out/mac.txt"; /tmp/pv/macrender "$out" >> "$out/mac.txt" 2>&1
for f in apps/mobile/targets/widgets/*.swift apps/mobile/targets/widgets/_shared/*.swift; do sed 's/^@main$//' "$f" > "/tmp/pv/ios/$(basename "$f")"; done
app=/tmp/pv/P.app; mkdir -p $app
xcrun --sdk iphonesimulator swiftc -swift-version 5 -parse-as-library -target "$(uname -m)-apple-ios17.0-simulator" /tmp/pv/ios/*.swift preview/Shared.swift preview/IOS.swift -o $app/P > /tmp/ios.log 2>&1
grep error /tmp/ios.log | sort -u | head -40 > "$out/ios.txt"
cat > $app/Info.plist <<P
<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>dev.preview.widgets</string><key>CFBundleExecutable</key><string>P</string><key>CFBundleName</key><string>P</string><key>CFBundleVersion</key><string>1</string><key>CFBundleShortVersionString</key><string>1</string><key>MinimumOSVersion</key><string>17.0</string><key>UILaunchScreen</key><dict/></dict></plist>
P
if [ -x $app/P ]; then
  id=$(xcrun simctl list devices available -j | python3 -c "import json,sys;d=json.load(sys.stdin)['devices'];print([x['udid'] for k in sorted(d) if 'iOS' in k for x in d[k] if 'iPhone' in x['name']][-1])")
  xcrun simctl boot "$id"; xcrun simctl bootstatus "$id" -b >/dev/null; codesign -s - --force $app
  xcrun simctl install "$id" $app && xcrun simctl launch "$id" dev.preview.widgets >> "$out/ios.txt" 2>&1
  data=$(xcrun simctl get_app_container "$id" dev.preview.widgets data)
  for i in $(seq 30); do [ -f "$data/Documents/done" ] && break; sleep 2; done
  cp "$data"/Documents/*.png "$out/" ; ls "$data/Documents" >> "$out/ios.txt"
  ls -t ~/Library/Logs/DiagnosticReports/P-* 2>/dev/null | head -1 | xargs -I{} head -c 6000 {} >> "$out/ios.txt"
fi
(cd apps/desktop/macos && swift test > /tmp/test.log 2>&1); grep -E "error|failed|Executed" /tmp/test.log | sort -u | head -40 > "$out/test.txt"
rm -f "$out"/{lock,lock2,daysizes}.png
exit 0
