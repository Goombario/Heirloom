#!/usr/bin/env bash
# Opens the Home Screen web app, then screenshots it at the top and after a scroll.
# The screenshots come from simctl, which is reliable on a busy runner where XCUIScreen
# times out. Usage: capture-webapp.sh <prefix>; needs UDID and SHOTS in the environment.
set -euo pipefail
prefix=$1
run_test() { scripts/ios-sim/run-test.sh "$1" "$prefix"; }
run_test testCaptureWebApp
sleep 2
xcrun simctl io "$UDID" screenshot "$SHOTS/$prefix-webapp-top.png"
run_test testScrollWebApp
xcrun simctl io "$UDID" screenshot "$SHOTS/$prefix-webapp-scrolled.png"
# A page under the app top bar, long enough to scroll content up to the status bar.
run_test testOpenOptions || echo "Options did not open"
xcrun simctl io "$UDID" screenshot "$SHOTS/$prefix-options-top.png"
run_test testScrollWebApp
xcrun simctl io "$UDID" screenshot "$SHOTS/$prefix-options-scrolled.png"
