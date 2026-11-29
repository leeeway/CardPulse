/** Encrypted workspace storage. Writes succeed only after the transaction commits. */
import { encryptData, decryptData } from './crypto.js';
import { createDraftSession, decryptRecoveryDraft } from './recovery-draft.js';

const STORE_NAME = 'vault';

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('CardPulse_DB', 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME))
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () =>
      reject(
        new Error('本地库被其他页面占用，请关闭其他 CardPulse 页面后重试'),
      );
  });
}

async function accessVault(mode, operation) {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(
        STORE_NAME,
        mode,
        mode === 'readwrite' ? { durability: 'strict' } : undefined,
      );
      const request = operation(tx.objectStore(STORE_NAME));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error || new Error('本地存储事务已中止'));
      tx.onerror = () => reject(tx.error || new Error('本地存储失败'));
    });
  } finally {
    db.close();
  }
}

export const VAULT_CONFLICT_MESSAGE =
  '本地库已被其他页面修改，操作已停止。当前修改仍保留，请先导出加密备份，再刷新并解锁最新数据。';

function conflictError() {
  const error = new Error(VAULT_CONFLICT_MESSAGE);
  error.code = 'VAULT_CONFLICT';
  return error;
}

async function readPayload() {
  if (globalThis.cardpulseDesktop)
    return await globalThis.cardpulseDesktop.readVault();
  const record = await accessVault('readonly', (store) =>
    store.get('vault_payload'),
  );
  return record?.payload || null;
}

// Compare and mutate inside one readwrite transaction. A separate read followed by
// a write would still allow two tabs to pass the comparison simultaneously.
async function writeBrowserPayload(expected, payload) {
  let conflict = false;
  try {
    await accessVault('readwrite', (store) => {
      const request = store.get('vault_payload');
      request.onsuccess = () => {
        if ((request.result?.payload || null) !== expected) {
          conflict = true;
          store.transaction.abort();
          return;
        }
        if (payload === null) store.delete('vault_payload');
        else store.put({ id: 'vault_payload', payload, updatedAt: Date.now() });
      };
      return request;
    });
  } catch (error) {
    if (conflict) throw conflictError();
    throw error;
  }
}

// Each open workspace keeps its own baseline. Password verification and backup
// export must not silently accept another tab's data as the current workspace.
export function createVaultClient() {
  let baseline;
  let draftSession = null;
  const initialize = async () => {
    if (baseline === undefined) baseline = await readPayload();
    return baseline;
  };
  const assertCurrent = (payload) => {
    if (baseline !== undefined && payload !== baseline) throw conflictError();
  };
  const write = async (expected, payload, { restore, draft } = {}) => {
    const desktop = globalThis.cardpulseDesktop;
    if (desktop) {
      const result = restore
        ? await desktop.restoreVault(payload, expected)
        : payload === null
          ? await desktop.clearVault(expected)
          : await desktop.writeVault(payload, expected, draft);
      if (result === false) throw conflictError();
      if (result === null) return false;
    } else await writeBrowserPayload(expected, payload);
    baseline = payload;
    return true;
  };
  const save = async (expected, data, password, { restore, draft } = {}) => {
    const payload = await encryptData(data, password);
    const nextSession = globalThis.cardpulseDesktop?.readDraft
      ? await createDraftSession(payload, password)
      : null;
    const encryptedDraft = !restore && draft && nextSession
      ? await nextSession.encrypt(draft)
      : undefined;
    if (!(await write(expected, payload, { restore, draft: encryptedDraft })))
      return false;
    draftSession = nextSession;
    return true;
  };
  return {
    async hasEncryptedVault() {
      const payload = await readPayload();
      if (baseline === undefined) baseline = payload;
      return payload !== null;
    },
    async saveToVault(data, password, draft) {
      await save(await initialize(), data, password, { draft });
    },
    async restoreToVault(data, password) {
      return save(await initialize(), data, password, { restore: true });
    },
    async changePassword(currentPassword, newPassword, draft) {
      if (!currentPassword) throw new Error('请输入当前密码');
      if (!newPassword) throw new Error('请输入新密码');
      if (newPassword === currentPassword)
        throw new Error('新密码不能与当前密码相同');
      const expected = await initialize();
      if ((await readPayload()) !== expected) throw conflictError();
      if (!expected) throw new Error('本地库不存在，请先保存到加密库');
      let savedData;
      try {
        savedData = await decryptData(expected, currentPassword);
      } catch {
        throw new Error('密码不正确或数据已损坏');
      }
      // Rekey the committed data and stage any desktop draft separately.
      // The final compare-and-write also catches changes during key derivation.
      await save(expected, savedData, newPassword, { draft });
    },
    async loadFromVault(
      password,
      { refresh = false, checkSnapshot = true } = {},
    ) {
      const payload = await readPayload();
      if (!refresh && checkSnapshot) assertCurrent(payload);
      if (payload === false)
        throw new Error('本地库文件格式无效，请恢复加密备份。');
      if (!payload) {
        if (refresh || baseline === undefined) baseline = null;
        return null;
      }
      let data;
      try {
        data = await decryptData(payload, password);
      } catch {
        throw new Error('密码不正确或数据已损坏');
      }
      if (refresh || baseline === undefined) baseline = payload;
      return data;
    },
    async clearVault() {
      const expected = await initialize();
      await write(expected, null);
      draftSession = null;
    },
    async loadRecoveryDraft(password) {
      const desktop = globalThis.cardpulseDesktop;
      if (!desktop?.readDraft || !baseline) return null;
      const session = await createDraftSession(baseline, password);
      draftSession = session;
      const payload = await desktop.readDraft(session.revision);
      if (payload === false) throw conflictError();
      return payload === null ? null : decryptRecoveryDraft(payload, password, session.revision);
    },
    async checkpointDraft(draft, signal) {
      const session = draftSession;
      if (signal?.aborted) return;
      if (!session) throw new Error('无法读取恢复草稿。');
      const payload = draft && await session.encrypt(draft);
      if (signal?.aborted) return;
      if (session !== draftSession) throw conflictError();
      const desktop = globalThis.cardpulseDesktop;
      const result = payload
        ? await desktop.writeDraft(session.revision, payload)
        : await desktop.discardDraft(session.revision);
      if (result === false) throw conflictError();
    },
    async discardRecoveryDraft() {
      const session = draftSession;
      if (!session) throw new Error('无法读取恢复草稿。');
      draftSession = null;
      try {
        if (!(await globalThis.cardpulseDesktop.discardDraft(session.revision)))
          throw conflictError();
      } finally {
        draftSession = session;
      }
    },
    closeDraftSession() {
      draftSession = null;
    },
  };
}

// Retain the module API for storage consumers; the UI creates one client per app.
export const { hasEncryptedVault, saveToVault, loadFromVault, clearVault } =
  createVaultClient();
