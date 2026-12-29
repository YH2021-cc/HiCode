// The native host owns the window lifetime. No desktop API is exposed over stdin.
export const app = {
  setName(){}, on(){}, whenReady(){ return new Promise(()=>{}) },
  getVersion(){ return process.env.HICODE_NATIVE_VERSION ?? '2.0.0-alpha.1' },
}
export const net = {fetch:globalThis.fetch}
export const BrowserWindow = undefined, shell = undefined, dialog = undefined, ipcMain = undefined
