const { contextBridge, ipcRenderer } = require('electron');
// Narrow methods only: no generic filesystem, shell, IPC, or Node access in the UI.
contextBridge.exposeInMainWorld(
  'cardpulseDesktop',
  Object.freeze({
    platform: process.platform,
    arch: process.arch,
    copyBuildInfo: () => ipcRenderer.invoke('build:copy-info'),
    readVault: () => ipcRenderer.invoke('vault:read'),
    writeVault: (payload, expected, draft) =>
      ipcRenderer.invoke('vault:write', payload, expected, draft),
    clearVault: (expected) => ipcRenderer.invoke('vault:clear', expected),
    restoreVault: (payload, expected) =>
      ipcRenderer.invoke('vault:restore', payload, expected),
    readDraft: (revision) => ipcRenderer.invoke('draft:read', revision),
    writeDraft: (revision, payload) => ipcRenderer.invoke('draft:write', revision, payload),
    discardDraft: (revision) => ipcRenderer.invoke('draft:discard', revision),
    exportBackup: (payload) => ipcRenderer.invoke('backup:export', payload),
    importBackup: () => ipcRenderer.invoke('backup:import'),
    fetchReferenceRate: () => ipcRenderer.invoke('rates:fetch'),
  }),
);
