#!/bin/sh
# Runs the command as the owner of the mounted source, so that files written to
# mounted folders belong to the developer and not to root.
set -e

owner_uid=$(stat -c %u /app/api)
owner_gid=$(stat -c %g /app/api)

# Docker creates ./data as root when it does not exist on the host yet. The web service has no data folder.
if [ -d /app/data ]; then
  chown "$owner_uid:$owner_gid" /app/data
fi

export HOME=/tmp
exec setpriv --reuid="$owner_uid" --regid="$owner_gid" --clear-groups "$@"
