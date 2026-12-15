#!/usr/bin/env bash
# Device build only. Node plugin builds do not use a Playdate SDK.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .tools
cd .tools
extract() {
  local url="$1" archive="$2" checksum="$3" output="$4"
  if [[ ! -s "$archive" ]]; then
    curl -fsSL --retry 2 "$url" -o "$archive"
  fi
  echo "$checksum  $archive" | sha256sum -c -
  if [[ ! -e "$output" ]]; then
    local stage
    stage=$(mktemp -d)
    tar -xzf "$archive" --strip-components=1 -C "$stage"
    mv "$stage" "$output"
  fi
}
base=https://download.panic.com/playdate_sdk/Linux
extract "$base/PlaydateSDK-3.1.2.tar.gz" pd-linux-3.1.2.tar.gz 7e3d912611e82f79007afd2a3a9e68a19c8bfc7025b5f761805f21368470d793 sdk-current
extract "$base/PlaydateSDK-3.0.0.tar.gz" pd-linux-3.0.0.tar.gz d550e816df61b1cfdb4fd640ce5893522a18e4112bfb5f03badd0fe85cc5e7ed sdk
extract https://monocypher.org/download/monocypher-4.0.2.tar.gz mono.tgz 38d07179738c0c90677dba3ceb7a7b8496bcfea758ba1a53e803fed30ae0879c mono
