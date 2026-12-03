const fs = require('fs');
const path = require('path');
const { app, shell } = require('electron');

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
async function downloadUpdateAsset(asset, onProgress) {
  const url = String(asset?.url || '').trim();
  const fileName = String(asset?.fileName || 'Dev-Agent-update.dmg').replace(/[^\w.\-()+ ]+/g, '_');
  if (!url.startsWith('https://')) {
    throw new Error('Некорректная ссылка на обновление');
  }
  const destPath = path.join(defaultDownloadDir(), fileName);
  await downloadToFile(url, destPath, onProgress);
  return { destPath, fileName };
}

/**
 * @param {string} destPath
 */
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
  defaultDownloadDir,
};