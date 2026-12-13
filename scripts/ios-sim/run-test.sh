#!/usr/bin/env bash
# Runs one PwaTopEdgeTests method on the booted simulator. Retries once: on a busy
# runner xcodebuild sometimes can't see the simulator for a moment ("Unable to find a
# device"). Usage: run-test.sh <method> <prefix>; needs UDID and SHOTS in the environment.
set -uo pipefail
for attempt in 1 2 3; do
  xcrun simctl bootstatus "$UDID" -b > /dev/null
  TEST_RUNNER_SCREENS_DIR="$SHOTS" TEST_RUNNER_SHOT_PREFIX="$2" \
  xcodebuild test-without-building -project scripts/ios-sim/PwaShots.xcodeproj -scheme UITests \
    -destination "platform=iOS Simulator,id=$UDID" -derivedDataPath "$RUNNER_TEMP/dd" \
    -only-testing:"UITests/PwaTopEdgeTests/$1" > "$SHOTS/xcodebuild-$2-$1-$attempt.log" 2>&1
  code=$?
  tail -5 "$SHOTS/xcodebuild-$2-$1-$attempt.log"
  [ $code -eq 0 ] && exit 0
  grep -q "Unable to find a device" "$SHOTS/xcodebuild-$2-$1-$attempt.log" || exit $code
  echo "Simulator not visible to xcodebuild yet; retrying ($attempt)"
  sleep 15
done
exit 1
