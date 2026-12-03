const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');
const { app, shell, session } = require('electron');

const execFileAsync = promisify(execFile);

let expectingDownloadUrl = '';

function downloadViaWebContents(url, destPath, onProgress, webContents) {
  return new Promise((resolve, reject) => {
    if (!webContents || webContents.isDestroyed()) {
      reject(new Error('Окно приложения недоступно для скачивания'));
      return;
    }
    const ses = session.defaultSession;
    let settled = false;
    expectingDownloadUrl = url;

    const fail = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      ses.removeListener('will-download', onWillDownload);
      expectingDownloadUrl = '';
      reject(err);
    };

    const succeed = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      ses.removeListener('will-download', onWillDownload);
      expectingDownloadUrl = '';
      resolve(destPath);
    };

    const timer = setTimeout(() => {
      fail(new Error('Таймаут скачивания (15 мин). Проверьте интернет.'));
    }, 15 * 60 * 1000);

    const onWillDownload = (_event, item) => {
      if (!expectingDownloadUrl) return;
      expectingDownloadUrl = '';
      item.setSavePath(destPath);
      item.on('updated', () => {
        const total = item.getTotalBytes();
        const received = item.getReceivedBytes();
        if (onProgress && total > 0) {
          const percent = Math.min(100, Math.round((received / total) * 100));
          onProgress({ received, total, percent });
        }
      });
      item.once('done', (_e, state) => {
        if (state === 'completed') succeed();
        else if (state === 'cancelled') fail(new Error('Скачивание отменено'));
        else fail(new Error(`Ошибка скачивания: ${state}`));
      });
    };

    ses.on('will-download', onWillDownload);
    webContents.downloadURL(url);
  });
}

async function downloadToFile(url, destPath, onProgress) {
  const res = await fetch(url, {
    redirect: 'follow',
    headers: { 'User-Agent': 'DevAgent-UpdateDownload' },
  });
  if (!res.ok) {
    throw new Error(`Не удалось скачать файл (HTTP ${res.status})`);
  }
  const total = Number.parseInt(res.headers.get('content-length') || '0', 10) || 0;
  await fs.promises.mkdir(path.dirname(destPath), { recursive: true });

  if (!res.body || typeof res.body.getReader !== 'function') {
    const buf = Buffer.from(await res.arrayBuffer());
    await fs.promises.writeFile(destPath, buf);
    if (onProgress) onProgress({ received: buf.length, total: total || buf.length, percent: 100 });
    return destPath;
  }

  const reader = res.body.getReader();
  const fileHandle = await fs.promises.open(destPath, 'w');
  let received = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = Buffer.from(value);
      received += chunk.length;
      await fileHandle.write(chunk);
      if (onProgress) {
        const percent = total > 0 ? Math.min(100, Math.round((received / total) * 100)) : 0;
        onProgress({ received, total, percent });
      }
    }
  } finally {
    await fileHandle.close();
  }
  if (onProgress) {
    onProgress({ received, total: total || received, percent: 100 });
  }
  return destPath;
}

function defaultDownloadDir() {
  return path.join(app.getPath('downloads'), 'Dev Agent Updates');
}

/**
 * @param {{ url: string, fileName: string }} asset
 * @param {(p: { received: number, total: number, percent: number }) => void} onProgress
 */
async function downloadUpdateAsset(asset, onProgress, webContents) {
  const url = String(asset?.url || '').trim();
  const fileName = String(asset?.fileName || 'Dev-Agent-update.dmg').replace(/[^\w.\-()+ ]+/g, '_');
  if (!url.startsWith('https://')) {
    throw new Error('Некорректная ссылка на обновление');
  }
  const destPath = path.join(defaultDownloadDir(), fileName);
  await fs.promises.mkdir(path.dirname(destPath), { recursive: true });

  if (webContents && !webContents.isDestroyed()) {
    try {
      await downloadViaWebContents(url, destPath, onProgress, webContents);
      return { destPath, fileName };
    } catch (err) {
      const msg = err?.message || String(err);
      if (/недоступно|cancelled|отменено/i.test(msg)) throw err;
      // fallback to fetch (иногда will-download не срабатывает в headless)
    }
  }
  await downloadToFile(url, destPath, onProgress);
  return { destPath, fileName };
}

/**
 * @param {string} destPath
 */
async function findAppBundleInDir(dir) {
  const entries = await fs.promises.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory() && entry.name.endsWith('.app')) return full;
    if (entry.isDirectory()) {
      const nested = await findAppBundleInDir(full);
      if (nested) return nested;
    }
  }
  return null;
}

/**
 * Распаковать electron-builder zip и заменить .app в /Applications.
 * @param {string} zipPath
 * @param {string} [targetDir]
 */
async function installMacAppFromZip(zipPath, targetDir = '/Applications') {
  const tempRoot = path.join(app.getPath('temp'), `dev-agent-update-${Date.now()}`);
  await fs.promises.mkdir(tempRoot, { recursive: true });
  try {
    await execFileAsync('ditto', ['-x', '-k', zipPath, tempRoot]);
    const appPath = await findAppBundleInDir(tempRoot);
    if (!appPath) {
      throw new Error('В архиве обновления не найден Dev Agent.app');
    }
    const appName = path.basename(appPath);
    const dest = path.join(targetDir, appName);
    if (fs.existsSync(dest)) {
      await fs.promises.rm(dest, { recursive: true, force: true });
    }
    await fs.promises.mkdir(targetDir, { recursive: true });
    await execFileAsync('ditto', [appPath, dest]);
    return {
      destPath: dest,
      hint: 'Установлено в «Программы». Приложение перезапускается…',
    };
  } finally {
    await fs.promises.rm(tempRoot, { recursive: true, force: true }).catch(() => {});
  }
}

async function openDownloadedUpdate(destPath) {
  const ext = path.extname(destPath).toLowerCase();
  const err = await shell.openPath(destPath);
  if (err) {
    await shell.showItemInFolder(destPath);
    return {
      ok: true,
      opened: false,
      destPath,
      hint: `Файл сохранён: ${destPath}. Откройте его вручную.`,
    };
  }
  const hint =
    ext === '.dmg'
      ? 'Открылся образ диска. Перетащите Dev Agent в «Программы», замените старую версию и перезапустите приложение.'
      : ext === '.zip'
        ? 'Архив открыт. Распакуйте Dev Agent.app в «Программы» и перезапустите приложение.'
        : `Файл: ${destPath}. Установите вручную и перезапустите Dev Agent.`;
  return { ok: true, opened: true, destPath, hint };
}

module.exports = {
  downloadUpdateAsset,
  openDownloadedUpdate,
  installMacAppFromZip,
  defaultDownloadDir,
};