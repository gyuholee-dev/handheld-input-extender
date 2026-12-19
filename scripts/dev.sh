#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-only
# Development on the device from this machine, over ssh. The sources go straight into the installed app (scripts/install.sh
# has to have been run there once): there is one copy, and it is the newest.
# The web screen then has the development page too: http://<device>:9476/dev/ (not in a released install).
#
#   sh scripts/dev.sh sync       copy the sources to the device and build what is built there
#   sh scripts/dev.sh restart    sync and restart the service
#   sh scripts/dev.sh setup      sync, add the packages for the tests to the Python environment, and restart
#   sh scripts/dev.sh test       sync and run the Python tests on the device
#   sh scripts/dev.sh status | logs [n] | stop
#   sh scripts/dev.sh release    take the development settings away again and restart
#
# HIX_HOST    ssh destination (default: legion). It needs passwordless sudo.
set -eu

host=${HIX_HOST:-legion}
name=handheld-input-extender
target=/opt/$name
unit=$name.service
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)

on_device() { ssh -o BatchMode=yes "$host" "$@"; }

copy() { rsync -rltz --delete --rsync-path="sudo rsync" "$@"; }

desktop_app() {      # the app.asar of the installed desktop app: what package.json's build.files names
    staging=$(mktemp -d)
    mkdir -p "$staging/app/frontend" && cp -R "$root/electron" "$root/package.json" "$staging/app/"
    cp -R "$root/frontend/dist" "$staging/app/frontend/"
    "$root/node_modules/.bin/asar" pack "$staging/app" "$staging/app.asar"
    scp -q "$staging/app.asar" "$host:/tmp/hix-app.asar"
    rm -rf "$staging"
    on_device "sudo install -m 644 /tmp/hix-app.asar '$target/desktop/resources/app.asar' && rm /tmp/hix-app.asar"
    copy "$root/electron/assets/icon.png" "$host:$target/app-icon.png"      # the menu entry's
}

sync_sources() {
    on_device "test -d '$target/desktop'" || { echo "Not installed on $host: run scripts/install.sh there once." >&2; exit 1; }
    (cd "$root" && HIX_DEV_TOOLS=1 yarn -s build:frontend >/dev/null)      # the screens the daemon serves, with /dev/
    copy --exclude .venv --exclude __pycache__ --exclude .pytest_cache "$root/backend" "$root/devices" "$root/scripts" "$host:$target/"
    copy --exclude hix-panel --exclude '*.so' "$root/native" "$host:$target/"       # what was built there stays
    copy "$root/frontend/dist/" "$host:$target/web/"
    desktop_app
    on_device "sudo make -s -C '$target/native' && sudo chmod -R a+rX '$target'
        sed 's|@ROOT@|$target|g' '$target/scripts/$name.service.in' | sudo tee /etc/systemd/system/$unit >/dev/null
        sudo install -D -m 644 '$target/scripts/dev.conf' /etc/systemd/system/$unit.d/dev.conf
        sudo systemctl daemon-reload"
}

restart() { on_device "sudo systemctl enable -q $unit && sudo systemctl restart $unit && sleep 2 && systemctl is-active $unit"; }

case "${1:-}" in
    sync) sync_sources ;;
    restart) sync_sources; restart ;;
    setup) sync_sources; on_device "sudo '$target/venv/bin/pip' install -q -r '$target/backend/requirements-dev.txt'"; restart ;;
    test) sync_sources
        copy --exclude __pycache__ "$root/tools" "$root/extensions" "$host:$target/"
        on_device "cd '$target/backend' && PYTHONDONTWRITEBYTECODE=1 '$target/venv/bin/python' -m pytest -q -p no:cacheprovider" ;;
    status) on_device "systemctl --no-pager status $unit | head -20" ;;
    logs) on_device "sudo journalctl -u $unit --no-pager -n ${2:-60} -o cat" ;;
    stop) on_device "sudo systemctl stop $unit" ;;
    release) (cd "$root" && yarn -s build:frontend >/dev/null)      # without the development pages
        copy "$root/frontend/dist/" "$host:$target/web/"
        on_device "sudo rm -rf /etc/systemd/system/$unit.d && sudo systemctl daemon-reload && sudo systemctl restart $unit" ;;
    *) sed -n '3,15p' "$0"; exit 2 ;;
esac
