#!/bin/bash
# Adds this Mac to nohmi. It needs no administrator password, opens nothing to the network and
# changes no setting. To undo it: launchctl bootout "gui/$(id -u)/xyz.nohmi.reporter", then delete
# ~/Library/LaunchAgents/xyz.nohmi.reporter.plist and ~/Library/Application Support/nohmi-reporter.
set -euo pipefail

main() {
  local api="__NOHMI_API__" code="${1:-}" label="xyz.nohmi.reporter"
  local folder="$HOME/Library/Application Support/nohmi-reporter"
  local plist="$HOME/Library/LaunchAgents/$label.plist"
  [ "$(uname)" = Darwin ] || { echo "This is for a Mac."; exit 1; }
  [[ "$code" =~ ^add_[A-Za-z0-9_-]{20,}$ ]] || { echo "Copy the whole line from nohmi."; exit 1; }

  local model name kind machine token
  model="$(system_profiler SPHardwareDataType | sed -n 's/^ *Model Name: //p')"
  case "$model" in
    "Mac mini") name="Mac Mini"; kind=mini ;;
    MacBook*) name="MacBook"; kind=laptop ;;
    "Mac Studio") name="Mac Studio"; kind=desktop ;;
    iMac*) name="iMac"; kind=desktop ;;
    *) name="Mac"; kind=desktop ;;
  esac
  # Tells this Mac from another of the same model. Only its fingerprint is sent.
  machine="$(ioreg -rd1 -c IOPlatformExpertDevice | sed -n 's/.*"IOPlatformUUID" = "\(.*\)"/\1/p' | shasum -a 256 | cut -c1-64)"

  umask 077
  mkdir -p "$folder" "$HOME/Library/LaunchAgents"
  curl -fsS "$api/v1/computer-reports/reporter/macos" -o "$folder/reporter.js"
  token="$(printf '{"code":"%s","name":"%s","platform":"macos","kind":"%s","machine":"%s"}' "$code" "$name" "$kind" "$machine" |
    curl -fsS -H 'content-type: application/json' --data-binary @- "$api/v1/computer-reports/pair" |
    sed -n 's/.*"token":"\([^"]*\)".*/\1/p')" || token=""
  [ -n "$token" ] || { echo "nohmi didn't accept the code. It works once, for 30 minutes. Get a new one."; exit 1; }
  # Stop the old one and wait until it is gone, so it can't write over what comes next.
  launchctl bootout "gui/$(id -u)/$label" 2>/dev/null || true
  for _ in $(seq 1 20); do
    launchctl print "gui/$(id -u)/$label" >/dev/null 2>&1 || break
    sleep 0.5
  done
  printf 'Authorization: Computer %s' "$token" > "$folder/token"
  rm -f "$folder/state.json"
  # What this Mac may do when nohmi asks. A Mac Mini stays on, so it can wake the others.
  [ -f "$folder/settings.json" ] ||
    { [ "$kind" = mini ] && echo '{"can":["wake"]}' || echo '{"can":[]}'; } > "$folder/settings.json"

  cat > "$plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>$label</string>
<key>ProgramArguments</key><array>
<string>/usr/bin/osascript</string><string>-l</string><string>JavaScript</string>
<string>$folder/reporter.js</string></array>
<key>RunAtLoad</key><true/>
<key>StartInterval</key><integer>30</integer>
<key>ProcessType</key><string>Background</string>
<key>AbandonProcessGroup</key><true/>
</dict></plist>
PLIST
  for try in 1 2 3 4 5; do
    launchctl bootstrap "gui/$(id -u)" "$plist" 2>/dev/null && break
    [ "$try" -lt 5 ] || { echo "macOS didn't start the reporter. Get a new line and try again."; exit 1; }
    sleep 2
  done
  echo "Done. $name shows up in nohmi within a minute."
}

# The whole script has arrived before anything runs.
main "$@"
