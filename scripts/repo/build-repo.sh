#!/bin/bash
# Build apt + dnf repository metadata for the Jaklyn Browser package repo.
#
# Usage: ./scripts/repo/build-repo.sh
#
# This generates:
#   - apt: Packages, Packages.gz, Release, Release.gpg (GPG-signed)
#   - dnf: repomd.xml, primary.xml.gz, filelists.xml.gz, other.xml.gz
#
# Requires: gpg, python3, xz, tar, ar, sha256sum, sha1sum, md5sum
set -euo pipefail

REPO_DIR="$(cd "$(dirname "$0")/../.." && pwd)/repo"
GPG_HOME="${GPG_HOME:-$HOME/.config/jaklyn-repo-gpg}"
KEY_NAME="${GPG_KEY_NAME:-Jaklyn Repository <dev@jaklyn.local>}"

export GNUPGHOME="$GPG_HOME"
mkdir -p "$GNUPGHOME"
chmod 700 "$GNUPGHOME"

# Ensure a GPG key exists for signing
if ! gpg --list-secret-keys --keyid-format=long | grep -q "sec"; then
  echo "Generating GPG key for repo signing..."
  gpg --batch --generate-key <<EOF
%echo Generating GPG key
Key-Type: RSA
Key-Length: 2048
Key-Usage: sign
Name-Real: Jaklyn Repository
Name-Email: dev@jaklyn.local
Expire-Date: 0
%no-protection
%commit
%echo Done
EOF
fi

KEY_ID=$(gpg --list-secret-keys --keyid-format=long | grep '^sec' | head -1 | awk '{print $2}' | cut -d'/' -f2)
echo "Using GPG key: $KEY_ID"

# ---------------------------------------------------------------------------
# apt: copy deb into pool, generate Packages + Packages.gz
# ---------------------------------------------------------------------------
echo "Building apt metadata..."

DEB_FILE=$(find "$REPO_DIR/pool" -name '*.deb' | head -1)
DEB_BASENAME=$(basename "$DEB_FILE")
DEB_REL_PATH=$(echo "$DEB_FILE" | sed "s|$REPO_DIR/||")

# Extract control info from deb
DEB_CONTROL_DIR=$(mktemp -d)
ar x "$DEB_FILE" control.tar.gz -O 2>/dev/null | tar -xz -C "$DEB_CONTROL_DIR" 2>/dev/null || true

DEB_PACKAGE=$(grep '^Package:' "$DEB_CONTROL_DIR/control" 2>/dev/null | head -1 | sed 's/^Package: *//' || echo "jaklyn-browser")
DEB_VERSION=$(grep '^Version:' "$DEB_CONTROL_DIR/control" 2>/dev/null | head -1 | sed 's/^Version: *//' || echo "0.6.0")
DEB_ARCH=$(grep '^Architecture:' "$DEB_CONTROL_DIR/control" 2>/dev/null | head -1 | sed 's/^Architecture: *//' || echo "amd64")
DEB_MAINTAINER=$(grep '^Maintainer:' "$DEB_CONTROL_DIR/control" 2>/dev/null | head -1 | sed 's/^Maintainer: *//' || echo "Jaklyn <dev@jaklyn.local>")
DEB_DESCRIPTION=$(grep -A1 '^Description:' "$DEB_CONTROL_DIR/control" 2>/dev/null | tail -1 | sed 's/^ *//' || echo "Minimal tabbed web browser")
DEB_SECTION=$(grep '^Section:' "$DEB_CONTROL_DIR/control" 2>/dev/null | head -1 | sed 's/^Section: *//' || echo "net")
DEB_PRIORITY=$(grep '^Priority:' "$DEB_CONTROL_DIR/control" 2>/dev/null | head -1 | sed 's/^Priority: *//' || echo "optional")

DEB_SIZE=$(stat -c%s "$DEB_FILE")
DEB_MD5=$(md5sum "$DEB_FILE" | awk '{print $1}')
DEB_SHA1=$(sha1sum "$DEB_FILE" | awk '{print $1}')
DEB_SHA256=$(sha256sum "$DEB_FILE" | awk '{print $1}')
DEB_SHA512=$(sha512sum "$DEB_FILE" | awk '{print $1}')

# Write Packages file
cat > "$REPO_DIR/dists/stable/main/binary-amd64/Packages" <<EOF
Package: $DEB_PACKAGE
Version: $DEB_VERSION
Section: $DEB_SECTION
Priority: $DEB_PRIORITY
Architecture: $DEB_ARCH
Maintainer: $DEB_MAINTAINER
Description: $DEB_DESCRIPTION
Filename: $DEB_REL_PATH
Size: $DEB_SIZE
MD5sum: $DEB_MD5
SHA1: $DEB_SHA1
SHA256: $DEB_SHA256
SHA512: $DEB_SHA512

EOF

# Compress Packages (apt prefers xz, falls back to gz)
gzip -c "$REPO_DIR/dists/stable/main/binary-amd64/Packages" > "$REPO_DIR/dists/stable/main/binary-amd64/Packages.gz"
xz -c "$REPO_DIR/dists/stable/main/binary-amd64/Packages" > "$REPO_DIR/dists/stable/main/binary-amd64/Packages.xz"

# ---------------------------------------------------------------------------
# apt: generate Release file
# ---------------------------------------------------------------------------
echo "Generating Release file..."

RELEASE_DATE=$(date -u '+%a, %d %b %Y %H:%M:%S +0000')

# Collect files to hash. Paths are relative to dists/stable/ (apt hashes
# only the dists tree, never the pool).
RELEASE_FILES=("main/binary-amd64/Packages"
               "main/binary-amd64/Packages.gz"
               "main/binary-amd64/Packages.xz")

# Build hash sections grouped by type, one indented entry per file.
MD5_SECTION=""
SHA1_SECTION=""
SHA256_SECTION=""
SHA512_SECTION=""
for rel in "${RELEASE_FILES[@]}"; do
  FULL="$REPO_DIR/dists/stable/$rel"
  SIZE=$(stat -c%s "$FULL")
  MD5=$(md5sum "$FULL" | awk '{print $1}')
  SHA1=$(sha1sum "$FULL" | awk '{print $1}')
  SHA256=$(sha256sum "$FULL" | awk '{print $1}')
  SHA512=$(sha512sum "$FULL" | awk '{print $1}')
  MD5_SECTION+=" $MD5 $SIZE $rel"$'\n'
  SHA1_SECTION+=" $SHA1 $SIZE $rel"$'\n'
  SHA256_SECTION+=" $SHA256 $SIZE $rel"$'\n'
  SHA512_SECTION+=" $SHA512 $SIZE $rel"$'\n'
done

{
  printf 'Origin: Jaklyn\n'
  printf 'Label: Jaklyn Browser\n'
  printf 'Suite: stable\n'
  printf 'Version: 1.0\n'
  printf 'Codename: stable\n'
  printf 'Date: %s\n' "$RELEASE_DATE"
  printf 'Architectures: amd64\n'
  printf 'Components: main\n'
  printf 'Description: Jaklyn Browser APT repository\n'
  printf 'MD5Sum:\n%s' "$MD5_SECTION"
  printf 'SHA1:\n%s' "$SHA1_SECTION"
  printf 'SHA256:\n%s' "$SHA256_SECTION"
  printf 'SHA512:\n%s' "$SHA512_SECTION"
} > "$REPO_DIR/dists/stable/Release"

# Sign Release (armored detached signature + clearsigned InRelease).
echo "Signing Release file..."
rm -f "$REPO_DIR/dists/stable/Release.sig" "$REPO_DIR/dists/stable/Release.gpg" "$REPO_DIR/dists/stable/InRelease"
gpg --batch --yes --default-key "$KEY_NAME" --detach-sign --armor "$REPO_DIR/dists/stable/Release"
mv "$REPO_DIR/dists/stable/Release.asc" "$REPO_DIR/dists/stable/Release.gpg"
gpg --batch --yes --default-key "$KEY_NAME" --clearsign "$REPO_DIR/dists/stable/Release"
mv "$REPO_DIR/dists/stable/Release.asc" "$REPO_DIR/dists/stable/InRelease"

# Publish the public key users need for their apt keyring.
gpg --batch --yes --armor --export "$KEY_NAME" > "$REPO_DIR/jaklyn-browser.asc"

# ---------------------------------------------------------------------------
# dnf: copy rpm, generate repomd metadata
# ---------------------------------------------------------------------------
echo "Building dnf metadata..."

RPM_FILE=$(find "$REPO_DIR/rpm" -name '*.rpm' | head -1)
RPM_BASENAME=$(basename "$RPM_FILE")
RPM_REL_PATH="rpm/$(basename "$RPM_FILE")"

RPM_SIZE=$(stat -c%s "$RPM_FILE")
RPM_MD5=$(md5sum "$RPM_FILE" | awk '{print $1}')
RPM_SHA1=$(sha1sum "$RPM_FILE" | awk '{print $1}')
RPM_SHA256=$(sha256sum "$RPM_FILE" | awk '{print $1}')
RPM_SHA512=$(sha512sum "$RPM_FILE" | awk '{print $1}')

# Extract rpm name/version from filename
RPM_NAME=$(echo "$RPM_BASENAME" | sed 's/-[0-9].*//')
RPM_VERSION=$(echo "$RPM_BASENAME" | sed 's/.*-//;s/\..*//')

# Generate primary.xml
python3 - "$REPO_DIR/rpm/repodata/primary.xml" "$RPM_NAME" "$RPM_VERSION" "$RPM_BASENAME" "$RPM_SIZE" "$RPM_MD5" "$RPM_SHA1" "$RPM_SHA256" "$RPM_SHA512" "$RPM_REL_PATH" <<'PYEOF'
import sys
out, name, version, basename, size, md5, sha1, sha256, sha512, relpath = sys.argv[1:]

with open(out, 'w') as f:
    f.write(f'''<?xml version="1.0" encoding="UTF-8"?>
<metadata xmlns="http://linux.duke.edu/metadata/common"
          xmlns:rpm="http://linux.duke.edu/metadata/rpm"
          packages="1">
  <package type="rpm">
    <name>{name}</name>
    <arch>x86_64</arch>
    <version epoch="0" ver="{version}" rel="1"/>
    <checksum type="sha256">{sha256}</checksum>
    <size package="{size}" installed="{size}"/>
    <location href="{relpath}"/>
    <rpm:format>
      <rpm:version epoch="0" ver="{version}" rel="1"/>
      <rpm:release>1</rpm:release>
    </rpm:format>
  </package>
</metadata>
''')
PYEOF

gzip -c "$REPO_DIR/rpm/repodata/primary.xml" > "$REPO_DIR/rpm/repodata/primary.xml.gz"

# Generate filelists.xml (minimal - just the package)
python3 - "$REPO_DIR/rpm/repodata/filelists.xml" "$RPM_NAME" "$RPM_VERSION" "$RPM_BASENAME" "$RPM_SIZE" "$RPM_MD5" "$RPM_SHA1" "$RPM_SHA256" "$RPM_SHA512" "$RPM_REL_PATH" <<'PYEOF'
import sys
out, name, version, basename, size, md5, sha1, sha256, sha512, relpath = sys.argv[1:]

with open(out, 'w') as f:
    f.write(f'''<?xml version="1.0" encoding="UTF-8"?>
<filelists xmlns="http://linux.duke.edu/metadata/filelists"
           packages="1">
  <package>
    <name>{name}</name>
    <arch>x86_64</arch>
    <version epoch="0" ver="{version}" rel="1"/>
    <checksum type="sha256">{sha256}</checksum>
  </package>
</filelists>
''')
PYEOF

gzip -c "$REPO_DIR/rpm/repodata/filelists.xml" > "$REPO_DIR/rpm/repodata/filelists.xml.gz"

# Generate other.xml (minimal)
python3 - "$REPO_DIR/rpm/repodata/other.xml" "$RPM_NAME" "$RPM_VERSION" "$RPM_BASENAME" "$RPM_SIZE" "$RPM_MD5" "$RPM_SHA1" "$RPM_SHA256" "$RPM_SHA512" "$RPM_REL_PATH" <<'PYEOF'
import sys
out, name, version, basename, size, md5, sha1, sha256, sha512, relpath = sys.argv[1:]

with open(out, 'w') as f:
    f.write(f'''<?xml version="1.0" encoding="UTF-8"?>
<other xmlns="http://linux.duke.edu/metadata/other"
       packages="1">
  <package>
    <name>{name}</name>
    <arch>x86_64</arch>
    <version epoch="0" ver="{version}" rel="1"/>
    <checksum type="sha256">{sha256}</checksum>
  </package>
</other>
''')
PYEOF

gzip -c "$REPO_DIR/rpm/repodata/other.xml" > "$REPO_DIR/rpm/repodata/other.xml.gz"

# Generate repomd.xml
PRIMARY_SIZE=$(stat -c%s "$REPO_DIR/rpm/repodata/primary.xml.gz")
PRIMARY_SHA256=$(sha256sum "$REPO_DIR/rpm/repodata/primary.xml.gz" | awk '{print $1}')
PRIMARY_MD5=$(md5sum "$REPO_DIR/rpm/repodata/primary.xml.gz" | awk '{print $1}')

FILELISTS_SIZE=$(stat -c%s "$REPO_DIR/rpm/repodata/filelists.xml.gz")
FILELISTS_SHA256=$(sha256sum "$REPO_DIR/rpm/repodata/filelists.xml.gz" | awk '{print $1}')
FILELISTS_MD5=$(md5sum "$REPO_DIR/rpm/repodata/filelists.xml.gz" | awk '{print $1}')

OTHER_SIZE=$(stat -c%s "$REPO_DIR/rpm/repodata/other.xml.gz")
OTHER_SHA256=$(sha256sum "$REPO_DIR/rpm/repodata/other.xml.gz" | awk '{print $1}')
OTHER_MD5=$(md5sum "$REPO_DIR/rpm/repodata/other.xml.gz" | awk '{print $1}')

REPOMD_TIMESTAMP=$(date +%s)

cat > "$REPO_DIR/rpm/repodata/repomd.xml" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<repometadata xmlns="http://linux.duke.edu/metadata/repo">
  <revision>$REPOMD_TIMESTAMP</revision>
  <data type="primary">
    <checksum type="sha256">${PRIMARY_SHA256}</checksum>
    <open-checksum type="sha256">${PRIMARY_SHA256}</open-checksum>
    <location href="primary.xml.gz"/>
    <timestamp>${REPOMD_TIMESTAMP}</timestamp>
    <size>${PRIMARY_SIZE}</size>
    <open-size>${PRIMARY_SIZE}</open-size>
    <package-count>1</package-count>
  </data>
  <data type="filelists">
    <checksum type="sha256">${FILELISTS_SHA256}</checksum>
    <open-checksum type="sha256">${FILELISTS_SHA256}</open-checksum>
    <location href="filelists.xml.gz"/>
    <timestamp>${REPOMD_TIMESTAMP}</timestamp>
    <size>${FILELISTS_SIZE}</size>
    <open-size>${FILELISTS_SIZE}</open-size>
    <package-count>1</package-count>
  </data>
  <data type="other">
    <checksum type="sha256">${OTHER_SHA256}</checksum>
    <open-checksum type="sha256">${OTHER_SHA256}</open-checksum>
    <location href="other.xml.gz"/>
    <timestamp>${REPOMD_TIMESTAMP}</timestamp>
    <size>${OTHER_SIZE}</size>
    <open-size>${OTHER_SIZE}</open-size>
    <package-count>1</package-count>
  </data>
</repometadata>
EOF

echo "=== Repository build complete ==="
echo "apt:    $REPO_DIR/dists/stable/"
echo "dnf:    $REPO_DIR/rpm/"
echo "GPG key: $KEY_ID"
echo ""
echo "To publish: copy repo/* to the root of the gh-pages branch (see README)"
echo "Users add with:"
echo "  apt:  curl -fsSL https://itzqu1n.github.io/Jaklyn-Browser/jaklyn-browser.asc | gpg --dearmor | sudo tee /etc/apt/keyrings/jaklyn-browser.gpg >/dev/null"
echo "        echo \"deb [signed-by=/etc/apt/keyrings/jaklyn-browser.gpg] https://itzqu1n.github.io/Jaklyn-Browser/ stable main\" | sudo tee /etc/apt/sources.list.d/jaklyn-browser.list"
echo "  dnf:  baseurl=https://itzqu1n.github.io/Jaklyn-Browser/rpm/ (gpgcheck=0 until individual rpms are signed)"
