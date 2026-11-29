#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-only
# Installs Handheld Input Extender on the handheld, from a clone of this repository. Run it there as your own user:
#
#   sh scripts/install.sh              daemon, Decky plugin and desktop app
#   sh scripts/install.sh uninstall    remove them again (profiles and settings are kept)
#   sh scripts/install.sh purge        remove them with the profiles and settings
#
# Needs InputPlumber, Python 3 with python-evdev, python-xlib and python-pillow, node, yarn, and sudo. The Python
# packages of the daemon and the build tools are downloaded.
set -eu

name=handheld-input-extender
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
target=/opt/$name
unit=$name.service
desktop=/usr/share/applications/$name.desktop
user=$(id -un 1000 2>/dev/null || id -un)
home=$(getent passwd "$user" | cut -d: -f6)
plugin=$home/homebrew/plugins/$name

uninstall() {
    sudo systemctl disable --now "$unit" 2>/dev/null || true
    sudo rm -f "/etc/systemd/system/$unit" "$desktop"
    sudo rm -rf "$target"
    sudo systemctl daemon-reload
    if sudo test -d "$plugin"; then
        sudo rm -rf "$plugin"
        sudo systemctl restart plugin_loader
    fi
}

case "${1:-install}" in
    uninstall) uninstall; echo "Removed. Profiles and settings stay in /var/lib/$name."; exit 0 ;;
    purge) uninstall; sudo rm -rf "/var/lib/$name"; echo "Removed, with profiles and settings."; exit 0 ;;
    install) ;;
    *) echo "usage: install.sh [uninstall|purge]" >&2; exit 2 ;;
esac

missing=""
for tool in python3 node yarn sudo inputplumber; do
    command -v "$tool" >/dev/null 2>&1 || missing="$missing $tool"
done
for module in evdev Xlib PIL; do
    python3 -c "import $module" 2>/dev/null || missing="$missing python:$module"
done
if [ -n "$missing" ]; then
    echo "Missing:$missing" >&2
    echo "On Arch-based systems: sudo pacman -S inputplumber python-evdev python-xlib python-pillow nodejs yarn" >&2
    exit 1
fi

echo "Building the desktop app"
(cd "$root" && yarn install --frozen-lockfile && yarn build:frontend && yarn electron-builder --linux dir)

echo "Installing the daemon into $target"
sudo systemctl stop hix-dev.service 2>/dev/null || true      # the development service uses the same port
sudo systemctl stop "$unit" 2>/dev/null || true
sudo rm -rf "$target"
sudo mkdir -p "$target"
sudo cp -R "$root/backend/app" "$root/backend/requirements.txt" "$target/"
sudo mkdir -p "$target/backend"
sudo mv "$target/app" "$target/requirements.txt" "$target/backend/"
sudo cp -R "$root/devices" "$root/LICENSE" "$root/THIRD_PARTY_NOTICES" "$target/"
sudo cp -R "$root/frontend/dist" "$target/web"          # web access
sudo find "$target" -name __pycache__ -type d -prune -exec rm -rf {} +
sudo python3 -m venv --system-site-packages "$target/venv"
sudo "$target/venv/bin/pip" install -q -r "$target/backend/requirements.txt"
sed "s|@ROOT@|$target|g" "$root/scripts/$name.service.in" | sudo tee "/etc/systemd/system/$unit" >/dev/null

echo "Installing the desktop app"
sudo cp -R "$root/dist/linux-unpacked" "$target/desktop"
sudo cp "$root/electron/assets/icon.png" "$target/icon.png"
sudo chmod -R a+rX "$target"
sudo tee "$desktop" >/dev/null <<ENTRY
[Desktop Entry]
Type=Application
Name=Handheld Input Extender
Comment=Remap buttons, touchscreen and wheel
Exec=$target/desktop/$name
Icon=$target/icon.png
Categories=Utility;Game;
ENTRY

sudo systemctl daemon-reload
sudo systemctl enable --now "$unit"

if sudo test -d "$home/homebrew/plugins"; then
    echo "Installing the Decky plugin"
    (cd "$root/decky" && yarn install --frozen-lockfile && yarn build)
    sudo rm -rf "$plugin"
    sudo mkdir -p "$plugin"
    sudo cp -R "$root/decky/dist" "$root/decky/py_modules" "$root/decky/main.py" "$root/decky/plugin.json" \
        "$root/decky/package.json" "$root/decky/LICENSE" "$plugin/"
    sudo find "$plugin" -name __pycache__ -type d -prune -exec rm -rf {} +
    sudo chmod -R a+rX "$plugin"
    sudo systemctl restart plugin_loader
else
    echo "Decky Loader is not installed: the plugin was skipped."
fi

echo "Done. Profiles are edited in the desktop app; they work in game mode."
