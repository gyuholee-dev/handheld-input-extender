#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-only
# Builds the Decky plugin here and puts it into Decky Loader on the device (development). Decky is restarted.
#
#   sh scripts/install-decky.sh           install
#   sh scripts/install-decky.sh remove    take it out again
#
# HIX_HOST  ssh destination with passwordless sudo (default: legion)
# HIX_USER  the user whose Decky gets the plugin (default: the owner of game mode, else uid 1000)
set -eu

host=${HIX_HOST:-legion}
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
user=${HIX_USER:-$(ssh -o BatchMode=yes "$host" 'id -un 1000')}
plugins=/home/$user/homebrew/plugins
target=$plugins/handheld-input-extender
stage=/tmp/hix-decky

ssh -o BatchMode=yes "$host" "sudo test -d '$plugins'" || { echo "no Decky plugins folder at $plugins" >&2; exit 1; }

if [ "${1:-}" = "remove" ]; then
    ssh -o BatchMode=yes "$host" "sudo rm -rf '$target' && sudo systemctl restart plugin_loader"
    echo "removed"
    exit 0
fi

(cd "$root/decky" && yarn -s install --frozen-lockfile && yarn -s build)
rsync -a --delete --exclude __pycache__ "$root/decky/dist" "$root/decky/py_modules" "$root/decky/main.py" \
    "$root/decky/plugin.json" "$root/decky/package.json" "$root/decky/LICENSE" "$host:$stage/"
ssh -o BatchMode=yes "$host" "sudo rm -rf '$target' && sudo cp -r $stage '$target' && sudo chmod -R a+rX '$target' && rm -rf $stage && sudo systemctl restart plugin_loader"
echo "installed into $target"
