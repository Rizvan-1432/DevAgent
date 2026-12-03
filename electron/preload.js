const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('devAgent', {
  checkEnv: () => ipcRenderer.invoke('check-env'),
  getHistory: () => ipcRenderer.invoke('get-history'),
  selectFolder: () => ipcRenderer.invoke('select-folder'),
  runAgent: (projectPath, mode, options) =>
    ipcRenderer.invoke('run-agent', { projectPath, mode, ...options }),
  stopAgent: () => ipcRenderer.invoke('stop-agent'),
  confirmPush: (opts) => ipcRenderer.invoke('confirm-push', opts),
  saveLog: (projectName) => ipcRenderer.invoke('save-log', { projectName }),
  rollbackCommit: (projectPath) => ipcRenderer.invoke('rollback-commit', { projectPath }),
  syncSkills: () => ipcRenderer.invoke('sync-skills'),
  openReport: (projectPath, mode) => ipcRenderer.invoke('open-report', { projectPath, mode }),
  openEnvFile: () => ipcRenderer.invoke('open-env-file'),
  getEnvSettings: () => ipcRenderer.invoke('get-env-settings'),
  saveEnvSettings: (payload) => ipcRenderer.invoke('save-env-settings', payload),
  validateApiKey: (apiKey) => ipcRenderer.invoke('validate-api-key', { apiKey }),
  getOnboardingState: () => ipcRenderer.invoke('get-onboarding-state'),
  completeOnboarding: (payload) => ipcRenderer.invoke('complete-onboarding', payload),
  resetOnboarding: () => ipcRenderer.invoke('reset-onboarding'),
  getAppInfo: () => ipcRenderer.invoke('get-app-info'),
  checkUpdates: () => ipcRenderer.invoke('check-updates'),
  downloadUpdate: (payload) => ipcRenderer.invoke('download-update', payload),
  onUpdateDownloadProgress: (callback) => {
    ipcRenderer.on('update-download-progress', (_e, progress) => callback(progress));
  },
  skipUpdate: (version) => ipcRenderer.invoke('skip-update', { version }),
  openExternal: (url) => ipcRenderer.invoke('open-external', { url }),
  getTaskTemplates: () => ipcRenderer.invoke('get-task-templates'),
  getTheme: () => ipcRenderer.invoke('get-theme'),
  setTheme: (payload) => ipcRenderer.invoke('set-theme', payload),
  selectFolders: () => ipcRenderer.invoke('select-folders'),
  runAgentQueue: (projectPaths, mode, options) =>
    ipcRenderer.invoke('run-agent-queue', { projectPaths, mode, ...options }),
  openHtmlReport: (file) => ipcRenderer.invoke('open-html-report', { file }),
  onLog: (callback) => {
    ipcRenderer.on('agent-log', (_e, text) => callback(text));
  },
  onProgress: (callback) => {
    ipcRenderer.on('agent-progress', (_e, label) => callback(label));
  },
});
