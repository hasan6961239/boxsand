// صالتي — نسخة العرض على الويندوز: نافذة واحدة تفتح ملف العرض، بلا متصفح وبلا إنترنت.
const { app, BrowserWindow, Menu, shell } = require('electron');
const path = require('node:path');

// One window: opening the program again brings it to the front.
if (!app.requestSingleInstanceLock()) app.quit();

let win = null;

function open() {
  win = new BrowserWindow({
    width: 1400,
    height: 880,
    minWidth: 1000,
    minHeight: 640,
    title: 'صالتي',
    backgroundColor: '#4F6C76',
    icon: path.join(__dirname, 'build', 'icon.png'),
    autoHideMenuBar: true,
    show: false,
    webPreferences: { contextIsolation: true, sandbox: true, spellcheck: false },
  });
  win.loadFile(path.join(__dirname, 'app', 'salati-demo.html'));
  win.once('ready-to-show', () => {
    win.maximize();
    win.show();
  });
  // The invoice and receipts open in a window of their own; real web addresses in the browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^(https?:|mailto:|tel:|whatsapp:)/.test(url)) {
      shell.openExternal(url);
      return { action: 'deny' };
    }
    return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, backgroundColor: '#ffffff', icon: path.join(__dirname, 'build', 'icon.png') } };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (/^https?:/.test(url)) {
      e.preventDefault();
      shell.openExternal(url);
    }
  });
}

Menu.setApplicationMenu(null);
app.on('second-instance', () => {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.focus();
});
app.whenReady().then(open);
app.on('window-all-closed', () => app.quit());
