'use strict';
const { app, BrowserWindow, Menu, session, shell, systemPreferences } = require('electron');
const path = require('path');

let win = null;

function createWindow() {
    win = new BrowserWindow({
        width: 1440,
        height: 900,
        minWidth: 900,
        minHeight: 600,
        title: 'Photo Booth',
        backgroundColor: '#E4E3DE',
        autoHideMenuBar: true,
        show: false,
        webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            backgroundThrottling: false,
        },
    });

    win.once('ready-to-show', () => win.show());
    win.loadFile(path.join(__dirname, 'index.html'));

    // Keep the app on its own page; open anything external in the browser.
    win.webContents.setWindowOpenHandler(({ url }) => {
        if (/^https?:/.test(url)) shell.openExternal(url);
        return { action: 'deny' };
    });
    win.webContents.on('will-navigate', (event, url) => {
        if (!url.startsWith('file://')) event.preventDefault();
    });
    win.on('closed', () => {
        win = null;
    });
}

function setupSession() {
    const ses = session.defaultSession;

    // Camera only. Everything else is refused.
    ses.setPermissionRequestHandler((_wc, permission, callback) => callback(permission === 'media'));
    ses.setPermissionCheckHandler((_wc, permission) => permission === 'media');

    // Downloads go straight to the Downloads folder, no save dialog.
    ses.on('will-download', (_event, item) => {
        item.setSavePath(path.join(app.getPath('downloads'), item.getFilename()));
    });
}

function setupMenu() {
    const template = [
        ...(process.platform === 'darwin'
            ? [{ label: app.name, submenu: [{ role: 'about' }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' }] }]
            : []),
        { label: 'View', submenu: [{ role: 'reload' }, { role: 'togglefullscreen' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }] },
        { label: 'Window', submenu: [{ role: 'minimize' }, { role: 'close' }] },
    ];
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.whenReady().then(async () => {
    setupSession();
    setupMenu();
    if (process.platform === 'darwin') {
        // Triggers the macOS camera prompt up front instead of mid-session.
        try {
            await systemPreferences.askForMediaAccess('camera');
        } catch {
            /* The page shows its own camera error and upload fallback. */
        }
    }
    createWindow();
    app.on('activate', () => {
        if (!BrowserWindow.getAllWindows().length) createWindow();
    });
});

app.on('window-all-closed', () => app.quit());
