// Runs the shop on one Windows laptop without commands (D-049, docs/SHOP_LAPTOP.md).
//   node scripts/shop.mjs icon [--autostart]  desktop icon; with --autostart also at every Windows sign-in
//   node scripts/shop.mjs open                what the icon does: starts everything if needed, then opens the app
//   node scripts/shop.mjs run                 the hidden part: database, app (restarted if it stops) and a backup every hour
//   node scripts/shop.mjs stop                stops the app and the backups; the database stays on
import { execFileSync, spawn } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, statSync } from 'node:fs';
import net from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { backup, isDue } from './shop-backup.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
process.chdir(root); // Windows starts us from any folder
if (existsSync('.env')) process.loadEnvFile('.env');
const port = Number(process.env.SHOP_PORT || 3000), site = `http://localhost:${port}`, pipe = `\\\\.\\pipe\\yaana-shop-${port}`;
const status = join(root, 'backups', 'status.json');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const isUp = async () => { try { return (await (await fetch(`${site}/api/health`, { signal: AbortSignal.timeout(3000) })).json()).app === 'up'; } catch { return false; } };
const powershell = (script, env = {}) => execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], { env: { ...process.env, ...env }, encoding: 'utf8', windowsHide: true });
const stamp = () => new Date().toLocaleString('en-IN');

async function run() {
  // Only one at a time: the pipe is the lock, and connecting to it means "stop".
  let app, stopping = false;
  const lock = net.createServer((c) => { c.end(); stopping = true; if (app) app.kill(); else process.exit(0); });
  await new Promise((ok) => lock.once('error', () => { console.log('Already running.'); process.exit(0); }).listen(pipe, ok));
  console.log(`${stamp()}  starting`);
  if (new URL(process.env.DATABASE_URL).port === '5433') execFileSync(process.execPath, ['scripts/db-local.mjs', 'start'], { stdio: 'inherit', windowsHide: true });

  let last = 0, busy = false;
  const tick = () => {
    if (busy || stopping || !isDue(status, last)) return;
    busy = true; last = Date.now();
    void backup({ folder: join(root, 'backups'), status, copyTo: process.env.BACKUP_COPY_DIR, url: process.env.BACKUP_DATABASE_URL || process.env.DATABASE_URL })
      .then((r) => { if (r.error) console.log(`${stamp()}  backup: ${r.error}`); }, (e) => console.log(`${stamp()}  backup: ${e.message}`)).finally(() => { busy = false; });
  };
  tick(); setInterval(tick, 60_000); // every minute, so a laptop that slept catches up at once

  while (!stopping) {
    // only this laptop can reach it; phones come in through a secure link, never the plain Wi-Fi address
    app = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', String(port)], { stdio: 'inherit', windowsHide: true, env: { ...process.env, SHOP_BACKUP_STATUS: status } });
    const code = await new Promise((r) => app.once('exit', r));
    if (!stopping) { console.log(`${stamp()}  the app stopped (${code}), starting it again`); await wait(3000); }
  }
  console.log(`${stamp()}  stopped`); process.exit(0);
}

function startHidden() {
  mkdirSync('backups', { recursive: true });
  const file = join('backups', 'shop.log'), log = openSync(file, existsSync(file) && statSync(file).size > 5_000_000 ? 'w' : 'a');
  spawn(process.execPath, ['scripts/shop.mjs', 'run'], { detached: true, windowsHide: true, stdio: ['ignore', log, log] }).unref();
  closeSync(log);
}

async function open(browser) {
  if (!(await isUp())) {
    startHidden();
    for (let i = 0; i < 60 && !(await isUp()); i++) await wait(1000);
    if (!(await isUp())) {
      if (browser) powershell("Add-Type -AssemblyName System.Windows.Forms; [void][System.Windows.Forms.MessageBox]::Show('Yaana Creations did not start. Restart the laptop and try again. If it still does not start, call your support person.', 'Yaana Creations')");
      process.exit(1);
    }
  }
  if (browser) spawn('explorer.exe', [site], { detached: true, stdio: 'ignore' }).unref();
}

function icon() {
  if (!existsSync(join(process.env.NEXT_DIST_DIR || '.next', 'BUILD_ID'))) { console.error('The app is not built yet. Run: npm run build'); process.exit(1); }
  const link = (folder, command) => powershell(`$ErrorActionPreference='Stop'; $d = if ($env:YC_DIR) { $env:YC_DIR } else { [Environment]::GetFolderPath('${folder}') }
    $s = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $d 'Yaana Creations${command === 'start' ? ' start' : ''}.lnk')); $s.TargetPath = $env:YC_NODE; $s.Arguments = 'scripts\\shop.mjs ${command}'
    $s.WorkingDirectory = $env:YC_ROOT; $s.IconLocation = Join-Path $env:YC_ROOT 'src\\app\\favicon.ico'; $s.WindowStyle = 7; $s.Description = 'Yaana Creations billing'; $s.Save(); $s.FullName`, { YC_NODE: process.execPath, YC_ROOT: root, YC_DIR: process.env.SHOP_ICON_DIR ?? '' }).trim();
  console.log(`Icon: ${link('Desktop', 'open')}`);
  if (process.argv.includes('--autostart')) console.log(`Starts with Windows: ${link('Startup', 'start')}`);
}

const command = process.argv[2];
if (command === 'run') await run();
else if (command === 'open') await open(true);
else if (command === 'start') await open(false);
else if (command === 'icon') icon();
else if (command === 'stop') await new Promise((done) => net.connect(pipe).once('error', () => { console.log('Not running.'); done(); }).once('close', done).resume());
else { console.log('Usage: npm run shop -- icon [--autostart] | open | start | stop'); process.exit(1); }
