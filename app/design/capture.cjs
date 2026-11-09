const { app, BrowserWindow } = require('electron');
const { writeFileSync } = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

app.disableHardwareAcceleration();
const html = process.argv[2];
const out = process.argv[3];
const query = process.argv[4] || '';

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1440,
    height: 1000,
    useContentSize: true,
    frame: false,
    show: false,
    backgroundColor: '#07111f',
    webPreferences: { offscreen: false, sandbox: false },
  });
  await win.loadURL(`${pathToFileURL(path.resolve(html)).href}${query ? `?${query}` : ''}`);
  await win.webContents.executeJavaScript('document.fonts.ready.then(() => true)').catch(() => true);
  await new Promise((resolve) => setTimeout(resolve, 700));
  const image = await win.webContents.capturePage();
  writeFileSync(out, image.toPNG());
  app.quit();
}).catch((error) => { console.error(error); app.exit(1); });
