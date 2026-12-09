#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-only
# Development on the device from this machine, over ssh.
#
#   sh scripts/dev.sh sync       copy the sources to the device
#   sh scripts/dev.sh setup      sync, then create or update the Python environment (downloads packages on the device)
#   sh scripts/dev.sh test       sync and run the Python tests on the device
#   sh scripts/dev.sh service    sync and install the development service (runs the daemon as root from the synced sources)
#   sh scripts/dev.sh restart    sync and restart the development service
#   sh scripts/dev.sh status | logs [n] | stop | remove
#
# HIX_HOST    ssh destination (default: legion). It needs passwordless sudo for service, restart, logs, stop and remove.
# HIX_REMOTE  folder on the device (default: /opt/handheld-input-extender-dev)
set -eu

host=${HIX_HOST:-legion}
remote=${HIX_REMOTE:-/opt/handheld-input-extender-dev}
unit=hix-dev.service
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)

on_device() { ssh -o BatchMode=yes "$host" "$@"; }

desktop_app() {      # the installed Electron with this app's electron/ as its app.asar: it draws the page of the built-in panel
    staging=$(mktemp -d)
    mkdir "$staging/app" && cp -R "$root/electron" "$root/package.json" "$staging/app/"
    "$root/node_modules/.bin/asar" pack "$staging/app" "$staging/app.asar"
    scp -q "$staging/app.asar" "$host:$remote/app.asar.new"
    rm -rf "$staging"
    on_device "test -d '$remote/desktop' || cp -R /opt/handheld-input-extender/desktop '$remote/desktop'
        mv '$remote/app.asar.new' '$remote/desktop/resources/app.asar' && chmod -R a+rX '$remote/desktop'"
}

sync_sources() {
    (cd "$root" && yarn -s build:frontend >/dev/null)      # the screens the daemon serves for web access
    on_device "test -d '$remote' || sudo install -d -m 755 -o \$(id -un) -g \$(id -gn) '$remote'"
    rsync -az --delete --exclude .venv --exclude __pycache__ --exclude .pytest_cache \
        "$root/backend" "$root/devices" "$root/scripts" "$root/native" "$host:$remote/"
    rsync -az --delete "$root/frontend/dist/" "$host:$remote/web/"
    desktop_app
    on_device "make -s -C '$remote/native'"      # hix-panel and the guard library: the sync removed what was built
}

setup() {
    sync_sources
    on_device "test -d '$remote/venv' || python3 -m venv --system-site-packages '$remote/venv'
        '$remote/venv/bin/pip' install -q -r '$remote/backend/requirements-dev.txt'"
}

case "${1:-}" in
    sync) sync_sources ;;
    setup) setup ;;
    test) sync_sources; on_device "cd '$remote/backend' && '$remote/venv/bin/python' -m pytest -q -p no:cacheprovider" ;;
    service)
        sync_sources
        on_device "sed 's|@ROOT@|$remote|g' '$remote/scripts/hix-dev.service.in' | sudo tee /etc/systemd/system/$unit >/dev/null
            sudo systemctl daemon-reload && sudo systemctl restart $unit && sleep 2 && systemctl --no-pager status $unit | head -12" ;;
    restart) sync_sources; on_device "sudo systemctl restart $unit && sleep 2 && systemctl is-active $unit" ;;
    status) on_device "systemctl --no-pager status $unit | head -20" ;;
    logs) on_device "sudo journalctl -u $unit --no-pager -n ${2:-60} -o cat" ;;
    stop) on_device "sudo systemctl stop $unit" ;;
    remove) on_device "sudo systemctl disable --now $unit 2>/dev/null; sudo rm -f /etc/systemd/system/$unit; sudo systemctl daemon-reload; sudo rm -rf '$remote'" ;;
    *) sed -n '3,15p' "$0"; exit 2 ;;
esac
