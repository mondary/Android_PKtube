#!/usr/bin/env bash
#
# Decrypt the one-day, RSA-OAEP/AES-256-CBC-HMAC signing backup artifact.
# The recovered files are written outside the repository with owner-only access.
#
set -euo pipefail
umask 077

usage() {
  echo "Usage: $0 <pktube-signing-backup.enc.tar> [recipient-private.pem]" >&2
  exit 2
}

[[ $# -ge 1 && $# -le 2 ]] || usage

archive="$1"
private_key="${2:-$HOME/.config/pktube/signing-recovery/recipient-private.pem}"
output_dir="${PKTUBE_SIGNING_DIR:-$HOME/.config/pktube/release-signing}"

[[ -s "$archive" ]] || { echo "Encrypted artifact not found: $archive" >&2; exit 1; }
[[ -s "$private_key" ]] || { echo "Recipient private key not found: $private_key" >&2; exit 1; }
[[ ! -e "$output_dir" ]] || {
  echo "Refusing to overwrite existing signing directory: $output_dir" >&2
  exit 1
}

command -v openssl >/dev/null || { echo "OpenSSL is required." >&2; exit 1; }
command -v python3 >/dev/null || { echo "Python 3 is required." >&2; exit 1; }

tmp="$(mktemp -d "${TMPDIR:-/tmp}/pktube-signing-decrypt.XXXXXX")"
trap 'rm -rf "$tmp"' EXIT
mkdir -m 700 "$tmp/files"

# Extract only the expected flat files; never trust paths embedded in an archive.
python3 - "$archive" "$tmp/files" <<'PY'
import os
import sys
import tarfile

archive, destination = sys.argv[1:]
expected = {
    "wrapped-key.bin": 16 * 1024,
    "iv.bin": 16,
    "hmac.bin": 32,
    "ciphertext.bin": 2 * 1024 * 1024,
}

with tarfile.open(archive, "r:") as bundle:
    members = bundle.getmembers()
    if {member.name for member in members} != set(expected):
        raise SystemExit("Unexpected files in encrypted artifact.")
    for member in members:
        if not member.isfile() or member.size > expected[member.name]:
            raise SystemExit("Invalid encrypted artifact member.")
        source = bundle.extractfile(member)
        if source is None:
            raise SystemExit("Could not read encrypted artifact.")
        path = os.path.join(destination, member.name)
        descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(descriptor, "wb") as target:
            target.write(source.read())
PY

openssl pkeyutl -decrypt \
  -inkey "$private_key" \
  -in "$tmp/files/wrapped-key.bin" \
  -out "$tmp/secret-keys.bin" \
  -pkeyopt rsa_padding_mode:oaep \
  -pkeyopt rsa_oaep_md:sha256

[[ $(wc -c < "$tmp/secret-keys.bin" | tr -d ' ') == 64 ]] || {
  echo "Recovered encryption key has an invalid size." >&2
  exit 1
}
[[ $(wc -c < "$tmp/files/iv.bin" | tr -d ' ') == 16 ]] || {
  echo "Encrypted artifact has an invalid IV." >&2
  exit 1
}
[[ $(wc -c < "$tmp/files/hmac.bin" | tr -d ' ') == 32 ]] || {
  echo "Encrypted artifact has an invalid authentication code." >&2
  exit 1
}

dd if="$tmp/secret-keys.bin" of="$tmp/aes-key.bin" bs=32 count=1 status=none
dd if="$tmp/secret-keys.bin" of="$tmp/hmac-key.bin" bs=32 skip=1 count=1 status=none
key_hex="$(od -An -vtx1 "$tmp/aes-key.bin" | tr -d ' \n')"
hmac_key_hex="$(od -An -vtx1 "$tmp/hmac-key.bin" | tr -d ' \n')"
iv_hex="$(od -An -vtx1 "$tmp/files/iv.bin" | tr -d ' \n')"
cat "$tmp/files/iv.bin" "$tmp/files/ciphertext.bin" > "$tmp/authenticated.bin"
openssl dgst -sha256 -mac HMAC -macopt "hexkey:$hmac_key_hex" -binary \
  "$tmp/authenticated.bin" > "$tmp/calculated-hmac.bin"

if ! cmp -s "$tmp/files/hmac.bin" "$tmp/calculated-hmac.bin"; then
  echo "Encrypted artifact authentication failed; no files were recovered." >&2
  exit 1
fi

openssl enc -aes-256-cbc -d -nosalt \
  -K "$key_hex" \
  -iv "$iv_hex" \
  -in "$tmp/files/ciphertext.bin" \
  -out "$tmp/signing-material.tar"

mkdir -m 700 -p "$(dirname "$output_dir")"
mkdir -m 700 "$output_dir"

python3 - "$tmp/signing-material.tar" "$output_dir" <<'PY'
import os
import sys
import tarfile

archive, destination = sys.argv[1:]
expected = {
    "release.keystore": 1024 * 1024,
    "alias": 4096,
    "store-password": 4096,
    "key-password": 4096,
    "certificate.sha256": 128,
}

with tarfile.open(archive, "r:") as bundle:
    members = bundle.getmembers()
    if {member.name for member in members} != set(expected):
        raise SystemExit("Unexpected files in decrypted signing bundle.")
    for member in members:
        if not member.isfile() or member.size > expected[member.name]:
            raise SystemExit("Invalid decrypted bundle member.")
        source = bundle.extractfile(member)
        if source is None:
            raise SystemExit("Could not read decrypted signing bundle.")
        path = os.path.join(destination, member.name)
        descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(descriptor, "wb") as target:
            target.write(source.read())

for name in expected:
    if os.path.getsize(os.path.join(destination, name)) == 0:
        raise SystemExit(f"Empty signing file: {name}")
PY

echo "Signing material recovered to: $output_dir"
echo "Directory and files are owner-only; keep this directory outside Git and backed up securely."
