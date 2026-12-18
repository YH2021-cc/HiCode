import { contextBridge, ipcRenderer } from 'electron';
import type { MgApi } from '../shared/types.js';

const api: MgApi = {
  info: () => ipcRenderer.invoke('mg:info'),
  openDevice: (packId, deviceId) => ipcRenderer.invoke('mg:open-device', { packId, deviceId }),
  removeRecent: (path) => ipcRenderer.invoke('mg:remove-recent', path),
  openRecent: (path) => ipcRenderer.invoke('mg:open-recent', { path }),
  refreshState: () => ipcRenderer.invoke('mg:refresh-state'),
  takeStartupProject: () => ipcRenderer.invoke('mg:take-startup-project'),
  onOpenProject: (callback) => {
    const handler = (_event: unknown, projectPath: string) => callback(projectPath);
    ipcRenderer.on('mg:open-project', handler);
    return () => ipcRenderer.removeListener('mg:open-project', handler);
  },
  undoPin: () => ipcRenderer.invoke('mg:undo-pin'),
  assign: (pin, signal) => ipcRenderer.invoke('mg:assign', { pin, signal }),
  assignMany: (entries) => ipcRenderer.invoke('mg:assign-many', { entries }),
  setLabel: (pin, label) => ipcRenderer.invoke('mg:set-label', { pin, label }),
  setPinAttrs: (pin, patch) => ipcRenderer.invoke('mg:set-pin-attrs', { pin, patch }),
  setNvic: (patch) => ipcRenderer.invoke('mg:set-nvic', patch),
  setRcc: (patch) => ipcRenderer.invoke('mg:set-rcc', patch),
  setSys: (patch) => ipcRenderer.invoke('mg:set-sys', patch),
  setPeripheral: (instance, mode, params) =>
    ipcRenderer.invoke('mg:set-peripheral', { instance, mode, params }),
  setPeripheralConfig: (instance, patch) =>
    ipcRenderer.invoke('mg:set-peripheral-config', { instance, patch }),
  setClock: (overrides) => ipcRenderer.invoke('mg:set-clock', overrides),
  setHseFrequency: (freqHz) => ipcRenderer.invoke('mg:set-hse-frequency', { freqHz }),
  updateProject: (patch) => ipcRenderer.invoke('mg:update-project', patch),
  generate: () => ipcRenderer.invoke('mg:generate'),
  onGenerateProgress: (callback) => {
    const handler = (_event: unknown, progress: { percent: number; label: string }) => callback(progress);
    ipcRenderer.on('mg:generate-progress', handler);
    return () => ipcRenderer.removeListener('mg:generate-progress', handler);
  },
  flash: () => ipcRenderer.invoke('mg:flash'),
  installPack: (id) => ipcRenderer.invoke('mg:install-pack', { id }),
  getPackCatalog: () => ipcRenderer.invoke('mg:get-pack-catalog'),
  getFirmwareCatalog: () => ipcRenderer.invoke('mg:get-firmware-catalog'),
  downloadFirmware: (firmware, dir) =>
    ipcRenderer.invoke('mg:download-firmware', { firmware, dir }),
  importFirmware: (firmware) => ipcRenderer.invoke('mg:import-firmware', { firmware }),
  onFirmwareProgress: (callback) => {
    const handler = (_event: unknown, progress: Parameters<typeof callback>[0]) =>
      callback(progress);
    ipcRenderer.on('mg:firmware-progress', handler);
    return () => ipcRenderer.removeListener('mg:firmware-progress', handler);
  },
  openPackageDir: () => ipcRenderer.invoke('mg:open-package-dir'),
  openExternal: (url) => ipcRenderer.invoke('mg:open-external', { url }),
  downloadMiddleware: (item) => ipcRenderer.invoke('mg:download-middleware', { item }),
  getInstalledMiddleware: () => ipcRenderer.invoke('mg:get-installed-middleware'),
  getLvglDirs: (version) => ipcRenderer.invoke('mg:lvgl-dirs', { version }),
  uninstallFirmware: (id) => ipcRenderer.invoke('mg:uninstall-firmware', { id }),
  uninstallMiddleware: (id) => ipcRenderer.invoke('mg:uninstall-middleware', { id }),
  choosePackageDir: () => ipcRenderer.invoke('mg:choose-package-dir'),
  downloadPack: (pack, dir) => ipcRenderer.invoke('mg:download-pack', { pack, dir }),
  openOutput: () => ipcRenderer.invoke('mg:open-output'),
  openPath: (target) => ipcRenderer.invoke('mg:open-path', target),
  chooseDirectory: () => ipcRenderer.invoke('mg:choose-directory'),
  windowControl: (action) => ipcRenderer.invoke('win:control', action),
  previewProjectFiles: () => ipcRenderer.invoke('mg:preview-files'),
  readPreviewFile: (path) => ipcRenderer.invoke('mg:read-preview-file', { path }),
  checkForUpdates: () => ipcRenderer.invoke('mg:check-updates'),
  installUpdate: (assetUrl, version, sha256, deletePaths, delta) => ipcRenderer.invoke('mg:install-update', { assetUrl, version, sha256, deletePaths, delta }),
  onUpdateProgress: (callback) => {
    const handler = (_event: unknown, progress: Parameters<typeof callback>[0]) => callback(progress);
    ipcRenderer.on('mg:update-progress', handler);
    return () => ipcRenderer.removeListener('mg:update-progress', handler);
  },
  finishUpdate: (defer) => ipcRenderer.invoke('mg:finish-update', { defer }),
  ready: () => ipcRenderer.send('mg:ready'),
};

contextBridge.exposeInMainWorld('mgcode', api);
