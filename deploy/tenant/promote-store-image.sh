#!/usr/bin/env bash
# Give one exact image the tag dedicated stores update to.
#   promote-store-image.sh <image@sha256:…> <tag>
# The digest does not change, so its signature (made on the digest by
# build-arm64.yml) still covers it. Checked after tagging, not assumed.
set -euo pipefail
SRC="${1:?image@sha256:…}"; TAG="${2:?tag}"
[[ "$SRC" =~ @sha256:[0-9a-f]{64}$ ]] || { echo "name an exact digest, not a tag: $SRC" >&2; exit 1; }
want="${SRC##*@}"; name="${SRC%@*}"
docker buildx imagetools create --prefer-index=false -t "$name:$TAG" "$SRC"
# (`{{.Manifest.Digest}}` prints a whole report instead of the digest: use json.)
got=$(docker buildx imagetools inspect "$name:$TAG" --format '{{json .Manifest}}' | python3 -c 'import sys,json; print(json.load(sys.stdin)["digest"])')
[ "$got" = "$want" ] || { echo "$name:$TAG points at $got, expected $want" >&2; exit 1; }
echo "$name:$TAG = $want"
