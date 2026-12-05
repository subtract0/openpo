#!/usr/bin/env bash
# Run on a separate machine with age and trusted SSH access to the OpenPO Compose host.
# Usage: backup-offhost.sh root@host /private/backup/directory age1...
set -euo pipefail
umask 077
host=${1:?SSH destination required}
dest=${2:?Backup directory required}
recipient=${3:?age public recipient required}
[[ $host != -* && $recipient == age1* ]]
mkdir -p "$dest"
work=$(mktemp -d "$dest/.openpo.XXXXXX")
trap 'rm -rf -- "$work"' EXIT
remote=(ssh -T -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=12 "$host")

# The SQL snapshot precedes the archive copy. Invoices only reference completed archive writes.
"${remote[@]}" 'docker exec openpo-postgres sh -ec '\''exec pg_dump -Fc --no-owner --no-acl -U "$POSTGRES_USER" "$POSTGRES_DB"'\''' |
  age -r "$recipient" -o "$work/database.dump.age"
"${remote[@]}" 'docker exec openpo-api tar -C /var/lib/openpo-worm -czf - .' |
  age -r "$recipient" -o "$work/invoices.tar.gz.age"
# Only the data-decryption key is needed to read restored vendor records.
"${remote[@]}" 'docker exec openpo-api sh -ec '\''test "${#OPENPO_MASTER_KEY_HEX}" -eq 64 && printf "%s" "$OPENPO_MASTER_KEY_HEX"'\''' |
  age -r "$recipient" -o "$work/data-key.age"
(cd "$work" && shasum -a 256 ./*.age > SHA256SUMS)
stamp=$(date -u +%Y%m%dT%H%M%SZ)
final="$dest/$stamp"
[[ ! -e $final ]]
mv "$work" "$final"
# Expire only dated snapshots made by this command after a new successful snapshot exists.
for snapshot in "$dest"/????????T??????Z; do
  [[ -f "$snapshot/SHA256SUMS" && -f "$snapshot/database.dump.age" &&
     -f "$snapshot/invoices.tar.gz.age" && -f "$snapshot/data-key.age" ]] || continue
  if [[ -n $(find "$snapshot" -maxdepth 0 -type d -mtime +29 -print) ]]; then
    rm -f -- "$snapshot"/{SHA256SUMS,database.dump.age,invoices.tar.gz.age,data-key.age}
    rmdir "$snapshot" 2>/dev/null || true
  fi
done
echo "$final"
