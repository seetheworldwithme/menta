#!/bin/bash
# Trusted infrastructure job only. Task containers never receive these privileges.
set -euo pipefail
key="$1"
size_mib="$2"
[[ "$key" =~ ^[a-z][a-z0-9-]+-u-[a-f0-9]{32}$ ]]
[[ "$size_mib" =~ ^[0-9]+$ ]] && (( size_mib >= 256 && size_mib <= 1048576 ))
exec 9>/images/.provision.lock
flock 9
file="/images/$key.ext4"
[[ ! -L "$file" ]]
if [[ ! -e "$file" ]]; then
  available=$(df -Pm /images | awk 'NR==2 {print $4}')
  (( available > size_mib + 1024 )) || { echo 'Insufficient backing storage' >&2; exit 1; }
  # Reserve actual backing capacity so all admitted users can reach their quota.
  rm -f "$file.preparing"
  fallocate -l "${size_mib}M" "$file.preparing"
  mkfs.ext4 -q -m 0 "$file.preparing"
  mv "$file.preparing" "$file"
fi
loop=$(losetup -j "$file" | cut -d: -f1 | head -n1)
if [[ -z "$loop" ]]; then loop=$(losetup --find --show "$file"); fi
# Docker's local volume driver mounts in the daemon namespace; expose only the
# matching loop device node there. No host filesystem or disk is formatted.
minor=$(stat -c '%T' "$loop")
node="/host-dev/$(basename "$loop")"
if [[ ! -e "$node" ]]; then mknod "$node" b 7 "$((16#$minor))"; fi
mkdir -p /mnt/user
mount -o nosuid,nodev "$loop" /mnt/user
chown 1000:1000 /mnt/user
chmod 700 /mnt/user
umount /mnt/user
printf '%s\n' "$loop"
