#!/usr/bin/env bash
#
# Create the one-time RSA recipient key for an encrypted GitHub signing backup.
# The private key is passphrase-protected and remains outside the repository.
#
set -euo pipefail
umask 077

key_dir="${PKTUBE_RECOVERY_KEY_DIR:-$HOME/.config/pktube/signing-recovery}"
private_key="$key_dir/recipient-private.pem"
public_key="$key_dir/recipient-public.pem"

if [[ -e "$key_dir" ]]; then
  echo "Refusing to overwrite existing recovery-key directory: $key_dir" >&2
  exit 1
fi

command -v openssl >/dev/null || { echo "OpenSSL is required." >&2; exit 1; }
mkdir -m 700 -p "$key_dir"
trap 'rm -f "$private_key" "$public_key"; rmdir "$key_dir" 2>/dev/null || true' ERR

# OpenSSL prompts for a private-key passphrase; it is never stored in a file.
openssl genpkey \
  -algorithm RSA \
  -pkeyopt rsa_keygen_bits:3072 \
  -aes-256-cbc \
  -out "$private_key"
chmod 600 "$private_key"
openssl pkey -in "$private_key" -pubout -out "$public_key"
chmod 644 "$public_key"
trap - ERR

echo "Recovery key pair created:"
echo "  private: $private_key (keep private; passphrase-protected)"
echo "  public:  $public_key (paste this into the manual workflow input)"
echo "Back up the private key and remember its passphrase; without both, decryption is impossible."
