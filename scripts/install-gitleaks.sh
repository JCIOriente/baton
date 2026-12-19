#!/usr/bin/env bash
# Installs the pinned gitleaks release, checksum-verified. Used by `make setup`, baton's setup
# steps and CI, so all three scan with the same version. Does nothing if that version is on PATH.
#
# Installs into $GITLEAKS_INSTALL_DIR, else /usr/local/bin when writable, else ~/.local/bin.
# To upgrade: bump VERSION and copy the four sums from the release's checksums.txt.
set -euo pipefail

VERSION=8.30.1

if command -v gitleaks >/dev/null 2>&1 && [ "$(gitleaks version 2>/dev/null)" = "$VERSION" ]; then
  echo "gitleaks $VERSION already installed: $(command -v gitleaks)"
  exit 0
fi

case "$(uname -s)" in
  Linux) os=linux ;;
  Darwin) os=darwin ;;
  *) echo "install-gitleaks: unsupported OS $(uname -s); install gitleaks $VERSION by hand" >&2; exit 1 ;;
esac
case "$(uname -m)" in
  x86_64 | amd64) arch=x64 ;;
  aarch64 | arm64) arch=arm64 ;;
  *) echo "install-gitleaks: unsupported CPU $(uname -m); install gitleaks $VERSION by hand" >&2; exit 1 ;;
esac
case "${os}_${arch}" in
  linux_x64) sha=551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb ;;
  linux_arm64) sha=e4a487ee7ccd7d3a7f7ec08657610aa3606637dab924210b3aee62570fb4b080 ;;
  darwin_x64) sha=dfe101a4db2255fc85120ac7f3d25e4342c3c20cf749f2c20a18081af1952709 ;;
  darwin_arm64) sha=b40ab0ae55c505963e365f271a8d3846efbc170aa17f2607f13df610a9aeb6a5 ;;
esac

if [ -n "${GITLEAKS_INSTALL_DIR:-}" ]; then
  dir=$GITLEAKS_INSTALL_DIR
elif [ -w /usr/local/bin ]; then
  dir=/usr/local/bin
else
  dir=$HOME/.local/bin
fi
mkdir -p "$dir"

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
name="gitleaks_${VERSION}_${os}_${arch}.tar.gz"
curl -fsSLo "$tmp/$name" "https://github.com/gitleaks/gitleaks/releases/download/v${VERSION}/${name}"
actual=$( (command -v sha256sum >/dev/null && sha256sum "$tmp/$name" || shasum -a 256 "$tmp/$name") | cut -d' ' -f1)
if [ "$actual" != "$sha" ]; then
  echo "install-gitleaks: checksum mismatch for $name (expected $sha, got $actual)" >&2
  exit 1
fi
tar -xzf "$tmp/$name" -C "$tmp" gitleaks
install -m 0755 "$tmp/gitleaks" "$dir/gitleaks"
echo "Installed gitleaks $VERSION to $dir/gitleaks"

case ":$PATH:" in
  *":$dir:"*) ;;
  *) echo "Note: $dir is not on PATH; add it so \`make secrets\` finds gitleaks." >&2 ;;
esac
