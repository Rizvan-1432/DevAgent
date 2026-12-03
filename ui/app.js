const pathEl = document.getElementById('projectPath');
const logEl = document.getElementById('log');
const btnPick = document.getElementById('btnPick');
const btnStart = document.getElementById('btnStart');
const btnStartLabel = document.getElementById('btnStartLabel');
const btnStartSpinner = document.getElementById('btnStartSpinner');
const btnStop = document.getElementById('btnStop');
const btnSaveLog = document.getElementById('btnSaveLog');
const btnRollback = document.getElementById('btnRollback');
const btnSyncSkills = document.getElementById('btnSyncSkills');
const historySelect = document.getElementById('historySelect');
const customSection = document.getElementById('customSection');
const envBanner = document.getElementById('envBanner');
const envBannerText = document.getElementById('envBannerText');
const btnOpenEnv = document.getElementById('btnOpenEnv');
const btnOpenSettings = document.getElementById('btnOpenSettings');
const btnToggleSettings = document.getElementById('btnToggleSettings');
const btnSaveSettings = document.getElementById('btnSaveSettings');
const settingsBody = document.getElementById('settingsBody');
const settingsSaved = document.getElementById('settingsSaved');
const cursorApiKeyEl = document.getElementById('cursorApiKey');
const githubTokenEl = document.getElementById('githubToken');
const vercelTokenEl = document.getElementById('vercelToken');
const btnValidateKey = document.getElementById('btnValidateKey');
const keyCheckResult = document.getElementById('keyCheckResult');
const updateBanner = document.getElementById('updateBanner');
const updateBannerText = document.getElementById('updateBannerText');
const btnOpenUpdate = document.getElementById('btnOpenUpdate');
const btnSkipUpdate = document.getElementById('btnSkipUpdate');
const btnCheckUpdates = document.getElementById('btnCheckUpdates');
const btnCheckUpdatesTop = document.getElementById('btnCheckUpdatesTop');
const btnShowOnboarding = document.getElementById('btnShowOnboarding');
const appVersionEl = document.getElementById('appVersion');
const btnTheme = document.getElementById('btnTheme');
const btnFont = document.getElementById('btnFont');
const templateList = document.getElementById('templateList');
const queueList = document.getElementById('queueList');
const btnAddQueue = document.getElementById('btnAddQueue');
const btnClearQueue = document.getElementById('btnClearQueue');
const btnRunQueue = document.getElementById('btnRunQueue');
const btnOpenHtml = document.getElementById('btnOpenHtml');
const onboardingOverlay = document.getElementById('onboardingOverlay');
const obApiKey = document.getElementById('obApiKey');
const obKeyMsg = document.getElementById('obKeyMsg');
const obProjectPath = document.getElementById('obProjectPath');
const obProjectMsg = document.getElementById('obProjectMsg');
const obCheckProject = document.getElementById('obCheckProject');
const progressBar = document.getElementById('progressBar');
const progressLabel = document.getElementById('progressLabel');
const progressFill = document.getElementById('progressFill');
const progressTimer = document.getElementById('progressTimer');
const progressHint = document.getElementById('progressHint');
const appStatus = document.getElementById('appStatus');
const appStatusText = document.getElementById('appStatusText');
const logLiveBadge = document.getElementById('logLiveBadge');
const diffModal = document.getElementById('diffModal');
const diffContent = document.getElementById('diffContent');
const diffFiles = document.getElementById('diffFiles');
const pushBanner = document.getElementById('pushBanner');
const pushBannerText = document.getElementById('pushBannerText');
const btnOpenPushModal = document.getElementById('btnOpenPushModal');
const btnDismissPushBanner = document.getElementById('btnDismissPushBanner');
const fixAllModal = document.getElementById('fixAllModal');
const fixAllSummary = document.getElementById('fixAllSummary');
const updateModal = document.getElementById('updateModal');
const updateModalTitle = document.getElementById('updateModalTitle');
const updateModalText = document.getElementById('updateModalText');
const updateDownloadProgress = document.getElementById('updateDownloadProgress');
const updateProgressFill = document.getElementById('updateProgressFill');
const updateProgressLabel = document.getElementById('updateProgressLabel');
const btnUpdateClose = document.getElementById('btnUpdateClose');
const btnUpdateDownload = document.getElementById('btnUpdateDownload');
const btnUpdateOpenReleases = document.getElementById('btnUpdateOpenReleases');

let projectPath = '';
let pendingPush = null;
let pendingPushPreview = null;

function hidePushBanner() {
  if (pushBanner) pushBanner.classList.add('hidden');
}

function showPushBanner(text) {
  if (!pushBanner || !pushBannerText) return;
  pushBannerText.textContent = text;
  pushBanner.classList.remove('hidden');
}

function openPushConfirmModal(result) {
  if (!result?.needsPushConfirm) return;
  pendingPush = {
    projectPath,
    mode: result.mode,
    deployVercel: result.deployVercel,
    maxFiles: result.maxFiles,
    requireTests: result.requireTests,
    changedFileCount: result.changedFileCount,
  };
  pendingPushPreview = result.diffPreview || null;
  const files = pendingPushPreview?.files || [];
  diffContent.textContent =
    pendingPushPreview?.stat || pendingPushPreview?.diff || 'Изменения есть — нажмите «Отправить на GitHub».';
  diffFiles.textContent = files.length ? `Файлов: ${files.length}` : `Файлов: ${result.changedFileCount || '?'}`;
  showPushBanner(
    result.pushMessage ||
      `GitHub: подтвердите отправку (${result.changedFileCount || files.length} файл(ов)).`,
  );
  diffModal.showModal();
  setRunning(false);
  setAppStatus('running', 'Ждёт подтверждения push');
  showProgress('Подтвердите push на GitHub', { indeterminate: false });
  progressFill.style.width = '100%';
}
let running = false;
let runStartedAt = 0;
let timerInterval = null;
let heartbeatInterval = null;
let lastProgressLabel = 'Работаю';

function projectName() {
  if (!projectPath) return 'project';
  return projectPath.split(/[/\\]/).pop() || 'project';
}

function getMode() {
  const r = document.querySelector('input[name="mode"]:checked');
  return r ? r.value : 'check';
}

function formatElapsed(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function setAppStatus(kind, text) {
  appStatus.className = `app-status ${kind}`;
  appStatusText.textContent = text;
}

function stopTimers() {
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
  if (heartbeatInterval) {
    clearInterval(heartbeatInterval);
    heartbeatInterval = null;
  }
}

function startTimers() {
  stopTimers();
  runStartedAt = Date.now();
  progressTimer.textContent = '0:00';
  timerInterval = setInterval(() => {
    progressTimer.textContent = formatElapsed(Date.now() - runStartedAt);
  }, 250);

  let ticks = 0;
  heartbeatInterval = setInterval(() => {
    if (!running) return;
    ticks += 1;
    // Soft heartbeat in log so user sees life even without agent events
    if (ticks % 4 === 0) {
      const line = `\n⏳ Ещё работаю… ${formatElapsed(Date.now() - runStartedAt)} · ${lastProgressLabel}\n`;
      // Avoid flooding: only append heartbeat if log is short or ends without recent heartbeat
      if (!logEl.textContent.includes('Ещё работаю…') || logEl.textContent.trim().endsWith(lastProgressLabel) === false) {
        // replace previous heartbeat line if present at end
        logEl.textContent = logEl.textContent.replace(/\n⏳ Ещё работаю…[^\n]*\n?$/, '') + line;
        logEl.scrollTop = logEl.scrollHeight;
      } else {
        logEl.textContent = logEl.textContent.replace(/\n⏳ Ещё работаю…[^\n]*\n?$/, line);
        logEl.scrollTop = logEl.scrollHeight;
      }
    }
  }, 3000);
}

function showProgress(label, { indeterminate = true } = {}) {
  lastProgressLabel = label || 'Работаю';
  progressBar.classList.remove('hidden');
  progressLabel.textContent = lastProgressLabel;
  progressHint.textContent = 'Агент работает — подождите, это может занять несколько минут';
  progressBar.querySelector('.progress-track').classList.toggle('indeterminate', indeterminate);
  if (!indeterminate) {
    progressFill.style.width = '100%';
    progressFill.style.transform = 'none';
  } else {
    progressFill.style.width = '';
  }
}

function hideProgressSoon() {
  setTimeout(() => {
    if (!running) progressBar.classList.add('hidden');
  }, 1200);
}

function setRunning(isRunning) {
  running = isRunning;
  btnStart.disabled = isRunning;
  btnPick.disabled = isRunning;
  btnStop.disabled = !isRunning;
  btnRollback.disabled = isRunning;
  btnSyncSkills.disabled = isRunning;
  btnSaveSettings.disabled = isRunning;

  btnStart.classList.toggle('is-running', isRunning);
  btnStartLabel.textContent = isRunning ? 'Работаю' : 'Начать';
  btnStartSpinner.classList.toggle('hidden', !isRunning);
  logLiveBadge.classList.toggle('hidden', !isRunning);
  logEl.classList.toggle('is-running', isRunning);

  if (isRunning) {
    setAppStatus('running', 'Работает…');
    showProgress('Запуск…');
    startTimers();
  } else {
    stopTimers();
  }
}

function offerFixAllModal(result, runMode) {
  if (!projectPath || runMode === 'fix-all' || !fixAllModal) return;
  let summary = 'Прогон завершён успешно.';
  const count = result?.changedFileCount;
  if (typeof count === 'number') {
    summary += count > 0 ? ` Изменено файлов: ${count}.` : ' Без незакоммиченных изменений.';
  }
  summary += ' Запустить повторный проход и исправить оставшиеся проблемы?';
  fixAllSummary.textContent = summary;
  fixAllModal.showModal();
}

async function runFixAllPass() {
  if (!projectPath) return;
  fixAllModal.close();
  const envNow = await window.devAgent.checkEnv();
  if (!envNow.ok) {
    logEl.textContent += '\n⚠️ Сначала сохраните Cursor API Key\n';
    return;
  }
  setRunning(true);
  logEl.textContent += '\n\n🔧 Повторный проход: починить всё…\n';
  showProgress('Починить всё…');
  const result = await window.devAgent.runAgent(projectPath, 'fix-all', {
    ...getOptions(),
    pushToGitHub: false,
    openReport: true,
  });
  logEl.textContent = logEl.textContent.replace(/\n⏳ Ещё работаю…[^\n]*\n?$/g, '');
  if (!result.ok && result.error) {
    logEl.textContent += `\n⚠️ ${result.error}`;
    setRunning(false);
    finishRun(false);
    loadHistory();
    return;
  }
  if (result.htmlReport) lastHtmlReport = result.htmlReport;
  if (result.compareText) {
    logEl.textContent += `

📊 Сравнение с прошлой проверкой:
${result.compareText}
`;
  }
  setRunning(false);
  finishRun(true);
  loadHistory();
}

function finishRun(ok) {
  const elapsed = formatElapsed(Date.now() - (runStartedAt || Date.now()));
  if (ok) {
    setAppStatus('done', `Готово · ${elapsed}`);
    showProgress(`Готово за ${elapsed}`, { indeterminate: false });
  } else {
    setAppStatus('error', `Ошибка · ${elapsed}`);
    showProgress(`Остановлено / ошибка · ${elapsed}`, { indeterminate: false });
  }
  hideProgressSoon();
  setTimeout(() => {
    if (!running) setAppStatus('idle', 'Готов');
  }, 5000);
}

function getOptions() {
  return {
    pushToGitHub: document.getElementById('pushGitHub').checked,
    previewDiff: document.getElementById('previewDiff').checked,
    deployVercel: document.getElementById('deployVercel').checked,
    requireTests: document.getElementById('requireTests').checked,
    maxFiles: Number(document.getElementById('maxFiles').value) || 25,
    customPrompt: document.getElementById('customPrompt').value.trim(),
    openReport: true,
  };
}

function setPill(el, ok, masked) {
  if (!el) return;
  if (ok) {
    el.textContent = masked ? `сохранён (${masked})` : 'сохранён';
    el.className = 'status-pill ok';
  } else {
    el.textContent = 'не задан';
    el.className = 'status-pill bad';
  }
}

async function loadApiSettings() {
  const s = await window.devAgent.getEnvSettings();
  setPill(document.getElementById('cursorStatus'), s.hasCursorApiKey, s.cursorApiKeyMasked);
  setPill(document.getElementById('githubStatus'), s.hasGithubToken, s.githubTokenMasked);
  setPill(document.getElementById('vercelStatus'), s.hasVercelToken, s.vercelTokenMasked);
  cursorApiKeyEl.placeholder = s.hasCursorApiKey
    ? `Сохранён: ${s.cursorApiKeyMasked} — вставьте новый, чтобы заменить`
    : 'Вставьте ключ Cursor…';
  githubTokenEl.placeholder = s.hasGithubToken
    ? `Сохранён: ${s.githubTokenMasked} — вставьте новый, чтобы заменить`
    : 'Опционально, для push…';
  vercelTokenEl.placeholder = s.hasVercelToken
    ? `Сохранён: ${s.vercelTokenMasked} — вставьте новый, чтобы заменить`
    : 'Опционально, для деплоя…';
  return s;
}

async function loadEnvStatus() {
  const status = await window.devAgent.checkEnv();
  await loadApiSettings();
  if (status.ok && status.warnings.length === 0) {
    envBanner.classList.add('hidden');
    return;
  }
  envBanner.classList.remove('hidden');
  const parts = [];
  if (!status.ok) parts.push(...status.issues.map((i) => `❌ ${i}`));
  parts.push(...status.warnings.map((w) => `⚠️ ${w}`));
  envBannerText.textContent = parts.join(' · ');
  envBanner.classList.toggle('env-error', !status.ok);
}

btnOpenEnv.addEventListener('click', async () => {
  await window.devAgent.openEnvFile();
  setTimeout(loadEnvStatus, 1500);
});

btnOpenSettings.addEventListener('click', () => {
  settingsBody.classList.remove('hidden');
  document.getElementById('apiSettings').scrollIntoView({ behavior: 'smooth', block: 'start' });
  cursorApiKeyEl.focus();
});

btnToggleSettings.addEventListener('click', () => {
  const hidden = settingsBody.classList.toggle('hidden');
  btnToggleSettings.textContent = hidden ? 'Развернуть' : 'Свернуть';
});

btnSaveSettings.addEventListener('click', async () => {
  btnSaveSettings.disabled = true;
  settingsSaved.textContent = 'Сохраняю…';
  const result = await window.devAgent.saveEnvSettings({
    cursorApiKey: cursorApiKeyEl.value.trim(),
    githubToken: githubTokenEl.value.trim(),
    vercelToken: vercelTokenEl.value.trim(),
  });
  btnSaveSettings.disabled = false;
  if (!result.ok) {
    settingsSaved.textContent = `Ошибка: ${result.error || 'не удалось сохранить'}`;
    return;
  }
  cursorApiKeyEl.value = '';
  githubTokenEl.value = '';
  vercelTokenEl.value = '';
  settingsSaved.textContent = '✅ Сохранено — можно запускать';
  await loadEnvStatus();
  setTimeout(() => {
    settingsSaved.textContent = '';
  }, 4000);
});

async function loadHistory() {
  const items = await window.devAgent.getHistory();
  const paths = [...new Set(items.map((i) => i.projectPath).filter(Boolean))];
  if (paths.length === 0) {
    historySelect.classList.add('hidden');
    return;
  }
  historySelect.classList.remove('hidden');
  historySelect.innerHTML = '<option value="">— Недавние проекты —</option>';
  for (const p of paths.slice(0, 10)) {
    const opt = document.createElement('option');
    opt.value = p;
    opt.textContent = p.split(/[/\\]/).pop() + ' — ' + p;
    historySelect.appendChild(opt);
  }
}

document.querySelectorAll('input[name="mode"]').forEach((el) => {
  el.addEventListener('change', () => {
    customSection.classList.toggle('hidden', getMode() !== 'custom');
  });
});

historySelect.addEventListener('change', () => {
  if (historySelect.value) {
    projectPath = historySelect.value;
    pathEl.value = projectPath;
  }
});

btnPick.addEventListener('click', async () => {
  const p = await window.devAgent.selectFolder();
  if (p) {
    projectPath = p;
    pathEl.value = p;
  }
});

window.devAgent.onLog((text) => {
  // Strip trailing heartbeat before real log arrives
  logEl.textContent = logEl.textContent.replace(/\n⏳ Ещё работаю…[^\n]*\n?$/, '');
  logEl.textContent += text;
  logEl.scrollTop = logEl.scrollHeight;
});

window.devAgent.onProgress((label) => {
  showProgress(label || 'Работаю…');
  setAppStatus('running', label || 'Работает…');
});

btnStop.addEventListener('click', async () => {
  await window.devAgent.stopAgent();
  setRunning(false);
  finishRun(false);
  logEl.textContent += '\n\n⏹ Остановлено.\n';
});

btnSaveLog.addEventListener('click', async () => {
  const r = await window.devAgent.saveLog(projectName());
  if (r.ok) logEl.textContent += `\n💾 Лог сохранён: ${r.file}\n`;
});

btnRollback.addEventListener('click', async () => {
  if (!projectPath) return;
  if (!confirm('Отменить последний коммит? (hard reset)')) return;
  const r = await window.devAgent.rollbackCommit(projectPath);
  logEl.textContent += r.ok ? `\n${r.message}\n` : `\n⚠️ ${r.error}\n`;
});

btnSyncSkills.addEventListener('click', async () => {
  btnSyncSkills.disabled = true;
  const r = await window.devAgent.syncSkills();
  logEl.textContent += r.ok ? `\n${r.message}\n` : `\n⚠️ ${r.error}\n`;
  btnSyncSkills.disabled = false;
});

document.getElementById('btnCancelPush').addEventListener('click', () => {
  const meta = pendingPush;
  diffModal.close();
  logEl.textContent +=
    '\n⏭ Push не отправлен (окно закрыто). Жёлтый баннер сверху → «Отправить на GitHub».\n';
  finishRun(true);
  offerFixAllModal(
    { changedFileCount: meta?.changedFileCount },
    meta?.mode || getMode(),
  );
});

document.getElementById('btnConfirmPush').addEventListener('click', async () => {
  if (!pendingPush) return;
  const meta = pendingPush;
  diffModal.close();
  setRunning(true);
  showProgress('Отправка на GitHub…');
  const r = await window.devAgent.confirmPush(pendingPush);
  setRunning(false);
  if (!r.ok && r.error) {
    logEl.textContent += `\n⚠️ ${r.error}\n`;
    finishRun(false);
  } else {
    logEl.textContent += '\n\n✅ Готово.\n';
    finishRun(true);
    offerFixAllModal(
      { changedFileCount: meta?.changedFileCount },
      meta?.mode || getMode(),
    );
  }
  pendingPush = null;
  pendingPushPreview = null;
  hidePushBanner();
  loadHistory();
});

if (btnOpenPushModal) {
  btnOpenPushModal.addEventListener('click', () => {
    if (!pendingPush && !pendingPushPreview) {
      logEl.textContent += '\n⚠️ Нет ожидающего push. Запустите прогон с галочкой GitHub снова.\n';
      hidePushBanner();
      return;
    }
    diffModal.showModal();
  });
}

if (btnDismissPushBanner) {
  btnDismissPushBanner.addEventListener('click', () => {
    hidePushBanner();
    pendingPush = null;
    pendingPushPreview = null;
    logEl.textContent += '\nℹ️ Напоминание о push скрыто. Для отправки запустите прогон с галочкой GitHub снова.\n';
  });
}

document.getElementById('btnFixAllLater').addEventListener('click', () => {
  fixAllModal.close();
});

document.getElementById('btnFixAll').addEventListener('click', () => {
  runFixAllPass();
});

btnStart.addEventListener('click', async () => {
  const envNow = await window.devAgent.checkEnv();
  if (!envNow.ok) {
    settingsBody.classList.remove('hidden');
    btnToggleSettings.textContent = 'Свернуть';
    logEl.textContent = '⚠️ Сначала вставьте Cursor API Key в блоке «API-ключи» и нажмите «Сохранить ключи»';
    setAppStatus('error', 'Нет API-ключа');
    cursorApiKeyEl.focus();
    return;
  }
  if (!projectPath) {
    logEl.textContent = '⚠️ Сначала выберите папку проекта (кнопка «Выбрать» выше)';
    setAppStatus('error', 'Нет проекта');
    pathEl.focus();
    return;
  }
  if (getMode() === 'custom' && !document.getElementById('customPrompt').value.trim()) {
    logEl.textContent = '⚠️ Введите свою задачу';
    setAppStatus('error', 'Нет задачи');
    return;
  }

  setRunning(true);
  logEl.textContent = '🚀 Запуск…\n⏳ Подключаюсь к Cursor';
  showProgress('Подключение к Cursor…');

  const result = await window.devAgent.runAgent(projectPath, getMode(), getOptions());

  // remove heartbeat leftovers
  logEl.textContent = logEl.textContent.replace(/\n⏳ Ещё работаю…[^\n]*\n?$/g, '');

  if (!result.ok && result.error) {
    logEl.textContent += `\n⚠️ ${result.error}`;
    setRunning(false);
    finishRun(false);
    loadHistory();
    return;
  }

  if (result.needsPushConfirm) {
    openPushConfirmModal(result);
    loadHistory();
    return;
  }

  if (result.pushStatus && result.pushStatus.startsWith('skipped_')) {
    logEl.textContent += `\n📤 ${result.pushMessage || 'Push на GitHub не выполнен'} — см. строки выше в логе.\n`;
    setAppStatus('idle', result.pushMessage || 'Push пропущен');
  }

  if (result.htmlReport) lastHtmlReport = result.htmlReport;
  if (result.compareText) {
    logEl.textContent += `

📊 Сравнение с прошлой проверкой:
${result.compareText}
`;
  }
  setRunning(false);
  finishRun(true);
  offerFixAllModal(result, getMode());
  loadHistory();
});

loadEnvStatus();
loadHistory();
setAppStatus('idle', 'Готов');


let pendingUpdate = null;
let updateDownloadInFlight = false;
let onboardStep = 1;
let onboardProject = '';

function setKeyMsg(el, ok, text) {
  if (!el) return;
  el.textContent = text || '';
  el.classList.toggle('ok', Boolean(ok));
  el.classList.toggle('bad', ok === false);
}

function setOnboardStep(step) {
  onboardStep = step;
  document.querySelectorAll('.ob-step').forEach((el) => {
    el.classList.toggle('active', Number(el.dataset.step) === step);
  });
  document.querySelectorAll('.ob-panel').forEach((el) => {
    el.classList.toggle('hidden', Number(el.dataset.panel) !== step);
  });
}

function showOnboarding() {
  onboardingOverlay.classList.remove('hidden');
  setOnboardStep(1);
  obKeyMsg.textContent = '';
  obProjectMsg.textContent = '';
}

function hideOnboarding() {
  onboardingOverlay.classList.add('hidden');
}

async function runKeyValidation(rawKey, msgEl, buttonEl) {
  if (buttonEl) buttonEl.disabled = true;
  setKeyMsg(msgEl, null, 'Проверяю ключ…');
  try {
    const result = await window.devAgent.validateApiKey(rawKey || '');
    if (result.ok) {
      setKeyMsg(msgEl, true, `✅ ${result.message || 'Ключ рабочий'}`);
    } else {
      setKeyMsg(msgEl, false, `❌ ${result.error || 'Ключ не прошёл проверку'}`);
    }
    return result;
  } catch (err) {
    setKeyMsg(msgEl, false, `❌ ${err.message || String(err)}`);
    return { ok: false, error: err.message || String(err) };
  } finally {
    if (buttonEl) buttonEl.disabled = false;
  }
}

btnValidateKey.addEventListener('click', async () => {
  const typed = cursorApiKeyEl.value.trim();
  // If typed, save first so validation uses the new key
  if (typed) {
    const save = await window.devAgent.saveEnvSettings({ cursorApiKey: typed });
    if (!save.ok) {
      setKeyMsg(keyCheckResult, false, save.error || 'Не удалось сохранить');
      return;
    }
    cursorApiKeyEl.value = '';
    await loadApiSettings();
  }
  await runKeyValidation('', keyCheckResult, btnValidateKey);
});

document.getElementById('obValidate').addEventListener('click', async () => {
  await runKeyValidation(obApiKey.value.trim(), obKeyMsg, document.getElementById('obValidate'));
});

document.getElementById('obSaveNext').addEventListener('click', async () => {
  const key = obApiKey.value.trim();
  if (!key) {
    setKeyMsg(obKeyMsg, false, 'Вставьте API-ключ');
    return;
  }
  const save = await window.devAgent.saveEnvSettings({ cursorApiKey: key });
  if (!save.ok) {
    setKeyMsg(obKeyMsg, false, save.error || 'Не удалось сохранить');
    return;
  }
  const check = await runKeyValidation('', obKeyMsg, document.getElementById('obSaveNext'));
  if (!check.ok) return;
  obApiKey.value = '';
  await loadEnvStatus();
  setOnboardStep(2);
});

document.getElementById('obPickProject').addEventListener('click', async () => {
  const p = await window.devAgent.selectFolder();
  if (!p) return;
  onboardProject = p;
  obProjectPath.value = p;
  projectPath = p;
  pathEl.value = p;
  obProjectMsg.textContent = 'Папка выбрана';
});

document.getElementById('obBack1').addEventListener('click', () => setOnboardStep(1));
document.getElementById('obBack2').addEventListener('click', () => setOnboardStep(2));

document.getElementById('obNext2').addEventListener('click', () => {
  if (!onboardProject && !projectPath) {
    obProjectMsg.textContent = 'Можно пропустить, но лучше выбрать папку';
  }
  const chosen = onboardProject || projectPath;
  obCheckProject.textContent = chosen
    ? `✅ Проект: ${chosen.split(/[/\\]/).pop()}`
    : '⚠️ Проект пока не выбран — выберите позже';
  setOnboardStep(3);
});

document.getElementById('obFinish').addEventListener('click', async () => {
  await window.devAgent.completeOnboarding({ projectPath: onboardProject || projectPath || '' });
  hideOnboarding();
  setAppStatus('idle', 'Готов');
  logEl.textContent = '✅ Настройка завершена. Выберите режим и нажмите «Начать».';
});

document.getElementById('obSkip').addEventListener('click', async () => {
  await window.devAgent.completeOnboarding({ projectPath: projectPath || '' });
  hideOnboarding();
});

btnShowOnboarding.addEventListener('click', () => {
  showOnboarding();
});

function updateAssetInfo(info) {
  return info?.macAsset || info?.dmg || null;
}

function showUpdateBanner(info) {
  pendingUpdate = info;
  updateBanner.classList.remove('hidden');
  const asset = updateAssetInfo(info);
  updateBannerText.textContent = `${info.message}${asset ? ` · ${asset.name}` : ''}`;
}

function resetUpdateModalUi() {
  updateDownloadProgress.classList.add('hidden');
  updateProgressFill.style.width = '0%';
  updateProgressLabel.textContent = 'Скачивание…';
  btnUpdateDownload.classList.remove('hidden');
  btnUpdateDownload.disabled = false;
  btnUpdateOpenReleases.classList.add('hidden');
}

function showUpdateModal(info) {
  if (!updateModal) return;
  pendingUpdate = info;
  resetUpdateModalUi();
  const asset = updateAssetInfo(info);
  if (info.updateAvailable) {
    updateModalTitle.textContent = `Доступна версия ${info.latestVersion}`;
    updateModalText.textContent = asset
      ? `Сейчас: ${info.currentVersion}. Скачаем ${asset.name} (~${Math.round((asset.size || 0) / 1048576)} МБ) и установим в «Программы» (можно подтвердить в диалоге). После этого приложение перезапустится.`
      : `Сейчас: ${info.currentVersion}. Файл установки не найден в релизе — откройте страницу релизов.`;
    btnUpdateDownload.classList.toggle('hidden', !asset?.url);
    btnUpdateOpenReleases.classList.remove('hidden');
  } else if (info.ok) {
    updateModalTitle.textContent = 'Обновлений нет';
    updateModalText.textContent = `${info.message || 'У вас актуальная версия'}. Новые сборки появляются только после публикации Release на GitHub (не из исходников на диске).`;
    btnUpdateDownload.classList.add('hidden');
    btnUpdateOpenReleases.classList.remove('hidden');
  } else {
    updateModalTitle.textContent = 'Не удалось проверить';
    updateModalText.textContent = info.error || 'Проверьте интернет или откройте релизы на GitHub.';
    btnUpdateDownload.classList.add('hidden');
    btnUpdateOpenReleases.classList.remove('hidden');
  }
  updateModal.showModal();
}

async function runUpdateDownload() {
  if (updateDownloadInFlight) return;
  const asset = updateAssetInfo(pendingUpdate);
  if (!asset?.url) {
    logEl.textContent += '\n⚠️ Нет файла обновления в релизе.\n';
    return;
  }
  if (typeof window.devAgent.downloadUpdate !== 'function') {
    logEl.textContent += '\n⚠️ Эта сборка не умеет скачивать обновления. Установите новый DMG с GitHub.\n';
    if (pendingUpdate?.releaseUrl) await window.devAgent.openExternal(pendingUpdate.releaseUrl);
    return;
  }
  updateDownloadInFlight = true;
  btnUpdateDownload.disabled = true;
  if (btnCheckUpdatesTop) btnCheckUpdatesTop.textContent = 'Скачиваю…';
  updateDownloadProgress.classList.remove('hidden');
  updateProgressLabel.textContent = `Скачивание ${asset.name}…`;

  if (window.devAgent.onUpdateDownloadProgress) {
    window.devAgent.onUpdateDownloadProgress((p) => {
      const pct = p.percent || (p.total ? Math.round((p.received / p.total) * 100) : 0);
      updateProgressFill.style.width = `${pct}%`;
      const mb = (p.received / 1048576).toFixed(1);
      const totalMb = p.total ? (p.total / 1048576).toFixed(1) : '?';
      updateProgressLabel.textContent = `Скачано ${mb} / ${totalMb} МБ (${pct}%)`;
    });
  }

  let result;
  try {
    result = await window.devAgent.downloadUpdate({
      url: asset.url,
      fileName: asset.name,
      autoInstall: true,
    });
  } catch (err) {
    result = { ok: false, error: err?.message || String(err) };
  }

  updateDownloadInFlight = false;
  btnUpdateDownload.disabled = false;
  if (btnCheckUpdatesTop) btnCheckUpdatesTop.textContent = 'Обновления';
  if (!result.ok) {
    updateProgressLabel.textContent = result.error || 'Ошибка скачивания';
    logEl.textContent += `\n⚠️ ${result.error || 'Ошибка скачивания'}\n`;
    return;
  }
  updateProgressFill.style.width = '100%';
  updateProgressLabel.textContent = result.hint || 'Готово';
  if (result.relaunch) {
    logEl.textContent += `\n✅ ${result.hint || 'Установка завершена. Перезапуск…'}\n`;
    setAppStatus('done', 'Перезапуск…');
    return;
  }
  logEl.textContent += `\n✅ Обновление скачано: ${result.destPath}\n${result.hint || ''}\n`;
}

btnSkipUpdate.addEventListener('click', async () => {
  if (pendingUpdate?.latestVersion) {
    await window.devAgent.skipUpdate(pendingUpdate.latestVersion);
  }
  updateBanner.classList.add('hidden');
  pendingUpdate = null;
});

async function runUpdateCheck(triggerBtn) {
  const buttons = [btnCheckUpdates, btnCheckUpdatesTop].filter(Boolean);
  for (const b of buttons) {
    b.disabled = true;
  }
  const prevTop = btnCheckUpdatesTop ? btnCheckUpdatesTop.textContent : '';
  const prevFoot = btnCheckUpdates ? btnCheckUpdates.textContent : '';
  if (btnCheckUpdatesTop) btnCheckUpdatesTop.textContent = '…';
  if (btnCheckUpdates) btnCheckUpdates.textContent = 'Проверяю…';
  try {
    const info = await window.devAgent.checkUpdates();
    pendingUpdate = info;
    if (info.updateAvailable) {
      showUpdateBanner(info);
      showUpdateModal(info);
      setAppStatus('done', `Обновление ${info.latestVersion}`);
      logEl.textContent += `\n🆕 ${info.message}\n`;
      if (updateAssetInfo(info)?.url) {
        logEl.textContent += '⬇️ Скачивание начато автоматически…\n';
        await runUpdateDownload();
      }
    } else if (info.ok) {
      updateBanner.classList.add('hidden');
      showUpdateModal(info);
      setAppStatus('idle', info.message || 'Актуальная версия');
      logEl.textContent += `\n${info.message || 'Обновлений нет'}\n`;
    } else {
      showUpdateModal(info);
      setAppStatus('error', 'Обновление недоступно');
      logEl.textContent += `\n⚠️ ${info.error || 'Не удалось проверить обновления'}\n`;
      if (info.releasesUrl) {
        logEl.textContent += `Релизы: ${info.releasesUrl}\n`;
      }
    }
  } finally {
    for (const b of buttons) b.disabled = false;
    if (btnCheckUpdatesTop) btnCheckUpdatesTop.textContent = prevTop || 'Обновления';
    if (btnCheckUpdates) btnCheckUpdates.textContent = prevFoot || 'Проверить обновления';
  }
}

btnCheckUpdates.addEventListener('click', () => runUpdateCheck(btnCheckUpdates));
if (btnCheckUpdatesTop) {
  btnCheckUpdatesTop.addEventListener('click', () => runUpdateCheck(btnCheckUpdatesTop));
}

if (btnUpdateClose) {
  btnUpdateClose.addEventListener('click', () => updateModal.close());
}
if (btnUpdateDownload) {
  btnUpdateDownload.addEventListener('click', () => runUpdateDownload());
}
if (btnUpdateOpenReleases) {
  btnUpdateOpenReleases.addEventListener('click', async () => {
    const url = pendingUpdate?.releasesUrl || pendingUpdate?.releaseUrl;
    if (url) await window.devAgent.openExternal(url);
  });
}
if (btnOpenUpdate) {
  btnOpenUpdate.addEventListener('click', async () => {
    const asset = updateAssetInfo(pendingUpdate);
    if (asset?.url) {
      showUpdateModal(pendingUpdate);
      await runUpdateDownload();
    } else {
      const url = pendingUpdate?.releaseUrl || pendingUpdate?.releasesUrl;
      if (url) await window.devAgent.openExternal(url);
    }
  });
}

async function bootExtras() {
  try {
    const info = await window.devAgent.getAppInfo();
    appVersionEl.textContent = `Dev Agent v${info.version}`;
  } catch {
    appVersionEl.textContent = 'Dev Agent';
  }

  try {
    const ob = await window.devAgent.getOnboardingState();
    if (!ob.done) showOnboarding();
  } catch {
    /* ignore */
  }

  // Проверку обновлений — только по кнопке (фоновый fetch иногда совпадал с падением GPU).
}

bootExtras();


let queuePaths = [];
let lastHtmlReport = null;
let themeState = { theme: 'dark', largeFont: false };

function setModeValue(mode) {
  const el = document.querySelector(`input[name="mode"][value="${mode}"]`);
  if (el) {
    el.checked = true;
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }
}

function renderQueue() {
  queueList.innerHTML = '';
  for (const p of queuePaths) {
    const li = document.createElement('li');
    const name = p.split(/[/\\]/).pop();
    li.innerHTML = `<span title="${p}">${name}</span>`;
    const rm = document.createElement('button');
    rm.type = 'button';
    rm.textContent = 'Убрать';
    rm.addEventListener('click', () => {
      queuePaths = queuePaths.filter((x) => x !== p);
      renderQueue();
    });
    li.appendChild(rm);
    queueList.appendChild(li);
  }
}

async function loadTemplates() {
  const list = await window.devAgent.getTaskTemplates();
  templateList.innerHTML = '';
  for (const t of list) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'template-chip';
    btn.textContent = t.label;
    btn.addEventListener('click', () => {
      setModeValue(t.mode || 'custom');
      if (t.prompt) {
        document.getElementById('customPrompt').value = t.prompt;
        customSection.classList.remove('hidden');
      }
      setAppStatus('idle', `Шаблон: ${t.label}`);
    });
    templateList.appendChild(btn);
  }
}

function applyTheme() {
  document.body.classList.toggle('theme-light', themeState.theme === 'light');
  document.body.classList.toggle('theme-dark', themeState.theme !== 'light');
  document.body.classList.toggle('large-font', themeState.largeFont);
  if (btnTheme) btnTheme.textContent = themeState.theme === 'light' ? 'Тёмная' : 'Светлая';
  if (btnFont) btnFont.textContent = themeState.largeFont ? 'A-' : 'A+';
}

async function loadTheme() {
  themeState = await window.devAgent.getTheme();
  applyTheme();
}

if (btnTheme) {
  btnTheme.addEventListener('click', async () => {
    themeState.theme = themeState.theme === 'light' ? 'dark' : 'light';
    applyTheme();
    await window.devAgent.setTheme(themeState);
  });
}

if (btnFont) {
  btnFont.addEventListener('click', async () => {
    themeState.largeFont = !themeState.largeFont;
    applyTheme();
    await window.devAgent.setTheme(themeState);
  });
}

if (btnAddQueue) {
  btnAddQueue.addEventListener('click', async () => {
    const folders = await window.devAgent.selectFolders();
    for (const f of folders || []) {
      if (!queuePaths.includes(f)) queuePaths.push(f);
    }
    if (projectPath && !queuePaths.includes(projectPath)) {
      // keep current project optional
    }
    renderQueue();
  });
}

if (btnClearQueue) {
  btnClearQueue.addEventListener('click', () => {
    queuePaths = [];
    renderQueue();
  });
}

if (btnRunQueue) {
  btnRunQueue.addEventListener('click', async () => {
    if (!queuePaths.length) {
      logEl.textContent = '⚠️ Очередь пуста. Нажмите «Добавить в очередь».';
      return;
    }
    const envNow = await window.devAgent.checkEnv();
    if (!envNow.ok) {
      logEl.textContent = '⚠️ Сначала сохраните Cursor API Key';
      return;
    }
    setRunning(true);
    logEl.textContent = `🚀 Очередь: ${queuePaths.length} проект(ов)\n`;
    showProgress(`Очередь 1/${queuePaths.length}`);
    const result = await window.devAgent.runAgentQueue(queuePaths, getMode(), getOptions());
    setRunning(false);
    if (result.results?.length) {
      const lastOk = [...result.results].reverse().find((r) => r.htmlReport);
      if (lastOk?.htmlReport) lastHtmlReport = lastOk.htmlReport;
      for (const r of result.results) {
        logEl.textContent += `\n${r.ok ? '✅' : '❌'} ${r.projectPath.split(/[/\\]/).pop()}${r.error ? ' — ' + r.error : ''}`;
        if (r.compareText) logEl.textContent += `\n${r.compareText}\n`;
      }
    }
    finishRun(Boolean(result.ok));
    if (result.ok && projectPath && getMode() !== 'fix-all') {
      const lastForProject = [...(result.results || [])].reverse().find((r) => r.ok && r.projectPath === projectPath);
      offerFixAllModal(lastForProject || {}, getMode());
    }
    loadHistory();
  });
}

if (btnOpenHtml) {
  btnOpenHtml.addEventListener('click', async () => {
    if (!lastHtmlReport) {
      logEl.textContent += '\n⚠️ Сначала выполните проверку — HTML-отчёт появится после неё.\n';
      return;
    }
    await window.devAgent.openHtmlReport(lastHtmlReport);
  });
}

// remember html report from single runs
loadTemplates();
loadTheme();
renderQueue();
