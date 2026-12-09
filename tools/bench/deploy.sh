#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-only
# Puts the benchmark on the device: a copy of the installed Electron whose app is tools/bench/app, and bench.py.
#   sh tools/bench/deploy.sh          (HIX_HOST=legion by default)
set -e
host=${HIX_HOST:-legion}
here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
root=$(CDPATH= cd -- "$here/../.." && pwd)
tmp=$(mktemp -d)
"$root/node_modules/.bin/asar" pack "$here/app" "$tmp/app.asar"
scp -q "$tmp/app.asar" "$here/bench.py" "$host:/tmp/"
ssh "$host" '
    set -e
    test -d /opt/handheld-input-extender/desktop || { echo "the installed desktop app is needed: it is the Electron that is used"; exit 1; }
    if [ ! -d /opt/hix-bench ]; then sudo cp -R /opt/handheld-input-extender/desktop /opt/hix-bench; fi
    sudo cp /tmp/app.asar /opt/hix-bench/resources/app.asar
    sudo install -m 755 /tmp/bench.py /opt/hix-bench/bench.py
    sudo chmod -R a+rX /opt/hix-bench
    rm -f /tmp/app.asar /tmp/bench.py
    echo "benchmark is in /opt/hix-bench"'
rm -rf "$tmp"
