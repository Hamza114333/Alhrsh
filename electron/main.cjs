const { app, BrowserWindow, Menu, dialog } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

let mainWindow = null;
let serverInstance = null;

const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

function buildAppMenu() {
  const template = [
    {
      label: 'File',
      submenu: [
        {
          label: 'Print Page',
          accelerator: 'CmdOrCtrl+P',
          click: () => mainWindow && mainWindow.webContents.print(),
        },
        {
          label: 'Reload',
          accelerator: 'CmdOrCtrl+R',
          click: () => mainWindow && mainWindow.reload(),
        },
        { type: 'separator' },
        { role: 'quit', label: 'Exit ALHRSH' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function createWindow() {
  try {
    // Store database and uploaded Excel price lists in user's AppData directory
    process.env.ALHRSH_DATA_DIR = app.getPath('userData');

    const serverEntry = pathToFileURL(path.join(__dirname, '..', 'backend', 'index.js')).href;
    const { startServer } = await import(serverEntry);
    const started = await startServer(0);
    serverInstance = started.server;

    buildAppMenu();

    mainWindow = new BrowserWindow({
      width: 1380,
      height: 860,
      minWidth: 1024,
      minHeight: 680,
      title: 'ALHRSH Billing & Quotation System',
      icon: path.join(__dirname, 'icon.ico'),
      backgroundColor: '#f8fafc',
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
      },
    });

    await mainWindow.loadURL(`http://127.0.0.1:${started.port}`);
    mainWindow.maximize();

    mainWindow.on('closed', () => {
      mainWindow = null;
    });
  } catch (err) {
    dialog.showErrorBox('ALHRSH Startup Error', err && err.stack ? err.stack : String(err));
    app.quit();
  }
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (serverInstance) {
    try {
      serverInstance.close();
    } catch {
      // ignore
    }
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
