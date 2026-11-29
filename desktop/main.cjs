const {
  app,
  BrowserWindow,
  Menu,
  protocol,
  net,
  session,
  ipcMain,
  dialog,
  shell,
  clipboard,
} = require('electron');
const fs = require('node:fs/promises');
const { createHash } = require('node:crypto');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const {
  APP_URL,
  CSP,
  isAppUrl,
  resolveAsset,
  isExternalUrl,
} = require('./security.cjs');
const {
  readVault,
  readLocalVault,
  writeVault,
  validatePayload,
  copyVaultBeforeRestore,
  isVaultTemporaryName,
  removeAbandonedVaultWrites,
} = require('./vault.cjs');

app.setName('CardPulse');
app.setAppUserModelId('io.cardpulse.desktop');
app.commandLine.appendSwitch('disable-background-networking');
const profileArgument = process.argv.find((value) =>
  value.startsWith('--user-data-dir='),
);
if (profileArgument)
  app.setPath(
    'userData',
    path.resolve(profileArgument.slice('--user-data-dir='.length)),
  );
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'cardpulse',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);
let window;
const dist = path.join(__dirname, '..', 'dist');
const vaultPath = () => path.join(app.getPath('userData'), 'vault.cardpulse');
const draftDirectory = () => path.join(app.getPath('userData'), 'vault-drafts');
const vaultRevision = (payload) => createHash('sha256').update(payload).digest('hex');
const draftPath = (revision) => path.join(draftDirectory(), `${revision}.cardpulse`);
let vaultOperation = Promise.resolve();
let pendingVaultOperations = 0;

function queueVaultOperation(operation) {
  pendingVaultOperations += 1;
  const result = vaultOperation.then(operation);
  vaultOperation = result.catch(() => {});
  return result.finally(() => {
    pendingVaultOperations -= 1;
  });
}

function mutateVault(expected, operation) {
  return queueVaultOperation(async () => {
    const file = vaultPath();
    const current = await readLocalVault(file);
    if (current !== expected) return false;
    return operation(file, current);
  });
}

function accessDraft(revision, operation) {
  return queueVaultOperation(async () => {
    const current = await readLocalVault(vaultPath());
    if (!current || vaultRevision(current) !== revision) return false;
    return operation(draftPath(revision));
  });
}

async function commitVault(file, current, payload, draft) {
  // Stage any surviving draft under the next revision before publishing the
  // vault. An interruption selects either the old pair or the new pair.
  const nextDraft = draft ? draftPath(vaultRevision(validatePayload(payload))) : null;
  try {
    if (nextDraft) await writeVault(nextDraft, draft);
    await writeVault(file, payload);
  } catch (error) {
    if (nextDraft) await fs.rm(nextDraft, { force: true }).catch(() => {});
    throw error;
  }
  if (current && current !== payload)
    await fs.rm(draftPath(vaultRevision(current)), { force: true }).catch(() => {});
}

async function cleanAbandonedDrafts() {
  const entries = await fs.readdir(draftDirectory()).catch(() => []);
  if (!entries.length) return;
  const active = await readLocalVault(vaultPath()).catch(() => false);
  const keep = active ? `${vaultRevision(active)}.cardpulse` : null;
  for (const name of entries) {
    if (
      /^[0-9a-f]{64}\.cardpulse(?:\.[0-9a-f-]{36}\.tmp)?$/.test(name) &&
      name !== keep &&
      (active !== false || name.endsWith('.tmp'))
    )
      await fs.rm(path.join(draftDirectory(), name), { force: true }).catch(() => {});
  }
}

async function backupDestination(selection) {
  const name = path.basename(selection);
  const directory = await fs.realpath(path.dirname(path.resolve(selection)));
  const vault = vaultPath();
  const localDirectory = await fs.realpath(path.dirname(vault));
  const file = path.join(directory, name);
  const activeFile = path.join(localDirectory, path.basename(vault));
  const stat = (target) =>
    fs.stat(target, { bigint: true }).catch((error) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
  const [destination, active] = await Promise.all([stat(file), stat(activeFile)]);
  if (
    directory === path.join(localDirectory, 'vault-drafts') ||
    (directory === localDirectory &&
      name.toLowerCase() === path.basename(vault).toLowerCase()) ||
    (active && destination?.dev === active.dev && destination?.ino === active.ino) ||
    (directory === localDirectory && isVaultTemporaryName(activeFile, name))
  )
    throw new Error('请选择其他备份位置');
  return file;
}

function registerHandler(channel, handler) {
  ipcMain.handle(channel, async (event, ...args) => {
    if (
      !event.senderFrame ||
      event.senderFrame.parent ||
      !isAppUrl(event.senderFrame.url)
    )
      throw new Error('不允许的应用请求');
    return handler(...args);
  });
}
function registerStorage() {
  // Capture the running build once; replacing files on disk must not change its identity.
  const buildInfo = fs
    .readFile(path.join(dist, 'build-info.json'), 'utf8')
    .then(JSON.parse)
    .catch(() => null);
  registerHandler('build:copy-info', async () => {
    const info = await buildInfo;
    if (!info) throw new Error('构建信息不可用');
    // No renderer text, path or clipboard read access: only bundled public metadata is copied.
    clipboard.writeText(
      JSON.stringify(
        {
          format: info.format,
          schemaVersion: info.schemaVersion,
          version: info.version,
          revision: info.revision,
          dirty: info.dirty,
          builtAt: info.builtAt,
          mode: info.mode,
          runtime: `desktop/${process.platform}/${process.arch}`,
        },
        null,
        2,
      ),
    );
    return true;
  });
  registerHandler('vault:read', () => readLocalVault(vaultPath()));
  registerHandler('vault:write', (payload, expected, draft) =>
    mutateVault(expected, async (file, current) => {
      if (current === false)
        throw new Error('本地库文件格式无效，请恢复加密备份。');
      await commitVault(file, current, payload, draft);
      return true;
    }),
  );
  registerHandler('vault:clear', (expected) =>
    mutateVault(expected, async (file, current) => {
      if (current === false)
        throw new Error('本地库文件格式无效，请恢复加密备份。');
      if (current) await fs.rm(draftPath(vaultRevision(current)), { force: true });
      await fs.rm(file, { force: true });
      return true;
    }),
  );
  registerHandler('vault:restore', (payload, expected) =>
    mutateVault(expected, async (file, current) => {
      validatePayload(payload);
      if (current !== null) {
        const result = await dialog.showSaveDialog(window, {
          title: 'Save the vault before restoring / 保存恢复前的本地库副本',
          defaultPath: `CardPulse-before-restore-${new Date().toISOString().replace(/[:.]/g, '-')}.cardpulse`,
          filters: [
            { name: 'CardPulse encrypted backup', extensions: ['cardpulse'] },
          ],
        });
        if (result.canceled || !result.filePath) return null;
        if ((await readLocalVault(file)) !== current) return false;
        await copyVaultBeforeRestore(
          file,
          await backupDestination(result.filePath),
        );
        if ((await readLocalVault(file)) !== current) return false;
      }
      await commitVault(file, current, payload);
      return true;
    }),
  );
  registerHandler('draft:read', (revision) => accessDraft(revision, readVault));
  registerHandler('draft:write', (revision, payload) =>
    accessDraft(revision, async (file) => {
      await writeVault(file, payload);
      return true;
    }),
  );
  registerHandler('draft:discard', (revision) =>
    accessDraft(revision, async (file) => {
      await fs.rm(file, { force: true });
      return true;
    }),
  );
  registerHandler('backup:export', async (payload) => {
    validatePayload(payload);
    const result = await dialog.showSaveDialog(window, {
      title: 'Export encrypted backup / 导出加密备份',
      defaultPath: `CardPulse-${new Date().toISOString().slice(0, 10)}.cardpulse`,
      filters: [
        { name: 'CardPulse encrypted backup', extensions: ['cardpulse'] },
      ],
    });
    if (result.canceled || !result.filePath) return false;
    // Never allow an export to silently overwrite the active application vault.
    // A directory symlink can alias the vault while keeping the same basename.
    await writeVault(await backupDestination(result.filePath), payload);
    return true;
  });
  registerHandler('backup:import', async () => {
    const result = await dialog.showOpenDialog(window, {
      title: 'Restore encrypted backup / 恢复加密备份',
      properties: ['openFile'],
      filters: [
        { name: 'CardPulse encrypted backup', extensions: ['cardpulse'] },
      ],
    });
    if (result.canceled || !result.filePaths.length) return null;
    return readVault(result.filePaths[0]);
  });
  registerHandler('rates:fetch', async () => {
    // Only this explicit user action can fetch a fixed public rate endpoint. No vault data is sent.
    const response = await fetch(
      'https://api.frankfurter.dev/v2/rate/HKD/CNY',
      {
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(10000),
        redirect: 'error',
      },
    );
    if (!response.ok) throw new Error('汇率暂不可用');
    const data = await response.json();
    const rate = Number(data.rate || data.rates?.CNY);
    if (!(rate > 0) || !Number.isFinite(rate)) throw new Error('汇率暂不可用');
    return { rate, date: String(data.date || ''), source: 'Frankfurter' };
  });
}
function openExternal(url) {
  if (isExternalUrl(url)) void shell.openExternal(url).catch(() => {});
}
function createWindow() {
  window = new BrowserWindow({
    width: 1360,
    height: 940,
    minWidth: 840,
    minHeight: 640,
    show: false,
    backgroundColor: '#0c1220',
    title: 'CardPulse',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: false,
    },
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    openExternal(url);
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event, url) => {
    if (!isAppUrl(url)) {
      event.preventDefault();
      openExternal(url);
    }
  });
  window.webContents.on('will-prevent-unload', (event) => {
    const choice = dialog.showMessageBoxSync(window, {
      type: 'question',
      buttons: ['Keep editing / 继续编辑', 'Close / 关闭'],
      defaultId: 0,
      cancelId: 0,
      message: 'Unsaved changes / 存在未保存修改',
      detail:
        'Only drafts already stored locally can be recovered after closing. / 退出后只能找回已加密留存的恢复草稿。',
    });
    if (choice === 1) event.preventDefault();
  });
  window.on('close', (event) => {
    if (pendingVaultOperations) event.preventDefault();
  });
  window.once('ready-to-show', () => window.show());
  window.on('closed', () => {
    window = null;
  });
  void window.loadURL(APP_URL);
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (window) {
      if (window.isMinimized()) window.restore();
      window.show();
      window.focus();
    }
  });
  app
    .whenReady()
    .then(async () => {
      await removeAbandonedVaultWrites(vaultPath());
      await cleanAbandonedDrafts();
      session.defaultSession.setPermissionRequestHandler(
        (contents, permission, callback) => callback(false),
      );
      session.defaultSession.setPermissionCheckHandler(() => false);
      session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
        const scheme = new URL(details.url).protocol;
        callback({
          cancel:
            !isAppUrl(details.url) &&
            !['file:', 'data:', 'blob:', 'devtools:'].includes(scheme),
        });
      });
      protocol.handle('cardpulse', async (request) => {
        const file = resolveAsset(request.url, dist);
        if (!file || !['GET', 'HEAD'].includes(request.method))
          return new Response('Not found', { status: 404 });
        try {
          const response = await net.fetch(pathToFileURL(file).href);
          const headers = new Headers(response.headers);
          headers.set('Content-Security-Policy', CSP);
          headers.set('X-Content-Type-Options', 'nosniff');
          return new Response(
            request.method === 'HEAD' ? null : response.body,
            { status: response.status, headers },
          );
        } catch {
          return new Response('Not found', { status: 404 });
        }
      });
      registerStorage();
      Menu.setApplicationMenu(
        Menu.buildFromTemplate([
          ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
          {
            label: 'File',
            submenu: [
              { role: process.platform === 'darwin' ? 'close' : 'quit' },
            ],
          },
          { role: 'editMenu' },
          { role: 'viewMenu' },
          { role: 'windowMenu' },
          {
            role: 'help',
            submenu: [
              {
                label: 'CardPulse on GitHub',
                click: () =>
                  openExternal('https://github.com/leeeway/CardPulse'),
              },
            ],
          },
        ]),
      );
      createWindow();
      app.on('activate', () => {
        if (!BrowserWindow.getAllWindows().length) createWindow();
      });
    })
    .catch((error) => {
      console.error('CardPulse could not start:', error.message);
      app.exit(1);
    });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
