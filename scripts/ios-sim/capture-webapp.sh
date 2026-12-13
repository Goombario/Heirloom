#!/usr/bin/env bash
# Opens the Home Screen web app, then screenshots it at the top and after a scroll.
# The screenshots come from simctl, which is reliable on a busy runner where XCUIScreen
# times out. Usage: capture-webapp.sh <prefix>; needs UDID and SHOTS in the environment.
set -euo pipefail
prefix=$1
run_test() {
  TEST_RUNNER_SCREENS_DIR="$SHOTS" TEST_RUNNER_SHOT_PREFIX="$prefix" \
  xcodebuild test-without-building -project scripts/ios-sim/PwaShots.xcodeproj -scheme UITests \
    -destination "id=$UDID" -derivedDataPath "$RUNNER_TEMP/dd" -quiet \
    -only-testing:"UITests/PwaTopEdgeTests/$1"
}
run_test testCaptureWebApp
sleep 2
xcrun simctl io "$UDID" screenshot "$SHOTS/$prefix-webapp-top.png"
run_test testScrollWebApp
xcrun simctl io "$UDID" screenshot "$SHOTS/$prefix-webapp-scrolled.png"
