#!/bin/bash
# SPDX-License-Identifier: GPL-3.0-only
# Takes everything that is needed to find why the device or Steam's UI stopped, in one go: `incident.sh <folder>` (as root).
# Each part is separate and limited in time, so that one that hangs does not hold back the rest.
out=${1:?folder}; mkdir -p "$out"; cd "$out" || exit 1
user=gyuholee; steam_logs=/home/$user/.local/share/Steam/logs
run() { name=$1; shift; timeout 25 "$@" > "$name" 2>&1; }

{ date; uptime; free -m; for f in cpu memory io; do echo "psi $f: $(head -1 /proc/pressure/$f)"; done; } > system.txt
run ps.txt ps -eo pid,ppid,stat,etime,pcpu,rss,wchan:24,cmd --sort=-pcpu
run drm.txt bash -c 'for c in /sys/class/drm/card*-*; do echo "$(basename $c) $(cat $c/status) $(cat $c/enabled)"; done; echo "reserved: $(cat /run/hix-drm-reserved 2>&1)"'
run inputs.txt bash -c 'cat /proc/bus/input/devices | grep -E "^(N:|H:)"'
run coredumps.txt coredumpctl list --no-pager

# call stacks of the processes that can be the one that is stuck (the state and where each thread waits come first)
stacks() {
  for spec in "steamwebhelper:$(pgrep -f 'steamwebhelper --type=zygote --no-sandbox' | head -1)" "steam:$(pgrep -f 'steamrt64/steam ' | head -1)" \
              "gamescope:$(pgrep -f '^gamescope --generate' | head -1)" "xwayland:$(pgrep -x Xwayland | head -1)" \
              "daemon:$(pgrep -f 'python -m app$' | head -1)" "overlay:$(pgrep -f 'python -m app.overlay' | head -1)" \
              "hixpanel:$(pgrep -x hix-panel | head -1)" "inputplumber:$(pgrep -x inputplumber | head -1)" \
              "pluginloader:$(pgrep -f 'PluginLoader|plugin_loader' | head -1)"; do
    name=${spec%%:*}; pid=${spec#*:}; [ -n "$pid" ] || continue
    stack_of "$name" "$pid"
  done
  # the pages of Steam's UI run in the processes that steamwebhelper makes, and the picture goes through one of them: any can be stuck
  for pid in $(pgrep -f steamwebhelper); do stack_of "webhelper-$pid" "$pid"; done
}
stack_of() {
  name=$1; pid=$2
  {
    echo "pid $pid $(tr '\0' ' ' < /proc/$pid/cmdline | cut -c1-140)"
    for t in /proc/$pid/task/*; do echo "  thread ${t##*/} $(awk '/^State/{print $2}' $t/status) wait=$(cat $t/wchan 2>/dev/null)"; done
    timeout 20 eu-stack -p "$pid" 2>&1 | grep -E '^TID|#[0-9]+ '
  } > "stack-$name.txt" 2>&1
}
stacks

# the journal, without what floods it
since="-10min"
run kernel.txt journalctl -k --no-pager --since "$since"
run gamescope.txt bash -c "journalctl --no-pager --since '$since' -t gamescope-session | grep -v SetManualGpuClock"
run steam.txt bash -c "journalctl --no-pager --since '$since' -t steam | grep -v -E 'SetManualGpuClock|crash_reporting'"
run daemon.txt journalctl -u hix-dev -u handheld-input-extender --no-pager --since "$since" -o short-precise
run inputplumber.txt journalctl -u inputplumber --no-pager --since "$since"
run pluginloader.txt journalctl -u plugin_loader --no-pager --since "$since"
run system-journal.txt bash -c "journalctl --no-pager --since '$since' -p warning | grep -v -E 'SetManualGpuClock|UFW'"

# what Steam's own logs say, and what the fingers did
for f in webhelper_js.txt console-linux.txt controller.txt webhelper.txt steamui_system.txt; do
  run "steam-$f" bash -c "tail -400 $steam_logs/$f | grep -v -E 'ReactTreePatcher|Patch step|SetManualGpuClock'"
done
run touch.txt bash -c 'tail -200 /tmp/touchrec.log'
echo "done $(date +%T)" > done.txt
