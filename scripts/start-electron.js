#!/usr/bin/env node
/**
 * Стабильный запуск Electron: снимаем ELECTRON_DISABLE_GPU, не плодим второй процесс.
 */
const { spawn, execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');

function resolveElectronBinary() {
  if (process.platform === 'darwin') {
    const direct = path.join(
      root,
      'node_modules',
      'electron',
      'dist',
      'Electron.app',
      'Contents',
      'MacOS',
      'Electron',
    );
    if (fs.existsSync(direct)) return direct;
  }
  return process.platform === 'win32'
    ? path.join(root, 'node_modules', '.bin', 'electron.cmd')
    : path.join(root, 'node_modules', '.bin', 'electron');
}

function isAlreadyRunning() {
  if (process.platform === 'win32') return false;
  try {
    const out = execSync("pgrep -fl 'DevAgent-main/node_modules/electron' 2>/dev/null || true", {
      encoding: 'utf8',
    });
    const lines = out
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .filter((l) => !l.includes('start-electron.js'));
    return lines.length > 0;
  } catch {
    return false;
  }
}

if (isAlreadyRunning()) {
  console.log(
    'Dev Agent уже запущен — переключитесь в окно (Dock / Cmd+Tab).\n' +
      'Чтобы перезапустить: pkill -f "DevAgent-main/node_modules/electron" && npm start',
  );
  process.exit(0);
}

const env = { ...process.env };
delete env.ELECTRON_DISABLE_GPU;

const electronBin = resolveElectronBinary();
const child = spawn(electronBin, ['.'], {
  cwd: root,
  env,
  stdio: 'inherit',
});

child.on('exit', (code, signal) => {
  if (signal) {
    console.error(`Electron завершился с сигналом ${signal}`);
    console.error(
      'Если это SIGSEGV: не ставьте ELECTRON_DISABLE_GPU=1, закройте старые копии Electron в Dock.',
    );
    process.exit(1);
  }
  process.exit(code ?? 0);
});

child.on('error', (err) => {
  console.error(err.message || err);
  process.exit(1);
});