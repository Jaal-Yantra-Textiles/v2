#!/bin/bash
# Runs the sign-up wizard rule checks (scripts/signup-rules-check/main.swift) against
# JYTPartner/SignUpWizard.swift on the Mac. Exit code 1 on any failure.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
out="$(mktemp -d)/signup-rules-check"
xcrun swiftc -o "$out" \
  "$here/../JYTPartner/SignUpWizard.swift" \
  "$here/signup-rules-check/main.swift"
"$out"
