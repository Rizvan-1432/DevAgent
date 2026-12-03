const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');

// На macOS эта переменная часто вызывает SIGSEGV (~20 с) и «самозакрытие» окна.
delete process.env.ELECTRON_DISABLE_GPU;
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.whenReady().then(() => app.exit(0));
}

const { getPrompt } = require('./prompts');
const {
  syncToGitHub,
  getDiffPreview,
  rollbackLastCommit,
  findReportFile,
  listChangedFiles,
  isGitRepo,
  getOriginUrl,
} = require('./git-sync');
const {
  loadHistory,
  saveHistoryEntry,
  checkEnv,
  runProjectTests,
  saveLogToDesktop,
  syncSkills,
  ensureKitInstalled,
  deployVercel,
} = require('./project-tools');
const {
  initEnv,
  reloadEnv,
  readEnvVar,
  getEnvSettings,
  saveEnvSettings,
  isValidCursorApiKey,
  isGrokApiKey,
  isValidAgentApiKey,
  getAgentProvider,
  readXaiApiKey,
  normalizeCursorApiKey,
  ensureSdkBinaries,
} = require('./env-config');
const { validateGrokApiKey, runGrokAgentCore } = require('./grok-agent');
const { loadPrefs, savePrefs } = require('./prefs');
const { checkForUpdates } = require('./update-check');
const { downloadUpdateAsset, openDownloadedUpdate, installMacAppFromZip } = require('./update-download');
const { redactSecrets, mapErrorToRu } = require('./errors-ru');
const { writeHtmlReport } = require('./report-html');
const { loadSnapshot, saveSnapshot, summarizeForCompare, buildCompareText } = require('./compare');
const { TASK_TEMPLATES } = require('./templates');
const os = require('os');
const pkg = require('../package.json');

let mainWindow = null;
let sdkConfigured = false;
let activeAgent = null;
let cancelRequested = false;
let lastLogText = '';
let ENV_PATH = '';
let KIT_DIR = '';

function getAgentStoreDir() {
  const dir = path.join(app.getPath('userData'), 'agent-store');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

async function configureSdk() {
  if (sdkConfigured) return;
  const { Cursor, JsonlLocalAgentStore } = await import('@cursor/sdk');
  Cursor.configure({
    local: { store: new JsonlLocalAgentStore(getAgentStoreDir()) },
  });
  sdkConfigured = true;
}

async function validateCursorApiKey(apiKey) {
  const key = normalizeCursorApiKey(apiKey);
  if (!key) {
    return { ok: false, error: 'Вставьте Cursor API Key' };
  }
  if (!isValidAgentApiKey(key)) {
    return {
      ok: false,
      error: 'Формат неверный. Нужен ключ Cursor dashboard: crsr_ или grok_.',
    };
  }

  // Network probe
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    let probe;
    try {
      probe = await fetch('https://api2.cursor.sh', { method: 'GET', signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
    if (!probe.ok && probe.status >= 500) {
      return { ok: false, error: 'Серверы Cursor временно недоступны. Попробуйте позже.' };
    }
  } catch {
    return {
      ok: false,
      error: 'Нет интернета или Cursor недоступен. Проверьте сеть / VPN.',
    };
  }

  ensureSdkBinaries(app.getPath('userData'));
  await configureSdk();
  const { Agent } = await import('@cursor/sdk');
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'dev-agent-keycheck-'));

  try {
    const agent = await Agent.create({
      apiKey: key,
      model: { id: 'composer-2.5' },
      local: { cwd },
    });
    await disposeAgent(agent);
    return { ok: true, message: 'Ключ рабочий — можно запускать агента' };
  } catch (err) {
    const msg = err?.message || String(err);
    if (/invalid.*api.*key/i.test(msg)) {
      return {
        ok: false,
        error: 'Ключ отклонён Cursor (Invalid API Key). Создайте новый: cursor.com → Settings → API Keys.',
      };
    }
    if (/network request failed|fetch failed|ENOTFOUND|ETIMEDOUT/i.test(msg)) {
      return {
        ok: false,
        error: 'Сеть не дала проверить ключ. Проверьте интернет / VPN и попробуйте снова.',
      };
    }
    return { ok: false, error: msg };
  } finally {
    try {
      fs.rmSync(cwd, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
}

function isLiveWindow(win) {
  return win && !win.isDestroyed();
}

function focusMainWindow() {
  if (!isLiveWindow(mainWindow)) {
    createWindow();
    return;
  }
  try {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  } catch (err) {
    console.error('focusMainWindow', err?.message || err);
    mainWindow = null;
    createWindow();
  }
}

function createWindow() {
  if (isLiveWindow(mainWindow)) {
    focusMainWindow();
    return;
  }
  mainWindow = new BrowserWindow({
    width: 880,
    height: 820,
    minWidth: 600,
    minHeight: 640,
    show: false,
    title: 'Dev Agent',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    if (isLiveWindow(mainWindow)) mainWindow.show();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    console.error('render-process-gone', details?.reason, details?.exitCode);
    mainWindow = null;
  });

  mainWindow.loadFile(path.join(__dirname, '..', 'ui', 'index.html'));
}

if (gotSingleInstanceLock) {
  app.on('second-instance', () => {
    focusMainWindow();
  });
}

function getKitDir(app) {
  // Packaged: userData/dev-agent-kit (seeded from bundled kit/)
  // Dev: local kit/ folder inside the app project
  if (app.isPackaged) {
    return path.join(app.getPath('userData'), 'dev-agent-kit');
  }
  const localKit = path.join(__dirname, '..', 'kit');
  if (fs.existsSync(path.join(localKit, 'skills', 'dev-agent'))) return localKit;
  return path.join(__dirname, '..', '..');
}

function send(channel, payload) {
  if (!isLiveWindow(mainWindow)) return;
  try {
    mainWindow.webContents.send(channel, payload);
  } catch {
    /* ignore destroyed webContents */
  }
}

function sendLog(text) {
  const safe = redactSecrets(text);
  lastLogText += safe;
  send('agent-log', safe);
}

function sendProgress(label) {
  send('agent-progress', label);
}

async function logGitHubPushSkipped(projectPath, changed) {
  sendLog('\n\n📤 GitHub после работы: отправка не выполнена.\n');
  if (!changed.length) {
    sendLog(
      'ℹ️ В git нет изменений — push не нужен. Если ждали коммит: агент мог не сохранить файлы на диск или всё уже закоммичено.\n',
    );
  }
  const repo = await isGitRepo(projectPath);
  if (!repo) {
    sendLog('⚠️ Папка проекта не git-репозиторий (нужны git init и remote origin).\n');
    return { pushStatus: 'skipped_not_repo', pushMessage: 'Не git-репозиторий' };
  }
  const origin = await getOriginUrl(projectPath);
  if (!origin) {
    sendLog('⚠️ Нет remote origin. В терминале: git remote add origin https://github.com/USER/REPO.git\n');
    return { pushStatus: 'skipped_no_origin', pushMessage: 'Нет origin на GitHub' };
  }
  if (!changed.length) {
    return { pushStatus: 'skipped_no_changes', pushMessage: 'Нет изменений для push' };
  }
  return { pushStatus: 'skipped_unknown', pushMessage: 'Push не выполнен' };
}

async function disposeAgent(agent) {
  try {
    if (typeof agent?.close === 'function') agent.close();
    if (agent && typeof agent[Symbol.asyncDispose] === 'function') {
      await agent[Symbol.asyncDispose]();
    }
  } catch (_) {
    /* ignore */
  }
  if (activeAgent === agent) activeAgent = null;
}

function progressFromEvent(event) {
  if (event.type === 'tool_call_started' || event.type === 'tool_call') {
    const name = event.toolCall?.name || event.name || event.tool || 'инструмент';
    return `⚙️ ${name}...`;
  }
  if (event.type === 'thinking') return '💭 Думаю...';
  return null;
}

async function runAgentCore({ projectPath, mode, customPrompt, maxFiles }) {
  cancelRequested = false;
  lastLogText = '';

  reloadEnv(ENV_PATH);
  const apiKey = normalizeCursorApiKey(readEnvVar(ENV_PATH, 'CURSOR_API_KEY'));
  if (!apiKey || apiKey === 'your_api_key_here') {
    return {
      ok: false,
      error: 'Добавьте API Key в .env (CURSOR_API_KEY) или в блоке «API-ключи»',
    };
  }
  if (!isValidAgentApiKey(apiKey)) {
    return {
      ok: false,
      error: `Неверный API Key (${apiKey.length} символов). Нужен crsr_ или grok_ с Cursor dashboard.`,
    };
  }

  const keyLabel = isGrokApiKey(apiKey) ? 'Cursor (grok_)' : 'Cursor';
  sendLog(`🔑 ${keyLabel}: ${apiKey.length} символов\n`);

  const xaiKey = readXaiApiKey(ENV_PATH);
  const prompt = getPrompt(mode, { customPrompt, maxFiles, pushToGitHub: true });

  if (!getAgentProvider(apiKey) && xaiKey) {
    sendLog('🚀 Запуск Dev Agent (xAI, XAI_API_KEY)...\n\n');
    sendProgress('xAI');
    const keyCheck = await validateGrokApiKey(xaiKey);
    if (!keyCheck.ok) {
      return { ok: false, error: keyCheck.error, log: lastLogText };
    }
    const grok = await runGrokAgentCore({
      apiKey: xaiKey,
      prompt,
      sendLog,
      isCancelled: () => cancelRequested,
    });
    if (!grok.ok) return { ok: false, error: grok.error || 'Ошибка xAI', log: lastLogText };
    if (cancelRequested) return { ok: false, error: 'Остановлено', log: lastLogText };
    return { ok: true, log: lastLogText };
  }

  ensureSdkBinaries(app.getPath('userData'));

  await configureSdk();
  const { Agent } = await import('@cursor/sdk');

  sendLog('🚀 Запуск Dev Agent (Cursor SDK)...\n\n');
  sendProgress('Старт');

  const agent = await Agent.create({
    apiKey,
    model: { id: 'composer-2.5' },
    local: { cwd: projectPath },
  });
  activeAgent = agent;

  const run = await agent.send(prompt);

  for await (const event of run.stream()) {
    if (cancelRequested) {
      sendLog('\n\n⏹ Остановлено пользователем.\n');
      break;
    }

    const prog = progressFromEvent(event);
    if (prog) sendProgress(prog);

    if (event.type === 'assistant') {
      for (const block of event.message.content) {
        if (block.type === 'text' && block.text) {
          sendLog(block.text);
        }
      }
    }
  }

  const result = cancelRequested ? { status: 'cancelled' } : await run.wait();

  await disposeAgent(agent);

  if (result.status === 'error') {
    return { ok: false, error: 'Агент завершился с ошибкой', log: lastLogText };
  }

  if (cancelRequested) {
    return { ok: false, error: 'Остановлено', log: lastLogText };
  }

  return { ok: true, log: lastLogText };
}


async function finalizeReports({ projectPath, mode, logText }) {
  const userData = app.getPath('userData');
  const prev = loadSnapshot(userData, projectPath);
  const summary = summarizeForCompare(logText);
  const compareText = buildCompareText(prev, summary);
  saveSnapshot(userData, projectPath, { mode, logText, summary });
  let htmlFile = null;
  try {
    htmlFile = writeHtmlReport({ projectPath, mode, logText, compareText });
  } catch (err) {
    sendLog(`\n⚠️ HTML-отчёт не создан: ${mapErrorToRu(err)}\n`);
  }
  return { htmlFile, compareText };
}

ipcMain.handle('check-env', () => ({
  ...checkEnv(ENV_PATH),
  envPath: ENV_PATH,
}));

ipcMain.handle('open-env-file', async () => {
  const example = path.join(__dirname, '..', '.env.example');
  if (!fs.existsSync(ENV_PATH) && fs.existsSync(example)) {
    fs.mkdirSync(path.dirname(ENV_PATH), { recursive: true });
    fs.copyFileSync(example, ENV_PATH);
  }
  await shell.openPath(ENV_PATH);
  return { ok: true, envPath: ENV_PATH };
});

ipcMain.handle('get-env-settings', () => getEnvSettings(ENV_PATH));

ipcMain.handle('save-env-settings', (_e, payload = {}) => {
  try {
    const settings = saveEnvSettings(ENV_PATH, {
      cursorApiKey: payload.cursorApiKey,
      githubToken: payload.githubToken,
      vercelToken: payload.vercelToken,
    });
    return { ok: true, settings };
  } catch (err) {
    return { ok: false, error: err.message || String(err) };
  }
});

ipcMain.handle('validate-api-key', async (_e, payload = {}) => {
  const incoming = String(payload.apiKey || '').trim();
  const apiKey = incoming || readEnvVar(ENV_PATH, 'CURSOR_API_KEY');
  return validateCursorApiKey(apiKey);
});

ipcMain.handle('get-onboarding-state', () => {
  const prefs = loadPrefs(app.getPath('userData'));
  const settings = getEnvSettings(ENV_PATH);
  return {
    done: Boolean(prefs.onboardingDone),
    hasCursorApiKey: settings.hasCursorApiKey,
    version: pkg.version,
  };
});

ipcMain.handle('complete-onboarding', (_e, payload = {}) => {
  const prefs = savePrefs(app.getPath('userData'), {
    onboardingDone: true,
    onboardingProjectPath: payload.projectPath || '',
  });
  return { ok: true, prefs };
});

ipcMain.handle('reset-onboarding', () => {
  savePrefs(app.getPath('userData'), { onboardingDone: false });
  return { ok: true };
});

function appVersion() {
  return app.getVersion() || pkg.version;
}

ipcMain.handle('get-app-info', () => ({
  version: appVersion(),
  name: pkg.productName || 'Dev Agent',
  isPackaged: app.isPackaged,
}));

ipcMain.handle('check-updates', async () => {
  const prefs = loadPrefs(app.getPath('userData'));
  const result = await checkForUpdates({
    currentVersion: appVersion(),
    githubToken: readEnvVar(ENV_PATH, 'GITHUB_TOKEN'),
    skippedVersion: prefs.skippedUpdateVersion || '',
    arch: process.arch,
  });
  savePrefs(app.getPath('userData'), { lastUpdateCheckAt: new Date().toISOString() });
  return result;
});

ipcMain.handle('download-update', async (_e, payload = {}) => {
  const url = String(payload.url || '').trim();
  const fileName = String(payload.fileName || 'Dev-Agent-update.dmg').trim();
  if (!url.startsWith('https://')) {
    return { ok: false, error: 'Нет ссылки на файл обновления' };
  }
  try {
    const wc = isLiveWindow(mainWindow) ? mainWindow.webContents : null;
    const { destPath } = await downloadUpdateAsset(
      { url, fileName },
      (progress) => {
        send('update-download-progress', progress);
      },
      wc,
    );

    const ext = path.extname(destPath).toLowerCase();
    const wantInstall = payload.autoInstall !== false;
    if (wantInstall && process.platform === 'darwin' && ext === '.zip') {
      const parent = isLiveWindow(mainWindow) ? mainWindow : undefined;
      const { response } = await dialog.showMessageBox(parent, {
        type: 'question',
        buttons: ['Установить', 'Только скачать'],
        defaultId: 0,
        cancelId: 1,
        title: 'Установить обновление',
        message: 'Заменить Dev Agent в папке «Программы»?',
        detail: 'Приложение закроется и откроется снова с новой версией.',
      });
      if (response === 0) {
        const installed = await installMacAppFromZip(destPath);
        setTimeout(() => {
          app.relaunch();
          app.exit(0);
        }, 800);
        return { ok: true, installed: true, relaunch: true, destPath, ...installed };
      }
    }

    const opened = await openDownloadedUpdate(destPath);
    return { ok: true, destPath, ...opened };
  } catch (err) {
    return { ok: false, error: mapErrorToRu(err) || err.message || String(err) };
  }
});

ipcMain.handle('skip-update', (_e, payload = {}) => {
  const version = String(payload.version || '').trim();
  if (version) savePrefs(app.getPath('userData'), { skippedUpdateVersion: version });
  return { ok: true };
});

ipcMain.handle('open-external', async (_e, payload = {}) => {
  const url = String(payload.url || '').trim();
  if (!url.startsWith('https://') && !url.startsWith('http://')) {
    return { ok: false, error: 'Некорректный URL' };
  }
  await shell.openExternal(url);
  return { ok: true };
});

ipcMain.handle('get-history', () => loadHistory(app.getPath('userData')));

ipcMain.handle('get-task-templates', () => TASK_TEMPLATES);

ipcMain.handle('get-theme', () => {
  const prefs = loadPrefs(app.getPath('userData'));
  return { theme: prefs.theme || 'dark', largeFont: Boolean(prefs.largeFont) };
});

ipcMain.handle('set-theme', (_e, payload = {}) => {
  const prefs = savePrefs(app.getPath('userData'), {
    theme: payload.theme === 'light' ? 'light' : 'dark',
    largeFont: Boolean(payload.largeFont),
  });
  return { ok: true, prefs };
});

ipcMain.handle('open-html-report', async (_e, payload = {}) => {
  const file = payload.file;
  if (!file || !fs.existsSync(file)) return { ok: false, error: 'HTML-отчёт не найден' };
  await shell.openPath(file);
  return { ok: true, file };
});

ipcMain.handle('select-folders', async () => {
  const parent = isLiveWindow(mainWindow) ? mainWindow : undefined;
  const result = await dialog.showOpenDialog(parent, {
    properties: ['openDirectory', 'multiSelections'],
    title: 'Выберите папки проектов для очереди',
  });
  if (result.canceled || !result.filePaths?.length) return [];
  return result.filePaths;
});


ipcMain.handle('select-folder', async () => {
  const parent = isLiveWindow(mainWindow) ? mainWindow : undefined;
  const result = await dialog.showOpenDialog(parent, {
    properties: ['openDirectory'],
    title: 'Выберите папку проекта',
  });
  if (result.canceled || !result.filePaths[0]) return null;
  return result.filePaths[0];
});

ipcMain.handle('stop-agent', async () => {
  cancelRequested = true;
  if (activeAgent) await disposeAgent(activeAgent);
  return { ok: true };
});

ipcMain.handle('sync-skills', () => {
  try {
    ensureKitInstalled(app.getPath('userData'));
    KIT_DIR = getKitDir(app);
    const cursorDir = path.join(require('os').homedir(), '.cursor');
    return { ok: true, message: syncSkills(KIT_DIR, cursorDir) };
  } catch (err) {
    return { ok: false, error: err.message || String(err) };
  }
});

ipcMain.handle('save-log', (_e, { projectName }) => {
  const file = saveLogToDesktop(lastLogText || 'Пустой лог', projectName);
  return { ok: true, file };
});

ipcMain.handle('rollback-commit', async (_e, { projectPath }) => {
  try {
    const msg = await rollbackLastCommit(projectPath);
    return { ok: true, message: msg };
  } catch (err) {
    return { ok: false, error: err.message || String(err) };
  }
});

ipcMain.handle('open-report', async (_e, { projectPath, mode }) => {
  const report = findReportFile(projectPath, mode);
  if (!report) return { ok: false, error: 'Отчёт не найден' };
  await shell.openPath(report);
  return { ok: true, file: report };
});

ipcMain.handle('get-diff-preview', async (_e, { projectPath }) => {
  try {
    return { ok: true, ...(await getDiffPreview(projectPath)) };
  } catch (err) {
    return { ok: false, error: err.message || String(err) };
  }
});

ipcMain.handle('confirm-push', async (_e, opts) => {
  const {
    projectPath,
    mode,
    deployVercel: doDeploy,
    maxFiles,
    requireTests,
  } = opts;

  const lines = [];

  if (requireTests) {
    sendLog('\n\n🧪 Тесты перед push...\n');
    sendProgress('Тесты');
    const tests = await runProjectTests(projectPath);
    sendLog(`${tests.output}\n`);
    if (tests.ran && !tests.ok) {
      return { ok: false, error: 'Тесты не прошли — push отменён' };
    }
  }

  try {
    sendLog('\n\n📤 Отправка на GitHub...\n');
    sendProgress('GitHub');
    const { log, pushed } = await syncToGitHub(projectPath, {
      mode,
      githubToken: readEnvVar(ENV_PATH, 'GITHUB_TOKEN'),
      maxFiles: maxFiles || 0,
    });
    sendLog(`${log}\n`);
    lines.push(log);

    if (doDeploy && pushed) {
      sendLog('\n🚀 Деплой на Vercel...\n');
      sendProgress('Vercel');
      const deployLog = await deployVercel(projectPath, readEnvVar(ENV_PATH, 'VERCEL_TOKEN'));
      sendLog(`${deployLog}\n`);
      lines.push(deployLog);
    }

    return { ok: true, log: lines.join('\n') };
  } catch (err) {
    const msg = err.message || String(err);
    sendLog(`\n⚠️ ${msg}\n`);
    return { ok: false, error: msg };
  }
});

ipcMain.handle('run-agent-queue', async (_event, options = {}) => {
  const paths = Array.isArray(options.projectPaths) ? options.projectPaths.filter(Boolean) : [];
  if (!paths.length) return { ok: false, error: 'Очередь пуста — добавьте проекты' };

  const mode = options.mode || 'check';
  const results = [];
  cancelRequested = false;

  for (let i = 0; i < paths.length; i += 1) {
    const projectPath = paths[i];
    if (cancelRequested) {
      results.push({ projectPath, ok: false, error: 'Остановлено' });
      break;
    }
    sendLog(`\n\n——— Очередь ${i + 1}/${paths.length}: ${projectPath} ———\n`);
    sendProgress(`Очередь ${i + 1}/${paths.length}`);
    try {
      const core = await runAgentCore({
        projectPath,
        mode,
        customPrompt: options.customPrompt,
        maxFiles: options.maxFiles,
      });
      if (!core.ok) {
        results.push({ projectPath, ok: false, error: core.error });
        continue;
      }
      const finalized = await finalizeReports({
        projectPath,
        mode,
        logText: lastLogText,
      });
      if (finalized.htmlFile) {
        sendLog(`\n📄 HTML-отчёт: ${finalized.htmlFile}\n`);
      }
      results.push({
        projectPath,
        ok: true,
        htmlReport: finalized.htmlFile || null,
        compareText: finalized.compareText || null,
      });
    } catch (err) {
      results.push({ projectPath, ok: false, error: mapErrorToRu(err) });
    }
  }

  sendLog(`\n\n✅ Очередь завершена: ${results.filter((r) => r.ok).length}/${results.length}\n`);
  return { ok: results.every((r) => r.ok), results };
});

ipcMain.handle('run-agent', async (_event, options) => {
  const {
    projectPath,
    mode = 'check',
    customPrompt,
    pushToGitHub,
    previewDiff,
    deployVercel: doDeploy,
    maxFiles = 25,
    requireTests = true,
    openReport,
  } = options;

  if (!projectPath) {
    return { ok: false, error: 'Сначала выберите папку проекта' };
  }

  const effectiveMode = mode === 'custom' ? 'custom' : mode;
  const startedAt = Date.now();

  try {
    if (pushToGitHub) {
      sendLog('📤 После работы — preview изменений' + (previewDiff ? '' : ' и push') + '\n\n');
    }

    const core = await runAgentCore({
      projectPath,
      mode: effectiveMode,
      customPrompt,
      maxFiles,
    });

    if (!core.ok) {
      saveHistoryEntry(app.getPath('userData'), {
        projectPath,
        mode: effectiveMode,
        ok: false,
        durationMs: Date.now() - startedAt,
      });
      return core;
    }

    let reportPath = null;
    if (openReport !== false) {
      reportPath = findReportFile(projectPath, effectiveMode);
      if (reportPath) {
        sendLog(`\n📄 Отчёт: ${path.basename(reportPath)}\n`);
        await shell.openPath(reportPath);
      }
    }

    const changed = await listChangedFiles(projectPath);
    const diffPreview = await getDiffPreview(projectPath);

    let pushStatus = null;
    let pushMessage = null;

    if (pushToGitHub && changed.length === 0) {
      const skipped = await logGitHubPushSkipped(projectPath, changed);
      pushStatus = skipped.pushStatus;
      pushMessage = skipped.pushMessage;
    }

    if (pushToGitHub && changed.length > 0) {
      if (previewDiff !== false) {
        sendLog(
          `\n\n👀 GitHub: ждёт подтверждения — ${changed.length} файл(ов) изменено.\n` +
            '👉 В окне «Изменения перед отправкой» нажмите «Отправить на GitHub» (или жёлтый баннер сверху).\n',
        );
        saveHistoryEntry(app.getPath('userData'), {
          projectPath,
          mode: effectiveMode,
          ok: true,
          filesChanged: changed.length,
          durationMs: Date.now() - startedAt,
          pendingPush: true,
        });
        return {
          ok: true,
          needsPushConfirm: true,
          diffPreview,
          reportPath,
          mode: effectiveMode,
          deployVercel: doDeploy,
          maxFiles,
          requireTests,
          changedFileCount: changed.length,
          pushStatus: 'awaiting_confirm',
          pushMessage: `Ждёт подтверждения: ${changed.length} файл(ов)`,
        };
      }

      if (requireTests) {
        sendLog('\n\n🧪 Тесты перед push...\n');
        sendProgress('Тесты');
        const tests = await runProjectTests(projectPath);
        sendLog(`${tests.output}\n`);
        if (tests.ran && !tests.ok) {
          return { ok: false, error: 'Тесты не прошли — push отменён' };
        }
      }

      sendLog('\n\n📤 Отправка на GitHub...\n');
      const { log } = await syncToGitHub(projectPath, {
        mode: effectiveMode,
        githubToken: readEnvVar(ENV_PATH, 'GITHUB_TOKEN'),
        maxFiles,
      });
      sendLog(`${log}\n`);
      pushStatus = 'pushed';
      pushMessage = 'Отправлено на GitHub';

      if (doDeploy) {
        sendLog('\n🚀 Деплой на Vercel...\n');
        const deployLog = await deployVercel(projectPath, readEnvVar(ENV_PATH, 'VERCEL_TOKEN'));
        sendLog(`${deployLog}\n`);
      }
    }

    saveHistoryEntry(app.getPath('userData'), {
      projectPath,
      mode: effectiveMode,
      ok: true,
      filesChanged: changed.length,
      durationMs: Date.now() - startedAt,
    });

    const finalized = await finalizeReports({
      projectPath,
      mode: effectiveMode,
      logText: lastLogText,
    });
    if (finalized.compareText) {
      sendLog(`\n\n📊 Сравнение с прошлой проверкой:\n${finalized.compareText}\n`);
    }
    if (finalized.htmlFile) {
      sendLog(`\n📄 HTML-отчёт: ${finalized.htmlFile}\n(можно открыть и сохранить как PDF через Печать)\n`);
      try { await shell.openPath(finalized.htmlFile); } catch { /* ignore */ }
    }
    sendLog('\n\n✅ Готово.\n');
    return {
      ok: true,
      reportPath,
      htmlReport: finalized.htmlFile || null,
      compareText: finalized.compareText || null,
      diffPreview,
      needsPushConfirm: false,
      changedFileCount: changed.length,
      pushStatus,
      pushMessage,
    };
  } catch (err) {
    const msg = mapErrorToRu(err);
    sendLog(`\n❌ Ошибка: ${msg}\n`);
    if (/invalid.*api.*key/i.test(msg)) {
      sendLog(
        '💡 Нужен новый CURSOR_API_KEY: cursor.com → Settings → API Keys.\n' +
          'GitHub и Vercel тут не помогут — это другой ключ.\n',
      );
    } else if (/network request failed|fetch failed|ENOTFOUND|ECONNREFUSED|ETIMEDOUT/i.test(msg)) {
      sendLog(
        '💡 Нет связи с серверами Cursor.\n' +
          'Проверьте интернет, VPN/прокси и что ключ настоящий (key_/crsr_, не короткий текст).\n' +
          'Ключ: cursor.com → Settings → API Keys → Create API Key.\n',
      );
    }
    return { ok: false, error: msg };
  }
});

if (gotSingleInstanceLock) {
  app.whenReady().then(() => {
    ENV_PATH = initEnv(app);
    process.on('unhandledRejection', (reason) => {
      const msg = reason?.message || String(reason);
      if (msg.includes('rg') && msg.includes('ENOENT')) return;
      console.error('unhandledRejection', msg);
    });
    createWindow();
    setImmediate(() => {
      try {
        ensureKitInstalled(app.getPath('userData'));
        KIT_DIR = getKitDir(app);
      } catch (err) {
        console.error('ensureKitInstalled', err?.message || err);
      }
    });
  });

  app.on('child-process-gone', (_event, details) => {
    if (details?.type === 'GPU') {
      console.error('GPU process gone', details?.reason, details?.exitCode);
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
}
