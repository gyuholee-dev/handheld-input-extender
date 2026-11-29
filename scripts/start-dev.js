// SPDX-License-Identifier: GPL-3.0-only
// `yarn start:dev [--device]`: the desktop app from the sources, on this computer.
//   (default)   with a daemon of this computer that touches no devices (HIX_FAKE=1)
//   --device    with the daemon of the handheld, through an ssh tunnel (HIX_HOST, default "legion", needs passwordless sudo)
// The page comes from the Vite server, so saving a source file shows at once.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import electronPath from 'electron';

const root = path.join(import.meta.dirname, '..');
const device = process.argv.includes('--device');
const host = process.env.HIX_HOST || 'legion';
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'hix-dev-'));
const tokenFile = path.join(work, 'token');
const port = device ? 19475 : 19476;
const children = [];
let stopping = false;

function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill('SIGTERM');
  setTimeout(() => { fs.rmSync(work, { recursive: true, force: true }); process.exit(code); }, 800);
}
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));

const run = (command, args, options = {}) => {
  const child = spawn(command, args, { cwd: root, stdio: ['ignore', 'inherit', 'inherit'], ...options });
  children.push(child);
  return child;
};

if (device) {
  const token = execFileSync('ssh', ['-o', 'BatchMode=yes', host, 'sudo cat /run/handheld-input-extender/token']);
  fs.writeFileSync(tokenFile, token, { mode: 0o600 });
  run('ssh', ['-o', 'BatchMode=yes', '-o', 'ExitOnForwardFailure=yes', '-N', '-L', `${port}:127.0.0.1:9475`, host]);
  console.log(`[dev] daemon of ${host} through a tunnel (restart this when the daemon restarts: its token changes)`);
} else {
  run(path.join(root, 'backend', '.venv', 'bin', 'python'), ['-m', 'app'], {
    cwd: path.join(root, 'backend'),
    env: { ...process.env, HIX_FAKE: '1', HIX_API_PORT: String(port), HIX_RUNTIME_DIR: work, HIX_DATA_DIR: path.join(root, 'backend', '.dev-data') },
  });
}

// One Vite server per project: a running one (`yarn mockup`) serves the app too (in the shell it talks to the daemon).
const page = 'http://127.0.0.1:5180/';
const served = () => fetch(page, { signal: AbortSignal.timeout(1000) }).then((answer) => answer.ok, () => false);
if (!(await served())) {
  const vite = run(process.execPath, [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), '--config', path.join('frontend', 'vite.config.mts')]);
  vite.on('exit', (code) => stop(code ?? 1));
  for (let tries = 0; !(await served()); tries++) {
    if (tries > 100) { console.error('[dev] the page server did not start'); stop(1); break; }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}
const electron = run(electronPath, ['.'], {
  env: { ...process.env, HIX_DEV_URL: page, HIX_API_URL: `http://127.0.0.1:${port}`, HIX_TOKEN_FILE: tokenFile },
});
electron.on('exit', (code) => stop(code ?? 0));
