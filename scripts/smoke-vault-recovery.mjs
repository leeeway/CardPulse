import { _electron as electron, expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { encryptData } from '../src/core/crypto.js';
import { decryptWorkspace, parseBackup, serializeBackup } from '../src/core/backup.js';
import { getHongKongDate } from '../src/core/rewards.js';
import { emptyWorkspace } from '../src/core/workspace.js';
import { createDraftSession, decryptRecoveryDraft } from '../src/core/recovery-draft.js';
import { confirmStatementImport } from '../tests/browser/import-preview.js';

const profile = await realpath(await mkdtemp(join(tmpdir(), 'cardpulse-vault-recovery-')));
const vaultFile = join(profile, 'vault.cardpulse');
const draftDirectory = join(profile, 'vault-drafts');
const sourceFile = join(profile, 'old-export.cardpulse');
const failedCopyFile = join(profile, 'failed-copy.cardpulse');
const failedRestoreCopy = join(profile, 'copy-before-failed-restore.cardpulse');
const safetyCopyFile = join(profile, 'before-restore.cardpulse');
const damagedCopyFile = join(profile, 'damaged-before-restore.cardpulse');
const password = 'desktop recovery smoke password';
const backupPassword = 'legacy backup smoke password';
const date = getHongKongDate();
const previousDate = getHongKongDate(new Date(Date.parse(date) - 86_400_000));
const binary = process.env.CARDPULSE_DESKTOP_EXECUTABLE;
const temporaryFiles = async () =>
  (await readdir(profile)).filter((name) => /^vault\.cardpulse\..+\.tmp$/.test(name));
const launch = () => electron.launch({
  ...(binary ? { executablePath: binary } : {}),
  args: [
    ...(binary ? [] : [resolve('desktop/main.cjs')]),
    `--user-data-dir=${profile}`,
    '--disable-gpu',
  ],
  timeout: 30000,
});

let app;
let page;
let completed = false;
const button = (name) => page.getByRole('button', { name, exact: true });
const dialog = () => page.getByRole('dialog');
const rateField = () => page.getByLabel('参考汇率（1 HKD = CNY）', { exact: true });
const fillPassword = (value) => dialog().getByLabel('主密码', { exact: true }).fill(value);
const unlock = async (value) => {
  await button('解锁本地库').click();
  await fillPassword(value);
  await button('解锁数据').click();
};
const applyRate = async (value) => {
  await rateField().fill(value);
  await button('应用手动汇率').click();
};
const submitSave = async (value = password) => {
  await button('保存到加密库').click();
  await fillPassword(value);
  await button('加密保存').click();
};
const submitPasswordChange = async (current, next) => {
  await button('修改保险库密码').click();
  await page.getByLabel('当前密码', { exact: true }).fill(current);
  await page.getByLabel('新密码', { exact: true }).fill(next);
  await page.getByLabel('确认新密码', { exact: true }).fill(next);
  await button('确认修改密码').click();
};
const reviewSavedTransaction = async (description = 'SYNTHETIC BACKUP TRANSACTION') => {
  await page.locator('.transactions-section tbody tr')
    .filter({ hasText: description })
    .getByRole('button', { name: '核对交易' })
    .click();
  await dialog().getByLabel('分类').selectOption('fee');
  await dialog().getByLabel('支付渠道').selectOption('applePay');
  await button('应用修正').click();
  await expect(dialog()).toBeHidden();
};
const readSaved = async (file, value) =>
  decryptWorkspace(parseBackup(await readFile(file, 'utf8')), value);
const draftFileFor = (vaultContents) => {
  const revision = createHash('sha256').update(parseBackup(vaultContents.toString())).digest('hex');
  return join(draftDirectory, `${revision}.cardpulse`);
};
const workspaceStatus = () => page.locator('.workspace-status');
const waitForDraft = () => expect(workspaceStatus())
  .toContainText('恢复草稿已在本机加密保存。');
const preview = () => page.getByRole('dialog', { name: '预览恢复草稿' });
const forceQuit = async () => {
  const runningApp = app.process();
  const exited = once(runningApp, 'exit');
  assert.equal(runningApp.kill('SIGKILL'), true);
  await exited;
  app = null;
};
const stubBackupDialogs = async (saveTo, { failCopy = false } = {}) => {
  await app.evaluate(({ dialog }, { sourceFile, saveTo, failCopy }) => {
    const fs = process.getBuiltinModule('node:fs/promises');
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [sourceFile] });
    dialog.showSaveDialog = async () =>
      saveTo ? { canceled: false, filePath: saveTo } : { canceled: true };
    if (failCopy) {
      const copy = fs.copyFile;
      fs.copyFile = async (from, to, ...args) => {
        if (to !== saveTo) return copy(from, to, ...args);
        fs.copyFile = copy;
        throw new Error('ENOSPC: synthetic vault safety-copy failure');
      };
    }
  }, { sourceFile, saveTo, failCopy });
};

try {
  app = await launch();
  page = await app.firstWindow();
  await applyRate('0.91');
  await submitSave();
  await expect(dialog()).toBeHidden();
  const firstSave = await readFile(vaultFile);

  // Fail a real native write after it wrote the temporary ciphertext and
  // before it renames it. The workspace and the last committed file survive.
  await app.evaluate(() => {
    const fs = process.getBuiltinModule('node:fs/promises');
    const open = fs.open;
    fs.open = async (file, flags, ...args) => {
      const handle = await open(file, flags, ...args);
      if (flags === 'wx' && /vault\.cardpulse\..+\.tmp$/.test(file)) {
        fs.open = open;
        handle.sync = async () => { throw new Error('ENOSPC: synthetic vault flush failure'); };
      }
      return handle;
    };
  });
  await applyRate('0.92');
  await submitSave();
  await expect(dialog().getByRole('alert')).toContainText('synthetic vault flush failure');
  assert.deepEqual(await readFile(vaultFile), firstSave);
  assert.deepEqual(await temporaryFiles(), []);
  await button('取消').click();
  await expect(workspaceStatus()).toContainText('有未保存的修改');
  await expect(rateField()).toHaveValue('0.92');
  await submitSave();
  await expect(dialog()).toBeHidden();
  const lastGoodSave = await readFile(vaultFile);
  assert.equal((await readSaved(vaultFile, password)).exchangeRate.rate, 0.92);

  // Stop the next native rename immediately before publication. Normal close
  // must wait for the operation; force-kill leaves the old committed file.
  await app.evaluate(() => {
    const fs = process.getBuiltinModule('node:fs/promises');
    const rename = fs.rename;
    fs.rename = async (from, to) => {
      if (to.endsWith('vault.cardpulse')) {
        globalThis.__vaultReadyToPublish = true;
        await new Promise(() => {});
      }
      return rename(from, to);
    };
  });
  await applyRate('0.93');
  await waitForDraft();
  await submitSave();
  await expect.poll(() => app.evaluate(() => globalThis.__vaultReadyToPublish)).toBe(true);
  await app.evaluate(({ BrowserWindow, dialog }) => {
    // Fail explicitly if the UI falls back to an unsaved-changes confirmation.
    dialog.showMessageBoxSync = () => 1;
    BrowserWindow.getAllWindows()[0].close();
  });
  assert.equal(await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().length), 1);
  assert.equal((await temporaryFiles()).length, 1);
  assert.deepEqual(await readFile(vaultFile), lastGoodSave);
  await forceQuit();

  const legacyRate = { rate: 10001, date, source: 'Frankfurter' };
  const restoredWorkspace = {
    ...emptyWorkspace(),
    transactions: [{
      id: 'backup-transaction',
      day: date,
      description: 'SYNTHETIC BACKUP TRANSACTION',
      amount: '12.34',
      currency: 'HKD',
      direction: 'debit',
      category: 'spend',
      channel: { key: 'standard', uncertain: true, pulse: false },
    }, {
      id: 'keep-original-review',
      bankId: 'hsbc',
      ruleId: 'hsbc_red',
      day: date,
      description: 'SYNTHETIC KEEP ORIGINAL CLASSIFICATION',
      amount: '30.00',
      currency: 'HKD',
      direction: 'debit',
      category: 'spend',
    }, {
      id: 'removed-transaction',
      bankId: 'bochk',
      ruleId: 'bochk_custom',
      statementId: 'deleted-statement',
      day: date,
      description: 'SYNTHETIC REMOVED TRANSACTION',
      amount: '15.00',
      currency: 'HKD',
      direction: 'credit',
      sources: [{ fileName: 'removed-synthetic.csv', row: 2 }],
    }, {
      id: 'keep-deleted-transaction',
      bankId: 'bochk',
      ruleId: 'bochk_custom',
      statementId: 'deleted-statement',
      day: date,
      description: 'SYNTHETIC KEPT TRANSACTION',
      amount: '16.00',
      currency: 'HKD',
      direction: 'debit',
      sources: [{ fileName: 'removed-synthetic.csv', row: 3 }],
    }],
    statements: [{
      id: 'deleted-statement',
      fileName: 'removed-synthetic.csv',
      transactionCount: 2,
    }],
    exchangeRate: legacyRate,
  };
  const source = serializeBackup(await encryptData(restoredWorkspace, backupPassword));
  await writeFile(sourceFile, source, { mode: 0o600 });
  app = await launch();
  page = await app.firstWindow();
  await unlock('wrong password');
  await expect(dialog().getByRole('alert')).toContainText('密码不正确');
  await expect(preview()).toHaveCount(0);
  await button('取消').click();
  await unlock(password);
  await expect(preview()).toContainText('参考汇率 0.92 → 0.93');
  assert.deepEqual(await temporaryFiles(), []);
  assert.deepEqual(await readFile(vaultFile), lastGoodSave);
  await button('恢复草稿').click();
  await expect(rateField()).toHaveValue('0.93');
  await expect(workspaceStatus()).toContainText('有未保存的修改');
  assert.deepEqual(await readFile(vaultFile), lastGoodSave);
  await page.evaluate(() => {
    const confirm = window.confirm;
    window.confirm = () => {
      window.confirm = confirm;
      return true;
    };
  });
  await button('锁定保险库').click();
  await unlock(password);
  await expect(preview()).toHaveCount(0);
  await expect(rateField()).toHaveValue('0.92');

  // Cancel the confirmation when edits are open, then simulate cancellation,
  // write failure and a name collision in the native safety-copy dialog.
  await applyRate('0.94');
  await stubBackupDialogs(null);
  await button('恢复加密备份').click();
  await fillPassword('incorrect');
  await button('确认恢复').click();
  await expect(dialog().getByRole('alert')).toContainText('备份密码不正确或文件已损坏');
  await fillPassword(backupPassword);
  let warning;
  page.once('dialog', async (prompt) => {
    warning = prompt.message();
    await prompt.dismiss();
  });
  await button('确认恢复').click();
  await expect(button('确认恢复')).toBeEnabled();
  assert.match(warning, /有未保存的修改或草稿/);
  await expect(rateField()).toHaveValue('0.94');
  await page.evaluate(() => { window.confirm = () => true; });
  await button('确认恢复').click();
  await expect(dialog().getByRole('alert')).toContainText('本地保险库未替换');
  await stubBackupDialogs(failedCopyFile, { failCopy: true });
  await button('确认恢复').click();
  await expect(dialog().getByRole('alert')).toContainText('synthetic vault safety-copy failure');
  await stubBackupDialogs(sourceFile);
  await button('确认恢复').click();
  await expect(dialog().getByRole('alert')).toContainText('请选择尚不存在的备份文件名');
  assert.equal(await readFile(sourceFile, 'utf8'), source);
  assert.deepEqual(await readFile(vaultFile), lastGoodSave);
  await expect(rateField()).toHaveValue('0.94');
  assert.ok(!(await readdir(profile)).includes('failed-copy.cardpulse'));
  await stubBackupDialogs(failedRestoreCopy);
  await app.evaluate((_, vaultFile) => {
    const fs = process.getBuiltinModule('node:fs/promises');
    const rename = fs.rename;
    fs.rename = async (from, to) => {
      if (to !== vaultFile) return rename(from, to);
      fs.rename = rename;
      throw new Error('EIO: synthetic restore publish failure');
    };
  }, vaultFile);
  await button('确认恢复').click();
  await expect(dialog().getByRole('alert')).toContainText('synthetic restore publish failure');
  assert.deepEqual(await readFile(vaultFile), lastGoodSave);
  assert.deepEqual(await readFile(failedRestoreCopy), lastGoodSave);
  assert.deepEqual(await temporaryFiles(), []);
  await stubBackupDialogs(safetyCopyFile);
  await button('确认恢复').click();
  await expect(dialog()).toBeHidden();
  await expect(workspaceStatus()).toContainText('已移除旧版备份中的异常汇率');
  assert.deepEqual(await readFile(safetyCopyFile), lastGoodSave);
  assert.equal((await readSaved(safetyCopyFile, password)).exchangeRate.rate, 0.92);
  const restored = await readSaved(vaultFile, backupPassword);
  assert.equal(restored.exchangeRate, null);
  assert.deepEqual(restored.transactions, restoredWorkspace.transactions);
  await app.close();
  app = null;

  // A malformed active file used to disable the restore button altogether.
  const damaged = Buffer.from('synthetic truncated vault');
  await writeFile(vaultFile, damaged);
  app = await launch();
  page = await app.firstWindow();
  await unlock(password);
  await expect(dialog().getByRole('alert')).toContainText('本地库文件格式无效');
  await button('取消').click();
  await stubBackupDialogs(damagedCopyFile);
  await page.evaluate(() => { window.confirm = () => true; });
  await button('恢复加密备份').click();
  await fillPassword(backupPassword);
  await button('确认恢复').click();
  await expect(dialog()).toBeHidden();
  assert.deepEqual(await readFile(damagedCopyFile), damaged);
  assert.deepEqual(await readSaved(vaultFile, backupPassword), restored);
  await app.close();
  app = null;
  app = await launch();
  page = await app.firstWindow();
  await unlock(backupPassword);
  await expect(dialog()).toBeHidden();
  await expect(page.locator('tbody')).toContainText('SYNTHETIC BACKUP TRANSACTION');
  console.log('PASS: native vault save failure, retry, close protection, force-kill recovery, and non-destructive backup restore.');

  const oldVault = await readFile(vaultFile);
  const oldDraft = draftFileFor(oldVault);
  await reviewSavedTransaction();
  await reviewSavedTransaction('SYNTHETIC KEEP ORIGINAL CLASSIFICATION');
  await page.getByText('查看结单与对账', { exact: false }).click();
  await page.evaluate(() => { window.confirm = () => true; });
  await button('删除结单').click();
  await page.locator('input[accept=".pdf,.csv"]').setInputFiles({
    name: 'recovery-draft.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from([
      'day,transactionDay,description,amount,currency,direction',
      ...Array.from({ length: 26 }, (_, index) => {
        const transactionDay = index < 25 ? previousDate : '';
        const description = `SYNTHETIC DRAFT TRANSACTION ${index + 1}`;
        const amount = index === 1 ? '23.46' : '23.45';
        const currency = index === 0 ? 'CNY' : 'HKD';
        return [date, transactionDay, description, amount, currency, 'debit'].join(',');
      }),
    ].join('\n')),
  });
  await confirmStatementImport(page);
  await applyRate('0.96');
  await rateField().fill('0.97');
  await button('添加活动').click();
  await page.locator('.campaign-form').getByLabel('活动名称').fill('SYNTHETIC DRAFT FORM');
  await waitForDraft();
  const oldDraftBytes = await readFile(oldDraft, 'utf8');
  assert.doesNotMatch(oldDraftBytes, /SYNTHETIC DRAFT|0\.97|legacy backup smoke password/);
  assert.deepEqual(await readFile(vaultFile), oldVault);

  const nextPassword = 'rotated draft smoke password';
  await app.evaluate(() => {
    const fs = process.getBuiltinModule('node:fs/promises');
    const rename = fs.rename;
    fs.rename = async (from, to) => {
      if (to.endsWith('vault.cardpulse')) {
        globalThis.__rekeyReadyToPublish = true;
        await new Promise(() => {});
      }
      return rename(from, to);
    };
  });
  await submitPasswordChange(backupPassword, nextPassword);
  await expect.poll(() => app.evaluate(() => globalThis.__rekeyReadyToPublish)).toBe(true);
  assert.deepEqual(await readFile(vaultFile), oldVault);
  assert.equal((await readdir(draftDirectory)).length, 2);
  await forceQuit();
  app = await launch();
  page = await app.firstWindow();
  await unlock(backupPassword);
  await expect(preview()).toContainText('SYNTHETIC DRAFT FORM');
  assert.deepEqual(await readdir(draftDirectory), [basename(oldDraft)]);
  await button('选中全部交易').click();
  await expect(preview().getByRole('status')).toHaveText('待恢复 30 笔交易');
  await button('恢复草稿').click();
  await expect(page.locator('.transactions-section tbody')).toContainText('SYNTHETIC DRAFT TRANSACTION');
  await submitPasswordChange(backupPassword, nextPassword);
  await expect(dialog()).toBeHidden();
  const rotatedVault = await readFile(vaultFile);
  assert.equal((await readSaved(vaultFile, nextPassword)).exchangeRate, null);
  assert.ok((await readFile(draftFileFor(rotatedVault))).length > 0);
  await assert.rejects(readFile(oldDraft), { code: 'ENOENT' });
  await forceQuit();

  app = await launch();
  page = await app.firstWindow();
  await unlock(nextPassword);
  const openLargeRecoveryBatch = async () => {
    const recovery = preview();
    await recovery.getByRole('button', { name: '选中全部交易', exact: true }).click();
    await recovery.getByRole('searchbox', { name: '按商户与描述搜索', exact: true }).fill('transaction 26');
    await recovery.getByRole('button', {
      name: '当前筛选隐藏了 29 笔已勾选交易，恢复时仍会包含这些交易。', exact: true,
    }).click();
    const hidden = recovery.getByRole('region', { name: '筛选隐藏的已勾选交易', exact: true });
    await hidden.getByRole('button', { name: '取消全部隐藏勾选', exact: true }).click();
    const history = recovery.locator('details.recovery-hidden-history');
    await history.locator('summary').click();
    await history.getByRole('button', { name: '取消全部隐藏勾选 · 29 笔', exact: true }).click();
    return page.getByRole('dialog', { name: '批次交易明细', exact: true });
  };
  const draftBeforeSortRestart = await readFile(draftFileFor(rotatedVault));
  const initialBatch = await openLargeRecoveryBatch();
  const initialSort = initialBatch.getByRole('combobox', { name: '排序', exact: true });
  await expect(initialSort).toHaveValue('original');
  await initialSort.selectOption({ label: '原币金额（升序）' });
  const initialPager = initialBatch.getByRole('navigation', { name: '批次交易分页' });
  await initialPager.getByRole('button', { name: '下一页', exact: true }).click();
  await expect(initialPager).toContainText('第 26–29 笔，共 29 笔');
  await initialPager.getByRole('combobox', { name: '每页笔数' }).selectOption('50');
  await expect(initialPager).toContainText('第 1–29 笔，共 29 笔');
  await app.close();
  app = null;
  app = await launch();
  page = await app.firstWindow();
  assert.deepEqual(await readFile(vaultFile), rotatedVault);
  assert.deepEqual(await readFile(draftFileFor(rotatedVault)), draftBeforeSortRestart);
  await unlock(nextPassword);
  const restartedBatch = await openLargeRecoveryBatch();
  const restartedSort = restartedBatch.getByRole('combobox', { name: '排序', exact: true });
  const restartedPager = restartedBatch.getByRole('navigation', { name: '批次交易分页' });
  const restartedPageSize = restartedPager.getByRole('combobox', { name: '每页笔数' });
  await expect(restartedSort).toHaveValue('amountAsc');
  await expect(restartedPageSize).toHaveValue('50');
  await expect(restartedPager).toContainText('第 1 / 1 页');
  await expect(restartedPager).toContainText('第 1–29 笔，共 29 笔');
  await expect(restartedBatch.locator('tbody tr')).toHaveCount(29);
  const firstRestartedRow = restartedBatch.locator('tbody tr').first();
  await expect(firstRestartedRow).toHaveAccessibleName(`删除 SYNTHETIC REMOVED TRANSACTION ${date} −15.00 HKD`);
  await restartedBatch.getByRole('searchbox', { name: '在批次中搜索商户与描述' }).fill('backup');
  await expect(restartedSort).toHaveValue('amountAsc');
  await expect(restartedPageSize).toHaveValue('50');
  await expect(restartedPager).toContainText('第 1–1 笔，共 1 笔');
  await expect(firstRestartedRow).toHaveAccessibleName(`修改 SYNTHETIC BACKUP TRANSACTION ${date} +12.34 HKD`);
  await restartedBatch.getByRole('button', { name: '清空全部筛选', exact: true }).click();
  await expect(restartedSort).toHaveValue('amountAsc');
  await expect(restartedPageSize).toHaveValue('50');
  await expect(restartedPager).toContainText('第 1–29 笔，共 29 笔');
  await expect(firstRestartedRow).toHaveAccessibleName(`删除 SYNTHETIC REMOVED TRANSACTION ${date} −15.00 HKD`);
  await restartedPageSize.selectOption('25');
  await expect(restartedPager).toContainText('第 1–25 笔，共 29 笔');
  await restartedSort.selectOption({ label: '批次原顺序' });
  await restartedBatch.getByRole('button', { name: '返回批量取消历史', exact: true }).click();
  await preview().getByRole('button', { name: '返回锁定', exact: true }).click();
  await unlock(nextPassword);
  console.log('PASS: batch sort and page size survive app quit and unlock, start at page one, and stay active when filters change.');

  await expect(preview()).toContainText('未应用的汇率输入 0.97');
  await expect(preview()).toContainText('未提交的活动表单 SYNTHETIC DRAFT FORM');
  await expect(preview().getByRole('row', { name: '交易记录 26 2 2' })).toBeVisible();
  const changes = preview().getByRole('region', { name: '逐笔交易变更' });
  const pager = changes.getByRole('navigation', { name: '草稿交易分页' });
  const choose = (description) => preview().getByRole('checkbox', {
    name: `恢复交易 ${description}`, exact: true,
  });
  const pending = () => preview().getByRole('status');
  const selectedOnly = changes.getByRole('switch', { name: '只看已勾选', exact: true });
  const search = changes.getByRole('searchbox', { name: '按商户与描述搜索', exact: true });
  const searchResults = changes.locator('p[aria-live]');
  const clearSearch = changes.getByRole('button', { name: '清空搜索', exact: true });
  const dateFrom = changes.getByLabel('交易起始日期', { exact: true });
  const dateTo = changes.getByLabel('交易截止日期', { exact: true });
  const clearDates = changes.getByRole('button', { name: '清空日期筛选', exact: true });
  const bank = changes.getByLabel('银行', { exact: true });
  const card = changes.getByLabel('卡片', { exact: true });
  const clearBankCard = changes.getByRole('button', { name: '清空银行和卡片筛选', exact: true });
  const currency = changes.getByLabel('币种', { exact: true });
  const minimumAmount = changes.getByLabel('最低金额', { exact: true });
  const maximumAmount = changes.getByLabel('最高金额', { exact: true });
  const clearAmounts = changes.getByRole('button', { name: '清空币种和金额筛选', exact: true });
  const firstAdded = 'SYNTHETIC DRAFT TRANSACTION 1';
  const lastAdded = 'SYNTHETIC DRAFT TRANSACTION 26';
  await expect(pending()).toHaveText('待恢复 0 笔交易');
  await button('选中全部交易').click();
  await expect(pending()).toHaveText('待恢复 30 笔交易');
  await button('清空交易选择').click();
  await expect(pending()).toHaveText('待恢复 0 笔交易');
  await card.selectOption({ label: '卡片未记录' });
  await expect(searchResults).toHaveText('筛选结果 1 笔交易');
  await expect(choose('SYNTHETIC BACKUP TRANSACTION')).toBeVisible();
  await card.selectOption({ label: 'HSBC Red' });
  await expect(searchResults).toHaveText('筛选结果 1 笔交易');
  await expect(choose('SYNTHETIC KEEP ORIGINAL CLASSIFICATION')).toBeVisible();
  await bank.selectOption('bochk');
  await expect(card).toHaveValue('');
  await expect(card.getByRole('option', { name: 'HSBC Red' })).toHaveCount(0);
  await expect(searchResults).toHaveText('筛选结果 2 笔交易');
  await card.selectOption({ label: '自定义卡片' });
  await expect(choose('SYNTHETIC REMOVED TRANSACTION')).toBeVisible();
  await clearBankCard.click();
  await expect(bank).toHaveValue('');
  await expect(card).toHaveValue('');
  const selectGroup = changes.getByRole('button', { name: '全选本组', exact: true });
  const clearGroup = changes.getByRole('button', { name: '取消本组选择', exact: true });
  const selectPage = pager.getByRole('button', { name: '全选本页', exact: true });
  const clearPage = pager.getByRole('button', { name: '取消本页选择', exact: true });
  const nextPage = pager.getByRole('button', { name: '下一页', exact: true });
  const previousPage = pager.getByRole('button', { name: '上一页', exact: true });
  const selectResults = changes.getByRole('button', { name: '全选筛选结果', exact: true });
  const clearResults = changes.getByRole('button', { name: '取消筛选结果的勾选', exact: true });
  const resetFilters = changes.getByRole('button', { name: '重置预览筛选', exact: true });
  const hiddenSelected = (count) => preview().getByRole('button', {
    name: `当前筛选隐藏了 ${count} 笔已勾选交易，恢复时仍会包含这些交易。`,
    exact: true,
  });
  const hiddenReview = changes.getByRole('region', { name: '筛选隐藏的已勾选交易', exact: true });
  const returnToResults = hiddenReview.getByRole('button', { name: '返回筛选结果', exact: true });
  const clearHiddenPage = hiddenReview.getByRole('button', { name: '取消本页勾选', exact: true });
  const clearAllHidden = hiddenReview.getByRole('button', { name: '取消全部隐藏勾选', exact: true });
  const undoHiddenClear = () => preview().getByRole('button', { name: '撤销批量取消', exact: true });
  const redoHiddenClear = () => preview().getByRole('button', { name: '重做批量取消', exact: true });
  const hiddenChoice = (description) => hiddenReview.getByRole('checkbox', {
    name: `恢复交易 ${description}`, exact: true,
  });
  const batchHistory = () => preview().locator('details.recovery-hidden-history');
  const pageBatch = (count) => `取消本页勾选 · ${count} 笔`;
  const allBatch = (count) => `取消全部隐藏勾选 · ${count} 笔`;
  const historyBatch = (name, batch) => batchHistory()
    .getByRole('list', { name, exact: true }).getByRole('button', { name: batch, exact: true });
  const batchDialog = page.getByRole('dialog', { name: '批次交易明细', exact: true });
  const batchPager = batchDialog.getByRole('navigation', { name: '批次交易分页' });
  const nextBatchPage = batchPager.getByRole('button', { name: '下一页', exact: true });
  const previousBatchPage = batchPager.getByRole('button', { name: '上一页', exact: true });
  const batchSearch = batchDialog.getByRole('searchbox', { name: '在批次中搜索商户与描述' });
  const clearBatchSearch = batchDialog.getByRole('button', { name: '清空搜索', exact: true });
  const batchFrom = batchDialog.getByLabel('交易起始日期', { exact: true });
  const batchTo = batchDialog.getByLabel('交易截止日期', { exact: true });
  const clearBatchDates = batchDialog.getByRole('button', { name: '清空日期筛选', exact: true });
  const batchBank = batchDialog.getByLabel('银行', { exact: true });
  const batchCard = batchDialog.getByLabel('卡片', { exact: true });
  const clearBatchBankCard = batchDialog.getByRole('button', { name: '清空银行和卡片筛选', exact: true });
  const batchCurrency = batchDialog.getByLabel('币种', { exact: true });
  const batchMin = batchDialog.getByLabel('最低金额', { exact: true });
  const batchMax = batchDialog.getByLabel('最高金额', { exact: true });
  const clearBatchAmounts = batchDialog.getByRole('button', { name: '清空币种和金额筛选', exact: true });
  const clearAllBatchFilters = batchDialog.getByRole('button', { name: '清空全部筛选', exact: true });
  const batchChangeType = batchDialog.getByRole('combobox', { name: '变更类型', exact: true });
  const expectBatchTypeCounts = (added, changed, removed) =>
    expect(batchChangeType.getByRole('option')).toHaveText([
      `全部类型 · ${added + changed + removed} 笔`,
      `新增 · ${added} 笔`, `修改 · ${changed} 笔`, `删除 · ${removed} 笔`,
    ]);
  const batchSort = batchDialog.getByRole('combobox', { name: '排序', exact: true });
  const batchDateHeader = batchDialog.getByRole('columnheader', { name: '交易日期', exact: true });
  const batchAmountHeader = batchDialog.getByRole('columnheader', { name: '原币金额', exact: true });
  const batchRows = batchDialog.locator('.recovery-batch-row');
  const batchFields = batchDialog.locator('.recovery-transaction-fields');
  const batchToggle = (description) => batchDialog.getByRole('button', { name: description, exact: true });
  const expandPage = batchDialog.getByRole('button', { name: '展开本页全部', exact: true });
  const collapsePage = batchDialog.getByRole('button', { name: '收起本页全部', exact: true });
  const batchResults = batchDialog.locator('p[aria-live]');
  const batchRow = (description, day, amount) => batchRows
    .filter({ has: page.getByRole('cell', { name: description, exact: true }) })
    .filter({ has: page.getByRole('cell', { name: day, exact: true }) })
    .filter({ has: page.getByRole('cell', { name: amount, exact: true }) });
  const backToHistory = batchDialog.getByRole('button', { name: '返回批量取消历史', exact: true });
  const expectBatchHistory = async (undo, redo) => {
    const history = batchHistory();
    await expect(history).toHaveJSProperty('open', true);
    await expect(history.locator('summary'))
      .toContainText(`可撤销 ${undo.length} 批 · 可重做 ${redo.length} 批`);
    for (const [name, batches] of [['可撤销', undo], ['可重做', redo]]) {
      const list = history.getByRole('list', { name, exact: true });
      if (batches.length) await expect(list.getByRole('listitem')).toHaveText(batches);
      else await expect(list).toHaveCount(0);
    }
  };
  await button('修改交易 2').click();
  await choose('SYNTHETIC KEEP ORIGINAL CLASSIFICATION').check();
  await search.fill('transaction');
  await expect(searchResults).toHaveText('搜索结果 29 笔交易');
  await expect(hiddenSelected(1)).toBeVisible();
  await hiddenSelected(1).click();
  await expect(returnToResults).toBeFocused();
  await hiddenChoice('SYNTHETIC KEEP ORIGINAL CLASSIFICATION').click();
  await expect(hiddenReview).toContainText('当前没有筛选隐藏的已勾选交易。');
  await expect(pending()).toHaveText('待恢复 0 笔交易');
  await expect(undoHiddenClear()).toHaveCount(0);
  const historySummary = () => batchHistory().locator('summary');
  await expect(historySummary()).toContainText('可撤销 0 批 · 可重做 0 批');
  await historySummary().click();
  await expectBatchHistory([], []);
  await expect(batchHistory()).toContainText('暂无批量取消记录。');
  await returnToResults.click();
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('transaction');
  await clearSearch.click();
  await choose('SYNTHETIC KEEP ORIGINAL CLASSIFICATION').check();
  await search.fill('transaction');
  await expect(clearResults).toBeDisabled();
  await selectResults.click();
  await expect(pending()).toHaveText('待恢复 30 笔交易');
  await expect(selectResults).toBeDisabled();
  await expect(choose('SYNTHETIC BACKUP TRANSACTION')).toBeChecked();

  await search.fill('transaction 26');
  await hiddenSelected(29).click();
  await clearAllHidden.click();
  await expect(pending()).toHaveText('待恢复 1 笔交易');
  const undoAllBatch = historyBatch('可撤销', allBatch(29));
  await undoAllBatch.click();
  await expect(batchDialog).toBeVisible();
  await expect(batchSort).toHaveValue('original');
  await expect(batchDialog.getByRole('checkbox')).toHaveCount(0);
  await expect(expandPage).toBeEnabled();
  await expect(collapsePage).toBeDisabled();
  await expect(batchDialog.getByRole('columnheader')).toHaveText(['变更类型', '商户与描述', '交易日期', '原币金额']);
  await expect(batchPager).toContainText('第 1–25 笔，共 29 笔');
  await expect(batchRow(firstAdded, previousDate, '+23.45 CNY')).toBeVisible();
  await expect(batchRow('SYNTHETIC DRAFT TRANSACTION 2', previousDate, '+23.46 HKD')).toBeVisible();
  await batchToggle(firstAdded).press('Enter');
  await expect(batchToggle(firstAdded)).toHaveAttribute('aria-expanded', 'true');
  await expect(batchFields.getByRole('columnheader')).toHaveText(['字段', '恢复草稿']);
  await expect(batchFields.getByRole('row', { name: '金额 23.45' })).toBeVisible();
  await expect(batchFields.getByRole('row', { name: /文件来源.*recovery-draft.csv.*CSV 第 2 行/ })).toBeVisible();
  await expect(batchRows).toHaveCount(25);
  await nextBatchPage.click();
  await expect(batchFields).toHaveCount(0);
  await expect(collapsePage).toBeDisabled();
  await expect(expandPage).toBeEnabled();
  await expect(batchPager).toContainText('第 26–29 笔，共 29 笔');
  await expect(batchRow('SYNTHETIC BACKUP TRANSACTION', date, '+12.34 HKD')).toBeVisible();
  await expect(batchRow('SYNTHETIC REMOVED TRANSACTION', date, '−15.00 HKD')).toBeVisible();
  await expect(batchRow(firstAdded, previousDate, '+23.45 CNY')).toHaveCount(0);
  const changedToggle = batchToggle('SYNTHETIC BACKUP TRANSACTION');
  const deletedToggle = batchToggle('SYNTHETIC REMOVED TRANSACTION');
  await changedToggle.click();
  await expect(batchFields.getByRole('columnheader')).toHaveText(['字段', '正式账本', '恢复草稿']);
  await expect(batchFields.getByRole('row', { name: '分类 消费 费用 / 利息' })).toBeVisible();
  await expect(batchFields.getByRole('row', { name: '支付渠道 待确认渠道 Apple Pay' })).toBeVisible();
  await expect(batchFields.getByRole('rowheader', { name: '金额' })).toHaveCount(0);
  await deletedToggle.click();
  await expect(changedToggle).toHaveAttribute('aria-expanded', 'true');
  await expect(batchFields).toHaveCount(2);
  await expect(batchFields.last().getByRole('columnheader')).toHaveText(['字段', '正式账本']);
  await expect(batchFields.getByRole('row', { name: /文件来源.*removed-synthetic.csv.*CSV 第 2 行/ })).toBeVisible();
  await expect(expandPage).toBeEnabled();
  await expect(collapsePage).toBeEnabled();
  await expandPage.press('Enter');
  await expect(expandPage).toBeDisabled();
  await expect(batchRows.getByRole('button', { expanded: true })).toHaveCount(4);
  await expect(batchFields).toHaveCount(4);
  await expect(batchFields.getByRole('row', { name: '分类 消费 费用 / 利息' })).toHaveCount(2);
  await expect(batchFields.getByRole('columnheader', { name: '正式账本' })).toHaveCount(4);
  await expect(batchFields.getByRole('columnheader', { name: '恢复草稿' })).toHaveCount(2);
  await expect(batchPager).toContainText('第 26–29 笔，共 29 笔');
  await previousBatchPage.click();
  await expect(batchFields).toHaveCount(1);
  await expect(batchToggle(firstAdded)).toHaveAttribute('aria-expanded', 'true');
  await expect(batchFields.getByRole('row', { name: /文件来源.*CSV 第 2 行/ })).toBeVisible();
  await nextBatchPage.click();
  await expect(batchFields).toHaveCount(4);
  await expect(expandPage).toBeDisabled();
  await deletedToggle.click();
  await expect(batchFields).toHaveCount(3);
  await expect(changedToggle).toHaveAttribute('aria-expanded', 'true');
  await expect(expandPage).toBeEnabled();
  await collapsePage.click();
  await expect(batchFields).toHaveCount(0);
  await expect(batchRows.getByRole('button', { expanded: false })).toHaveCount(4);
  await expect(collapsePage).toBeDisabled();
  await expect(batchPager).toContainText('第 26–29 笔，共 29 笔');
  await previousBatchPage.click();
  await expect(batchToggle(firstAdded)).toHaveAttribute('aria-expanded', 'true');
  await nextBatchPage.click();
  await expect(batchFields).toHaveCount(0);
  await expandPage.click();
  await expectBatchTypeCounts(25, 2, 2);
  await batchChangeType.selectOption({ label: '删除 · 2 笔' });
  await expect(batchFields).toHaveCount(2);
  await expect(expandPage).toBeDisabled();
  await expect(batchResults).toHaveText('筛选结果 2 笔交易');
  await expectBatchTypeCounts(25, 2, 2);
  await expect(batchPager).toContainText('第 1–2 笔，共 2 笔');
  await expect(batchRows.locator('td:first-child')).toHaveText(['删除', '删除']);
  await batchSearch.fill('removed');
  await expect(batchResults).toHaveText('筛选结果 1 笔交易');
  await expectBatchTypeCounts(0, 0, 1);
  await expect(batchRow('SYNTHETIC REMOVED TRANSACTION', date, '−15.00 HKD')).toBeVisible();
  await expect(deletedToggle).toHaveAttribute('aria-expanded', 'true');
  await collapsePage.click();
  await expect(collapsePage).toBeDisabled();
  await batchChangeType.selectOption({ label: '修改 · 0 笔' });
  await expect(batchResults).toHaveText('筛选结果 0 笔交易');
  await expect(expandPage).toBeDisabled();
  await expect(collapsePage).toBeDisabled();
  await expectBatchTypeCounts(0, 0, 1);
  await clearBatchSearch.click();
  await expect(batchResults).toHaveText('筛选结果 2 笔交易');
  await expectBatchTypeCounts(25, 2, 2);
  await expect(batchRows.locator('td:first-child')).toHaveText(['修改', '修改']);
  await expect(batchFields.getByRole('row', { name: '分类 消费 费用 / 利息' })).toHaveCount(2);
  await batchChangeType.selectOption({ label: '新增 · 25 笔' });
  await expect(batchResults).toHaveText('筛选结果 25 笔交易');
  await expect(batchRows.getByRole('cell', { name: '新增', exact: true })).toHaveCount(25);
  await clearAllBatchFilters.click();
  await expect(batchChangeType).toHaveValue('');
  await expect(batchResults).toHaveText('29 笔交易');
  await expectBatchTypeCounts(25, 2, 2);
  await expect(batchPager).toContainText('第 1–25 笔，共 29 笔');
  await expect(batchToggle(firstAdded)).toHaveAttribute('aria-expanded', 'true');
  await nextBatchPage.click();
  await expect(batchFields).toHaveCount(3);
  await expect(deletedToggle).toHaveAttribute('aria-expanded', 'false');
  await expect(batchToggle('SYNTHETIC KEPT TRANSACTION')).toHaveAttribute('aria-expanded', 'true');
  await expect(changedToggle).toHaveAttribute('aria-expanded', 'true');
  await batchSearch.fill('  tRaNsAcTiOn  ');
  await expect(batchDialog.getByText('搜索结果 28 笔交易', { exact: true })).toBeVisible();
  await expect(batchPager).toContainText('第 1–25 笔，共 28 笔');
  await nextBatchPage.click();
  await expect(batchPager).toContainText('第 26–28 笔，共 28 笔');
  await expect(batchSearch).toHaveValue('  tRaNsAcTiOn  ');
  await expect(batchRow('SYNTHETIC REMOVED TRANSACTION', date, '−15.00 HKD')).toBeVisible();
  await batchFrom.fill(previousDate);
  await expect(batchResults).toHaveText('筛选结果 28 笔交易');
  await expect(batchPager).toContainText('第 1–25 笔，共 28 笔');
  await nextBatchPage.click();
  await expect(batchPager).toContainText('第 26–28 笔，共 28 笔');
  await expect(batchFrom).toHaveValue(previousDate);
  await clearBatchDates.click();
  await expect(batchFrom).toHaveValue('');
  await expect(batchPager).toContainText('第 1–25 笔，共 28 笔');
  await expect(batchSearch).toHaveValue('  tRaNsAcTiOn  ');

  await batchTo.fill(previousDate);
  await expect(batchResults).toHaveText('筛选结果 25 笔交易');
  await expectBatchTypeCounts(25, 0, 0);
  await expect(batchRow(firstAdded, previousDate, '+23.45 CNY')).toBeVisible();
  await expect(batchRow('SYNTHETIC REMOVED TRANSACTION', date, '−15.00 HKD')).toHaveCount(0);
  await batchFrom.fill(date);
  await expect(batchDialog.getByRole('alert')).toHaveText('起始日期不能晚于结束日期');
  await expect(batchFrom).toHaveAttribute('aria-invalid', 'true');
  await expect(batchResults).toHaveText('筛选结果 0 笔交易');
  await expectBatchTypeCounts(0, 0, 0);
  await batchTo.fill(date);
  await expect(batchDialog.getByRole('alert')).toHaveCount(0);
  await expect(batchResults).toHaveText('筛选结果 3 笔交易');
  await expect(batchRow('SYNTHETIC BACKUP TRANSACTION', date, '+12.34 HKD')).toBeVisible();
  await expect(batchRow('SYNTHETIC REMOVED TRANSACTION', date, '−15.00 HKD')).toBeVisible();
  await clearBatchSearch.click();
  await expect(batchFrom).toHaveValue(date);
  await expect(batchTo).toHaveValue(date);
  await expect(batchResults).toHaveText('筛选结果 4 笔交易');
  await clearBatchDates.click();
  await expect(batchTo).toHaveValue('');
  await expect(batchResults).toHaveText('29 笔交易');
  await expect(batchPager).toContainText('第 1–25 笔，共 29 笔');

  await batchSearch.fill('transaction');
  await batchFrom.fill(previousDate);
  await batchTo.fill(date);
  await nextBatchPage.click();
  await expect(batchPager).toContainText('第 26–28 笔，共 28 笔');
  await batchBank.selectOption('hsbc');
  await expect(batchResults).toHaveText('筛选结果 26 笔交易');
  await expectBatchTypeCounts(25, 1, 0);
  await expect(batchPager).toContainText('第 1–25 笔，共 26 笔');
  await expect(batchCard.getByRole('option', { name: '自定义卡片', exact: true })).toHaveCount(0);
  await nextBatchPage.click();
  await expect(batchRow('SYNTHETIC BACKUP TRANSACTION', date, '+12.34 HKD')).toBeVisible();
  await batchSort.selectOption({ label: '交易日期（降序）' });
  await expect(batchDateHeader).toHaveAttribute('aria-sort', 'descending');
  await expect(batchPager).toContainText('第 1–25 笔，共 26 笔');
  await expect(batchRows.first()).toHaveAccessibleName(`修改 SYNTHETIC BACKUP TRANSACTION ${date} +12.34 HKD`);
  await expect(batchRows.nth(1)).toHaveAccessibleName(`新增 ${firstAdded} ${previousDate} +23.45 CNY`);
  await expect(changedToggle).toHaveAttribute('aria-expanded', 'true');
  await expect(batchFields.getByRole('row', { name: '支付渠道 待确认渠道 Apple Pay' })).toBeVisible();
  await expect(batchFields).toHaveCount(2);
  await nextBatchPage.click();
  await batchSort.selectOption({ label: '交易日期（升序）' });
  await expect(batchDateHeader).toHaveAttribute('aria-sort', 'ascending');
  await expect(batchPager).toContainText('第 1–25 笔，共 26 笔');
  await expect(batchRows.first()).toHaveAccessibleName(`新增 ${firstAdded} ${previousDate} +23.45 CNY`);
  await expect(batchRows.nth(1)).toHaveAccessibleName(`新增 SYNTHETIC DRAFT TRANSACTION 2 ${previousDate} +23.46 HKD`);
  await expect(batchFields).toHaveCount(1);
  await expect(batchToggle(firstAdded)).toHaveAttribute('aria-expanded', 'true');
  await expect(batchToggle('SYNTHETIC DRAFT TRANSACTION 2')).toHaveAttribute('aria-expanded', 'false');
  await expect(batchSearch).toHaveValue('transaction');
  await expect(batchFrom).toHaveValue(previousDate);
  await expect(batchTo).toHaveValue(date);
  await expect(batchBank).toHaveValue('hsbc');
  await batchSort.selectOption({ label: '批次原顺序' });
  await nextBatchPage.click();
  await batchMin.fill('12.34');
  await expect(batchResults).toHaveText('筛选结果 26 笔交易');
  await expect(batchPager).toContainText('第 1–25 笔，共 26 笔');
  await nextBatchPage.click();
  await expect(batchPager).toContainText('第 26–26 笔，共 26 笔');
  await expect(batchRow('SYNTHETIC BACKUP TRANSACTION', date, '+12.34 HKD')).toBeVisible();
  await clearBatchAmounts.click();
  await expect(batchPager).toContainText('第 1–25 笔，共 26 笔');
  await expect(batchResults).toHaveText('筛选结果 26 笔交易');
  await expect(batchBank).toHaveValue('hsbc');

  await batchCard.selectOption({ label: 'HSBC Pulse' });
  await batchMin.fill('23.45');
  await batchMax.fill('23.46');
  await expect(batchResults).toHaveText('筛选结果 25 笔交易');
  await expectBatchTypeCounts(25, 0, 0);
  await expect(batchRow(firstAdded, previousDate, '+23.45 CNY')).toBeVisible();
  await expect(batchRow('SYNTHETIC DRAFT TRANSACTION 2', previousDate, '+23.46 HKD')).toBeVisible();
  await batchCurrency.selectOption('CNY');
  await expect(batchResults).toHaveText('筛选结果 1 笔交易');
  await expect(batchRow(firstAdded, previousDate, '+23.45 CNY')).toBeVisible();
  await batchCurrency.selectOption('HKD');
  await expect(batchResults).toHaveText('筛选结果 24 笔交易');
  await expectBatchTypeCounts(24, 0, 0);
  await batchMin.fill('23.46');
  await expect(batchResults).toHaveText('筛选结果 1 笔交易');
  await expectBatchTypeCounts(1, 0, 0);
  await expect(batchRow('SYNTHETIC DRAFT TRANSACTION 2', previousDate, '+23.46 HKD')).toBeVisible();
  await batchMax.fill('23.45');
  await expect(batchDialog.getByRole('alert')).toHaveText('最低金额不能高于最高金额。');
  await expect(batchResults).toHaveText('筛选结果 0 笔交易');
  await batchMin.fill('23.451');
  await expect(batchDialog.getByRole('alert')).toHaveText('金额须为非负数，最多两位小数。');
  await clearBatchAmounts.click();
  await expect(batchDialog.getByRole('alert')).toHaveCount(0);
  await expect(batchResults).toHaveText('筛选结果 25 笔交易');
  await expect(batchCurrency).toHaveValue('');
  await expect(batchMin).toHaveValue('');
  await expect(batchMax).toHaveValue('');
  await expect(batchCard.locator('option:checked')).toHaveText('HSBC Pulse');
  await expect(batchSearch).toHaveValue('transaction');
  await expect(batchFrom).toHaveValue(previousDate);
  await expect(batchTo).toHaveValue(date);

  await batchCard.selectOption('');
  await nextBatchPage.click();
  await clearBatchBankCard.click();
  await expect(batchPager).toContainText('第 1–25 笔，共 28 笔');
  await expect(batchSearch).toHaveValue('transaction');
  await expect(batchFrom).toHaveValue(previousDate);
  await expect(batchTo).toHaveValue(date);
  await batchCard.selectOption({ label: 'HSBC Pulse' });
  await expect(batchResults).toHaveText('筛选结果 25 笔交易');
  await batchCard.selectOption({ label: 'HSBC Red' });
  await expect(batchResults).toHaveText('筛选结果 0 笔交易');
  await batchCard.selectOption({ label: '卡片未记录' });
  await expect(batchResults).toHaveText('筛选结果 1 笔交易');
  await expect(batchRow('SYNTHETIC BACKUP TRANSACTION', date, '+12.34 HKD')).toBeVisible();
  await batchBank.selectOption('bochk');
  await expect(batchCard).toHaveValue('');
  await expect(batchCard.getByRole('option', { name: 'HSBC Pulse', exact: true })).toHaveCount(0);
  await batchCard.selectOption({ label: '自定义卡片' });
  await expect(batchResults).toHaveText('筛选结果 2 笔交易');
  await expect(batchRow('SYNTHETIC REMOVED TRANSACTION', date, '−15.00 HKD')).toBeVisible();
  await batchCurrency.selectOption('HKD');
  await batchMin.fill('15');
  await batchMax.fill('15.00');
  await expect(batchResults).toHaveText('筛选结果 1 笔交易');
  await expect(batchRow('SYNTHETIC REMOVED TRANSACTION', date, '−15.00 HKD')).toBeVisible();
  await clearBatchAmounts.click();
  await expect(batchResults).toHaveText('筛选结果 2 笔交易');
  await clearBatchBankCard.click();
  await expect(batchResults).toHaveText('筛选结果 28 笔交易');
  await clearBatchDates.click();

  await nextBatchPage.click();
  await expect(batchPager).toContainText('第 26–28 笔，共 28 笔');
  await clearAllBatchFilters.click();
  await expect(batchPager).toContainText('第 1–25 笔，共 29 笔');
  await expect(batchResults).toHaveText('29 笔交易');
  await expect(batchSearch).toHaveValue('');
  await expect(batchSearch).toBeFocused();
  await expect(clearAllBatchFilters).toBeDisabled();

  await batchCurrency.selectOption('HKD');
  await nextBatchPage.click();
  await batchSort.selectOption({ label: '原币金额（升序）' });
  await expect(batchAmountHeader).toHaveAttribute('aria-sort', 'ascending');
  await expect(batchPager).toContainText('第 1–25 笔，共 28 笔');
  await expect(batchRows.first()).toHaveAccessibleName(`删除 SYNTHETIC REMOVED TRANSACTION ${date} −15.00 HKD`);
  await expect(batchRows.nth(1)).toHaveAccessibleName(`修改 SYNTHETIC BACKUP TRANSACTION ${date} +12.34 HKD`);
  await nextBatchPage.click();
  await expect(batchRows.last()).toHaveAccessibleName(`修改 SYNTHETIC KEEP ORIGINAL CLASSIFICATION ${date} +30.00 HKD`);
  await batchSort.selectOption({ label: '原币金额（降序）' });
  await expect(batchAmountHeader).toHaveAttribute('aria-sort', 'descending');
  await expect(batchPager).toContainText('第 1–25 笔，共 28 笔');
  await expect(batchRows.first()).toHaveAccessibleName(`修改 SYNTHETIC KEEP ORIGINAL CLASSIFICATION ${date} +30.00 HKD`);
  await expect(batchRows.nth(1)).toHaveAccessibleName(`新增 SYNTHETIC DRAFT TRANSACTION 2 ${previousDate} +23.46 HKD`);
  await expect(batchCurrency).toHaveValue('HKD');
  await clearAllBatchFilters.click();
  await expect(batchResults).toHaveText('29 笔交易');
  await expect(batchSort).toHaveValue('amountDesc');
  await expect(batchRow(firstAdded, previousDate, '+23.45 CNY')).toBeVisible();
  await batchSort.selectOption({ label: '批次原顺序' });

  await batchSearch.fill('draft transaction 26');
  await expect(batchDialog.getByText('搜索结果 0 笔交易', { exact: true })).toBeVisible();
  await expect(batchDialog.getByText('未找到匹配的交易记录', { exact: true })).toBeVisible();
  await expect(batchDialog.getByRole('row')).toHaveCount(0);
  await expect(batchPager).toHaveCount(0);
  await clearBatchSearch.click();
  await expect(batchSearch).toHaveValue('');
  await expect(batchSearch).toBeFocused();
  await expect(batchPager).toContainText('第 1–25 笔，共 29 笔');
  await batchSearch.fill('backup');
  await expect(batchDialog.getByText('搜索结果 1 笔交易', { exact: true })).toBeVisible();
  await expect(batchRow('SYNTHETIC BACKUP TRANSACTION', date, '+12.34 HKD')).toBeVisible();
  await batchSort.selectOption({ label: '原币金额（降序）' });
  await batchSearch.fill('transaction');
  await expect(batchSort).toHaveValue('amountDesc');
  await nextBatchPage.click();
  await expect(batchPager).toContainText('第 26–28 笔，共 28 笔');
  await backToHistory.click();
  await expect(batchDialog).toHaveCount(0);
  await expect(undoAllBatch).toBeFocused();
  await expect(search).toHaveValue('transaction 26');
  await expect(choose(lastAdded)).toBeChecked();
  await expect(pending()).toHaveText('待恢复 1 笔交易');
  await undoAllBatch.click();
  await expect(batchSearch).toHaveValue('');
  await expect(batchSort).toHaveValue('amountDesc');
  await expect(batchAmountHeader).toHaveAttribute('aria-sort', 'descending');
  await expect(batchPager).toContainText('第 1–25 笔，共 29 笔');
  await expect(batchRows.first()).toHaveAccessibleName(`修改 SYNTHETIC KEEP ORIGINAL CLASSIFICATION ${date} +30.00 HKD`);
  await backToHistory.click();
  assert.deepEqual(await readFile(vaultFile), rotatedVault);
  await undoHiddenClear().click();
  await returnToResults.click();
  await search.fill('transaction');
  await dateFrom.fill(previousDate);
  await dateTo.fill(date);
  await button('新增交易 26').click();
  await nextPage.click();
  await expect(choose(lastAdded)).toBeChecked();
  await hiddenSelected(1).click();
  await expect(hiddenChoice('SYNTHETIC KEEP ORIGINAL CLASSIFICATION')).toBeChecked();
  await clearHiddenPage.click();
  await expect(pending()).toHaveText('待恢复 29 笔交易');
  await expect(returnToResults).toBeFocused();
  await expect(clearHiddenPage).toBeDisabled();
  await expectBatchHistory([pageBatch(1)], []);
  await returnToResults.click();
  await expect(search).toHaveValue('transaction');
  await expect(hiddenSelected(1)).toHaveCount(0);
  await expect(pager).toContainText('第 26–26 笔，共 26 笔');
  await expect(choose(lastAdded)).toBeChecked();
  await undoHiddenClear().click();
  await expect(undoHiddenClear()).toHaveCount(0);
  await expectBatchHistory([], [pageBatch(1)]);
  await bank.selectOption('hsbc');
  await card.selectOption({ label: 'HSBC Pulse' });
  await minimumAmount.fill('23.45');
  await maximumAmount.fill('23.46');
  await nextPage.click();
  const redoPageBatch = historyBatch('可重做', pageBatch(1));
  await redoPageBatch.click();
  await expect(batchSort).toHaveValue('amountDesc');
  await expect(batchRow('SYNTHETIC KEEP ORIGINAL CLASSIFICATION', date, '+30.00 HKD')).toBeVisible();
  await expect(batchPager).toContainText('第 1 / 1 页');
  await expect(batchPager).toContainText('第 1–1 笔，共 1 笔');
  await expect(batchPager.getByRole('spinbutton', { name: '跳到页码' })).toHaveCount(0);
  await batchSearch.fill('original');
  await expect(batchDialog.getByText('搜索结果 1 笔交易', { exact: true })).toBeVisible();
  await batchFrom.fill(previousDate);
  await batchTo.fill(previousDate);
  await expect(batchResults).toHaveText('筛选结果 0 笔交易');
  await batchTo.fill(date);
  await expect(batchResults).toHaveText('筛选结果 1 笔交易');
  await expect(batchBank.getByRole('option')).toHaveCount(2);
  await expect(batchCard.getByRole('option')).toHaveText(['全部卡片', 'HSBC Red']);
  await batchBank.selectOption('hsbc');
  await batchCard.selectOption({ label: 'HSBC Red' });
  await batchCurrency.selectOption('HKD');
  await batchMin.fill('30');
  await batchMax.fill('30.00');
  await batchSort.selectOption({ label: '交易日期（降序）' });
  await expect(batchResults).toHaveText('筛选结果 1 笔交易');
  await expect(batchDateHeader).toHaveAttribute('aria-sort', 'descending');
  await expect(batchSearch).toHaveValue('original');
  await expect(batchFrom).toHaveValue(previousDate);
  await expect(batchTo).toHaveValue(date);
  await expect(batchBank).toHaveValue('hsbc');
  await expect(batchCard.locator('option:checked')).toHaveText('HSBC Red');
  await expect(batchCurrency).toHaveValue('HKD');
  await expect(batchMin).toHaveValue('30');
  await expect(batchMax).toHaveValue('30.00');
  await expandPage.click();
  await expect(batchFields.getByRole('row', { name: '分类 消费 费用 / 利息' })).toBeVisible();
  await expect(expandPage).toBeDisabled();
  await collapsePage.click();
  await expect(batchFields).toHaveCount(0);
  await expect(batchSort).toHaveValue('dateDesc');
  await expect(batchSearch).toHaveValue('original');
  await expect(batchCard.locator('option:checked')).toHaveText('HSBC Red');
  await expect(batchMax).toHaveValue('30.00');
  await batchMax.fill('29.99');
  await expect(batchResults).toHaveText('筛选结果 0 笔交易');
  await expect(batchSort).toHaveValue('dateDesc');
  await expect(batchDialog.getByRole('alert')).toHaveText('最低金额不能高于最高金额。');
  await clearAllBatchFilters.click();
  for (const field of [batchSearch, batchFrom, batchTo, batchBank, batchCard, batchCurrency, batchMin, batchMax]) {
    await expect(field).toHaveValue('');
  }
  await expect(batchDialog.getByRole('alert')).toHaveCount(0);
  await expect(batchResults).toHaveText('1 笔交易');
  await expect(batchSort).toHaveValue('dateDesc');
  await expect(batchSearch).toBeFocused();
  await expect(clearAllBatchFilters).toBeDisabled();
  await batchToggle('SYNTHETIC KEEP ORIGINAL CLASSIFICATION').click();
  await expect(batchFields.getByRole('row', { name: '分类 消费 费用 / 利息' })).toBeVisible();
  await expect(batchDialog.getByRole('checkbox')).toHaveCount(0);
  assert.deepEqual(await readFile(vaultFile), rotatedVault);
  await backToHistory.focus();
  await page.keyboard.press('Escape');
  await expect(batchDialog).toHaveCount(0);
  await expect(redoPageBatch).toBeFocused();
  await expect(preview()).toBeVisible();
  await expect(hiddenSelected(4)).toBeVisible();
  await expect(pending()).toHaveText('待恢复 30 笔交易');
  await expect(search).toHaveValue('transaction');
  await expect(dateFrom).toHaveValue(previousDate);
  await expect(dateTo).toHaveValue(date);
  await expect(bank).toHaveValue('hsbc');
  await expect(card.locator('option:checked')).toHaveText('HSBC Pulse');
  await expect(currency).toHaveValue('');
  await expect(minimumAmount).toHaveValue('23.45');
  await expect(maximumAmount).toHaveValue('23.46');
  await expect(pager).toContainText('第 26–26 笔，共 26 笔');
  await expect(choose(lastAdded)).toBeChecked();
  await redoHiddenClear().click();
  await expect(redoHiddenClear()).toHaveCount(0);
  await expectBatchHistory([pageBatch(1)], []);
  await expect(hiddenSelected(3)).toBeVisible();
  await expect(pending()).toHaveText('待恢复 29 笔交易');
  await expect(search).toHaveValue('transaction');
  await expect(pager).toContainText('第 26–26 笔，共 26 笔');
  await expect(choose(lastAdded)).toBeChecked();
  await undoHiddenClear().click();
  await expect(pending()).toHaveText('待恢复 30 笔交易');
  await resetFilters.click();
  await search.fill('no matching transaction description');
  await hiddenSelected(30).click();
  const hiddenPager = hiddenReview.getByRole('navigation', { name: '隐藏交易分页' });
  await expect(hiddenPager).toContainText('第 1–25 笔，共 30 笔');
  await hiddenPager.getByRole('button', { name: '下一页' }).click();
  await expect(hiddenPager).toContainText('第 26–30 笔，共 30 笔');
  await expectBatchHistory([], [pageBatch(1)]);
  await hiddenChoice('SYNTHETIC KEPT TRANSACTION').click();
  await expect(hiddenChoice('SYNTHETIC KEPT TRANSACTION')).toHaveCount(0);
  await expect(hiddenSelected(29)).toBeVisible();
  await expect(pending()).toHaveText('待恢复 29 笔交易');
  await returnToResults.click();
  await expect(search).toHaveValue('no matching transaction description');
  await search.fill('transaction 26');
  await hiddenSelected(28).click();
  await hiddenPager.getByRole('button', { name: '下一页' }).click();
  await expect(hiddenPager).toContainText('第 26–28 笔，共 28 笔');
  await clearHiddenPage.click();
  await expect(redoHiddenClear()).toHaveCount(0);
  await expectBatchHistory([pageBatch(3)], []);
  await expect(hiddenSelected(25)).toBeVisible();
  await expect(pending()).toHaveText('待恢复 26 笔交易');
  await expect(hiddenPager).toHaveCount(0);
  await expect(hiddenChoice(firstAdded)).toBeChecked();
  await hiddenReview.getByRole('button', { name: '撤销批量取消', exact: true }).click();
  await expect(hiddenSelected(28)).toBeVisible();
  await expect(pending()).toHaveText('待恢复 29 笔交易');
  await expect(hiddenPager).toContainText('第 1–25 笔，共 28 笔');
  await hiddenPager.getByRole('button', { name: '下一页' }).click();
  await expect(hiddenChoice('SYNTHETIC BACKUP TRANSACTION')).toBeChecked();
  await expect(hiddenChoice('SYNTHETIC REMOVED TRANSACTION')).toBeChecked();
  await expect(hiddenChoice('SYNTHETIC KEPT TRANSACTION')).toHaveCount(0);

  // Cancel two batches, then undo and redo them in order after changing filters.
  await clearHiddenPage.click();
  await expect(redoHiddenClear()).toHaveCount(0);
  await clearAllHidden.click();
  await expectBatchHistory([allBatch(25), pageBatch(3)], []);
  await expect(hiddenReview.getByRole('checkbox')).toHaveCount(0);
  await expect(hiddenSelected(25)).toHaveCount(0);
  await expect(pending()).toHaveText('待恢复 1 笔交易');
  await expect(clearAllHidden).toBeDisabled();
  await returnToResults.click();
  await expect(search).toHaveValue('transaction 26');
  await expect(choose(lastAdded)).toBeChecked();
  await choose(lastAdded).uncheck();
  await search.fill('synthetic draft transaction');
  await choose(firstAdded).check();
  await nextPage.click();
  await expectBatchHistory([allBatch(25), pageBatch(3)], []);
  await expect(pending()).toHaveText('待恢复 1 笔交易');
  await undoHiddenClear().click();
  await expect(pending()).toHaveText('待恢复 25 笔交易');
  await expect(hiddenSelected(3)).toHaveCount(0);
  await expect(undoHiddenClear()).toBeVisible();
  await expect(redoHiddenClear()).toBeVisible();
  await expectBatchHistory([pageBatch(3)], [allBatch(24)]);
  await historyBatch('可重做', allBatch(24)).click();
  await expect(batchSort).toHaveValue('dateDesc');
  await expect(batchDialog.getByRole('row')).toHaveCount(25);
  await expect(batchRow(firstAdded, previousDate, '+23.45 CNY')).toHaveCount(0);
  await expect(batchRow('SYNTHETIC DRAFT TRANSACTION 2', previousDate, '+23.46 HKD')).toBeVisible();
  await backToHistory.click();
  await expect(pager).toContainText('第 26–26 笔，共 26 笔');
  await expect(choose(lastAdded)).not.toBeChecked();
  await expect(pending()).toHaveText('待恢复 25 笔交易');
  await undoHiddenClear().click();
  await expect(undoHiddenClear()).toHaveCount(0);
  await expectBatchHistory([], [pageBatch(3), allBatch(24)]);
  await expect(hiddenSelected(3)).toBeVisible();
  await expect(pending()).toHaveText('待恢复 28 笔交易');
  await expect(search).toHaveValue('synthetic draft transaction');
  await expect(pager).toContainText('第 26–26 笔，共 26 笔');
  await expect(choose(lastAdded)).not.toBeChecked();
  await choose(lastAdded).check();
  await previousPage.click();
  const secondAdded = choose('SYNTHETIC DRAFT TRANSACTION 2');
  await secondAdded.uncheck();
  await nextPage.click();
  await redoHiddenClear().click();
  await expectBatchHistory([pageBatch(3)], [allBatch(24)]);
  await expect(hiddenSelected(3)).toHaveCount(0);
  await expect(pending()).toHaveText('待恢复 25 笔交易');
  await expect(pager).toContainText('第 26–26 笔，共 26 笔');
  await expect(choose(lastAdded)).toBeChecked();
  await expect(redoHiddenClear()).toBeVisible();
  await redoHiddenClear().click();
  await expect(redoHiddenClear()).toHaveCount(0);
  await expectBatchHistory([allBatch(23), pageBatch(3)], []);
  await expect(pending()).toHaveText('待恢复 2 笔交易');
  await expect(search).toHaveValue('synthetic draft transaction');
  await expect(pager).toContainText('第 26–26 笔，共 26 笔');
  await expect(choose(lastAdded)).toBeChecked();
  await previousPage.click();
  await expect(choose(firstAdded)).toBeChecked();
  await expect(choose('SYNTHETIC DRAFT TRANSACTION 3')).not.toBeChecked();
  await search.fill('transaction 26');
  await expect(hiddenSelected(1)).toBeVisible();
  await undoHiddenClear().click();
  await expect(hiddenSelected(24)).toBeVisible();
  await expect(pending()).toHaveText('待恢复 25 笔交易');
  await expect(search).toHaveValue('transaction 26');

  // A new clear removes future redos while keeping earlier clears available to undo.
  await hiddenSelected(24).click();
  await clearAllHidden.click();
  await expect(redoHiddenClear()).toHaveCount(0);
  await expectBatchHistory([allBatch(24), pageBatch(3)], []);
  await expect(hiddenSelected(24)).toHaveCount(0);
  await expect(pending()).toHaveText('待恢复 1 笔交易');
  await undoHiddenClear().click();
  await expect(hiddenSelected(24)).toBeVisible();
  await expect(pending()).toHaveText('待恢复 25 笔交易');
  await undoHiddenClear().click();
  await expect(hiddenSelected(27)).toBeVisible();
  await expect(pending()).toHaveText('待恢复 28 笔交易');
  await expect(undoHiddenClear()).toHaveCount(0);
  await expect(search).toHaveValue('transaction 26');
  await returnToResults.click();
  await search.fill('synthetic draft transaction');
  await expect(secondAdded).not.toBeChecked();
  await resetFilters.click();
  await button('选中全部交易').click();
  await search.fill('transaction');
  await expect(pending()).toHaveText('待恢复 30 笔交易');
  await button('删除交易 2').click();
  await expect(choose('SYNTHETIC REMOVED TRANSACTION')).toBeChecked();
  await selectedOnly.check();
  await expect(selectResults).toHaveCount(0);
  await clearResults.click();
  await expect(pending()).toHaveText('待恢复 1 笔交易');
  await expect(searchResults).toHaveText('搜索结果 0 笔交易');
  await expect(hiddenSelected(1)).toBeVisible();
  await dateFrom.fill(previousDate);
  await dateTo.fill(date);
  await bank.selectOption('hsbc');
  await card.selectOption({ label: 'HSBC Red' });
  await currency.selectOption('HKD');
  await minimumAmount.fill('20');
  await maximumAmount.fill('50');
  await resetFilters.click();
  await expect(search).toBeFocused();
  for (const field of [search, dateFrom, dateTo, bank, card, currency, minimumAmount, maximumAmount])
    await expect(field).toHaveValue('');
  await expect(selectedOnly).not.toBeChecked();
  await expect(hiddenSelected(1)).toHaveCount(0);
  await expect(pending()).toHaveText('待恢复 1 笔交易');
  await button('修改交易 2').click();
  await expect(choose('SYNTHETIC KEEP ORIGINAL CLASSIFICATION')).toBeChecked();
  await choose('SYNTHETIC KEEP ORIGINAL CLASSIFICATION').uncheck();
  await button('修改交易 2').click();
  await selectGroup.click();
  await expect(pending()).toHaveText('待恢复 2 笔交易');
  await button('删除交易 2').click();
  await selectGroup.click();
  await expect(pending()).toHaveText('待恢复 4 笔交易');
  await button('新增交易 26').click();
  await selectedOnly.check();
  await expect(button('修改交易 2')).toHaveAttribute('aria-pressed', 'true');
  await expect(button('新增交易 0')).toBeVisible();
  await expect(choose('SYNTHETIC BACKUP TRANSACTION')).toBeChecked();
  await expect(pending()).toHaveText('待恢复 4 笔交易');
  await selectedOnly.uncheck();
  await button('新增交易 26').click();
  await nextPage.click();
  await selectPage.click();
  await expect(pending()).toHaveText('待恢复 5 笔交易');
  await expect(choose(lastAdded)).toBeChecked();
  await previousPage.click();
  await expect(choose(firstAdded)).not.toBeChecked();
  await selectPage.click();
  await expect(pending()).toHaveText('待恢复 30 笔交易');
  await expect(selectPage).toBeDisabled();
  await clearPage.click();
  await expect(pending()).toHaveText('待恢复 5 笔交易');
  await expect(clearPage).toBeDisabled();
  await nextPage.click();
  await expect(choose(lastAdded)).toBeChecked();
  await selectGroup.click();
  await expect(pending()).toHaveText('待恢复 30 笔交易');
  await clearGroup.click();
  await expect(pending()).toHaveText('待恢复 4 笔交易');
  await expect(choose(lastAdded)).not.toBeChecked();
  await button('修改交易 2').click();
  await expect(choose('SYNTHETIC BACKUP TRANSACTION')).toBeChecked();
  await clearGroup.click();
  await expect(pending()).toHaveText('待恢复 2 笔交易');
  await button('删除交易 2').click();
  await expect(choose('SYNTHETIC REMOVED TRANSACTION')).toBeChecked();
  await choose('SYNTHETIC REMOVED TRANSACTION').uncheck();
  await expect(pending()).toHaveText('待恢复 1 笔交易');
  await clearGroup.click();
  await expect(pending()).toHaveText('待恢复 0 笔交易');
  assert.deepEqual(await readFile(vaultFile), rotatedVault);
  await selectedOnly.check();
  await expect(changes.getByText('本组暂无已勾选交易。', { exact: true })).toBeVisible();
  await expect(pager).toHaveCount(0);
  await selectedOnly.uncheck();

  await button('新增交易 26').click();
  await selectGroup.click();
  await selectedOnly.check();
  await search.fill('synthetic draft transaction');
  await bank.selectOption('hsbc');
  await card.selectOption({ label: 'HSBC Pulse' });
  await minimumAmount.fill('23.45');
  await maximumAmount.fill('23.46');
  await dateTo.fill(previousDate);
  await expect(searchResults).toHaveText('筛选结果 25 笔交易');
  await expect(choose(lastAdded)).toHaveCount(0);
  await expect(changes.getByRole('button', { name: /^SYNTHETIC DRAFT TRANSACTION 1 / }))
    .toContainText(previousDate);
  await dateFrom.fill(date);
  await expect(changes.getByRole('alert')).toHaveText('起始日期不能晚于结束日期');
  await expect(searchResults).toHaveText('筛选结果 0 笔交易');
  await expect(pending()).toHaveText('待恢复 26 笔交易');
  await dateTo.fill(date);
  await expect(changes.getByRole('alert')).toHaveCount(0);
  await expect(searchResults).toHaveText('筛选结果 1 笔交易');
  await expect(choose(lastAdded)).toBeChecked();
  await dateFrom.fill(previousDate);
  await expect(searchResults).toHaveText('筛选结果 26 笔交易');
  await expect(pending()).toHaveText('待恢复 26 笔交易');
  await expect(pager).toContainText('第 1–25 笔，共 26 笔');
  await nextPage.click();
  await expect(pager).toContainText('第 26–26 笔，共 26 笔');
  await expect(choose(lastAdded)).toBeChecked();
  await card.selectOption({ label: 'HSBC Red' });
  await expect(searchResults).toHaveText('筛选结果 0 笔交易');
  await expect(pending()).toHaveText('待恢复 26 笔交易');
  await card.selectOption({ label: 'HSBC Pulse' });
  await expect(pager).toContainText('第 1–25 笔，共 26 笔');
  await expect(choose(firstAdded)).toBeChecked();
  await nextPage.click();
  await expect(choose(lastAdded)).toBeChecked();
  await currency.selectOption('CNY');
  await expect(searchResults).toHaveText('筛选结果 1 笔交易');
  await expect(pager).toHaveCount(0);
  await expect(choose(firstAdded)).toBeChecked();
  await minimumAmount.fill('23.46');
  await expect(searchResults).toHaveText('筛选结果 0 笔交易');
  await expect(pending()).toHaveText('待恢复 26 笔交易');
  await currency.selectOption('HKD');
  await expect(searchResults).toHaveText('筛选结果 1 笔交易');
  await expect(choose('SYNTHETIC DRAFT TRANSACTION 2')).toBeChecked();
  await minimumAmount.fill('23.451');
  await expect(changes.getByRole('alert')).toHaveText('金额须为非负数，最多两位小数。');
  await expect(searchResults).toHaveText('筛选结果 0 笔交易');
  await minimumAmount.fill('23.47');
  await expect(changes.getByRole('alert')).toHaveText('最低金额不能高于最高金额。');
  await expect(pending()).toHaveText('待恢复 26 笔交易');
  await clearAmounts.click();
  await expect(currency).toHaveValue('');
  await expect(minimumAmount).toHaveValue('');
  await expect(maximumAmount).toHaveValue('');
  await expect(changes.getByRole('alert')).toHaveCount(0);
  await expect(bank).toHaveValue('hsbc');
  await expect(dateFrom).toHaveValue(previousDate);
  await expect(search).toHaveValue('synthetic draft transaction');
  await expect(selectedOnly).toBeChecked();
  await expect(searchResults).toHaveText('筛选结果 26 笔交易');
  await expect(pager).toContainText('第 1–25 笔，共 26 笔');
  await expect(choose(firstAdded)).toBeChecked();
  await nextPage.click();
  await expect(choose(lastAdded)).toBeChecked();
  await clearBankCard.click();
  await expect(dateFrom).toHaveValue(previousDate);
  await expect(dateTo).toHaveValue(date);
  await expect(selectedOnly).toBeChecked();
  await expect(search).toHaveValue('synthetic draft transaction');
  await expect(searchResults).toHaveText('筛选结果 26 笔交易');
  await expect(pending()).toHaveText('待恢复 26 笔交易');
  await clearDates.click();
  await expect(dateFrom).toHaveValue('');
  await expect(dateTo).toHaveValue('');
  await expect(search).toHaveValue('synthetic draft transaction');
  await expect(selectedOnly).toBeChecked();
  await expect(searchResults).toHaveText('搜索结果 26 笔交易');
  await expect(pager).toContainText('第 1–25 笔，共 26 笔');
  await expect(choose(firstAdded)).toBeChecked();
  await nextPage.click();
  await expect(choose(lastAdded)).toBeChecked();
  await dateFrom.fill(previousDate);
  await expect(searchResults).toHaveText('筛选结果 26 笔交易');
  await nextPage.click();
  await choose(lastAdded).click();
  await expect(pending()).toHaveText('待恢复 25 笔交易');
  await expect(searchResults).toHaveText('筛选结果 25 笔交易');
  await expect(button('新增交易 25')).toBeVisible();
  await expect(pager).toHaveCount(0);
  await expect(choose(firstAdded)).toBeChecked();
  await expect(choose(lastAdded)).toHaveCount(0);
  await clearSearch.click();
  await expect(dateFrom).toHaveValue(previousDate);
  await expect(searchResults).toHaveText('筛选结果 25 笔交易');
  await clearDates.click();
  await selectedOnly.uncheck();
  await expect(pager).toContainText('第 1–25 笔，共 26 笔');
  await expect(choose(firstAdded)).toBeChecked();
  await nextPage.click();
  await expect(choose(lastAdded)).not.toBeChecked();
  await clearGroup.click();
  await expect(pending()).toHaveText('待恢复 0 笔交易');

  await button('新增交易 26').click();
  await expect(pager).toContainText('第 1–25 笔，共 26 笔');
  await choose(firstAdded).check();
  await expect(pending()).toHaveText('待恢复 1 笔交易');
  await expect(changes.getByRole('button', { name: /SYNTHETIC DRAFT TRANSACTION 26 / })).toHaveCount(0);
  await pager.getByRole('button', { name: '下一页' }).click();
  await expect(pager).toContainText('第 26–26 笔，共 26 笔');
  await selectPage.click();
  await expect(pending()).toHaveText('待恢复 2 笔交易');
  await search.fill('  synthetic draft transaction  ');
  await expect(searchResults).toHaveText('搜索结果 26 笔交易');
  await expect(pager).toContainText('第 1–25 笔，共 26 笔');
  await expect(choose(firstAdded)).toBeChecked();
  await nextPage.click();
  await expect(choose(lastAdded)).toBeChecked();
  await search.fill('transaction 26');
  await expect(searchResults).toHaveText('搜索结果 1 笔交易');
  await expect(pager).toHaveCount(0);
  await clearGroup.click();
  await expect(pending()).toHaveText('待恢复 1 笔交易');
  await expect(choose(lastAdded)).not.toBeChecked();
  await selectGroup.click();
  await expect(pending()).toHaveText('待恢复 2 笔交易');
  await clearSearch.click();
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('');
  await expect(searchResults).toBeEmpty();
  await expect(pager).toContainText('第 1–25 笔，共 26 笔');
  await expect(choose(firstAdded)).toBeChecked();
  await nextPage.click();
  await expect(choose(lastAdded)).toBeChecked();
  await changes.getByRole('button', { name: /SYNTHETIC DRAFT TRANSACTION 26 / }).click();
  await expect(changes.getByRole('row', { name: '金额 23.45' })).toBeVisible();
  await expect(changes.getByRole('row', { name: /文件来源.*recovery-draft.csv.*CSV 第 27 行/ })).toBeVisible();
  await changes.getByRole('button', { name: '修改交易 2' }).click();
  await choose('SYNTHETIC BACKUP TRANSACTION').check();
  await expect(pending()).toHaveText('待恢复 3 笔交易');
  await changes.getByRole('button', { name: /SYNTHETIC BACKUP TRANSACTION/ }).click();
  await expect(changes.getByRole('columnheader', { name: '正式账本' })).toBeVisible();
  await expect(changes.getByRole('columnheader', { name: '恢复草稿' })).toBeVisible();
  await expect(changes.getByRole('row', { name: '分类 消费 费用 / 利息' })).toBeVisible();
  await expect(changes.getByRole('row', { name: '支付渠道 待确认渠道 Apple Pay' })).toBeVisible();
  await expect(changes.getByRole('rowheader', { name: '金额' })).toHaveCount(0);
  await changes.getByRole('button', { name: '删除交易 2' }).click();
  await choose('SYNTHETIC REMOVED TRANSACTION').check();
  await expect(pending()).toHaveText('待恢复 4 笔交易');
  await changes.getByRole('button', { name: /SYNTHETIC REMOVED TRANSACTION/ }).click();
  await expect(changes.getByRole('row', { name: '金额 15.00' })).toBeVisible();
  await expect(changes.getByRole('columnheader', { name: '恢复草稿' })).toHaveCount(0);
  await changes.getByRole('button', { name: '新增交易 26' }).click();
  await selectedOnly.check();
  await expect(button('新增交易 2')).toHaveAttribute('aria-pressed', 'true');
  await expect(choose(firstAdded)).toBeChecked();
  await expect(choose(lastAdded)).toBeChecked();
  await expect(choose('SYNTHETIC DRAFT TRANSACTION 2')).toHaveCount(0);
  await search.fill('not matching any transaction');
  await expect(searchResults).toHaveText('搜索结果 0 笔交易');
  await expect(changes.getByRole('checkbox')).toHaveCount(0);
  await expect(pending()).toHaveText('待恢复 4 笔交易');
  await search.fill('synthetic');
  await expect(searchResults).toHaveText('搜索结果 4 笔交易');
  await choose(firstAdded).click();
  await expect(pending()).toHaveText('待恢复 3 笔交易');
  await expect(searchResults).toHaveText('搜索结果 3 笔交易');
  await expect(choose(firstAdded)).toHaveCount(0);
  await button('修改交易 1').click();
  await expect(choose('SYNTHETIC BACKUP TRANSACTION')).toBeChecked();
  await expect(choose('SYNTHETIC KEEP ORIGINAL CLASSIFICATION')).toHaveCount(0);
  await button('删除交易 1').click();
  await expect(choose('SYNTHETIC REMOVED TRANSACTION')).toBeChecked();
  await button('新增交易 1').click();
  await expect(choose(lastAdded)).toBeChecked();
  await search.fill('removed transaction');
  await dateFrom.fill(date);
  await dateTo.fill(date);
  await bank.selectOption('bochk');
  await card.selectOption({ label: '自定义卡片' });
  await currency.selectOption('HKD');
  await minimumAmount.fill('15');
  await maximumAmount.fill('15.00');
  await expect(searchResults).toHaveText('筛选结果 1 笔交易');
  await expect(button('删除交易 1')).toHaveAttribute('aria-pressed', 'true');
  await expect(choose('SYNTHETIC REMOVED TRANSACTION')).toBeChecked();
  await expect(pending()).toHaveText('待恢复 3 笔交易');
  await expect(hiddenSelected(2)).toBeVisible();
  await hiddenSelected(2).click();
  await hiddenReview.getByRole('button', { name: /修改 · SYNTHETIC BACKUP TRANSACTION/ }).click();
  await expect(hiddenReview.getByRole('row', { name: '分类 消费 费用 / 利息' })).toBeVisible();
  await hiddenChoice('SYNTHETIC BACKUP TRANSACTION').click();
  await expect(hiddenChoice(lastAdded)).toBeChecked();
  await expect(hiddenSelected(1)).toBeVisible();
  await expect(pending()).toHaveText('待恢复 2 笔交易');
  await clearAllHidden.click();
  await expect(hiddenSelected(1)).toHaveCount(0);
  await expect(pending()).toHaveText('待恢复 1 笔交易');
  await returnToResults.click();
  await expect(hiddenReview).toHaveCount(0);
  await expect(search).toHaveValue('removed transaction');
  await expect(dateFrom).toHaveValue(date);
  await expect(dateTo).toHaveValue(date);
  await expect(bank).toHaveValue('bochk');
  await expect(card.locator('option:checked')).toHaveText('自定义卡片');
  await expect(currency).toHaveValue('HKD');
  await expect(minimumAmount).toHaveValue('15');
  await expect(maximumAmount).toHaveValue('15.00');
  await expect(selectedOnly).toBeChecked();
  await expect(searchResults).toHaveText('筛选结果 1 笔交易');
  await expect(choose('SYNTHETIC REMOVED TRANSACTION')).toBeChecked();
  assert.deepEqual(await readFile(vaultFile), rotatedVault);
  const draftFile = draftFileFor(rotatedVault);
  const originalDraftBytes = await readFile(draftFile);
  await app.evaluate((_, file) => {
    const fs = process.getBuiltinModule('node:fs/promises');
    const rename = fs.rename;
    fs.rename = async (from, to) => {
      if (to !== file) return rename(from, to);
      fs.rename = rename;
      throw new Error('synthetic selection checkpoint failure');
    };
  }, draftFile);
  await button('恢复草稿').click();
  await expect(preview().getByRole('alert')).toContainText('synthetic selection checkpoint failure');
  await expect(pending()).toHaveText('待恢复 1 笔交易');
  assert.deepEqual(await readFile(draftFile), originalDraftBytes);
  assert.deepEqual(await readFile(vaultFile), rotatedVault);
  await button('恢复草稿').click();
  await expect(rateField()).toHaveValue('0.97');
  await expect(page.locator('.campaign-form').getByLabel('活动名称')).toHaveValue('SYNTHETIC DRAFT FORM');
  await expect(page.locator('.transactions-section tbody')).not.toContainText('SYNTHETIC REMOVED TRANSACTION');
  await expect(page.locator('.transactions-section tbody')).toContainText('SYNTHETIC KEPT TRANSACTION');
  await expect(page.locator('.transactions-section tbody')).not.toContainText(lastAdded);
  const selectedSnapshot = await decryptRecoveryDraft(
    parseBackup(await readFile(draftFileFor(rotatedVault), 'utf8')),
    nextPassword,
    basename(draftFileFor(rotatedVault), '.cardpulse'),
  );
  const filtered = selectedSnapshot.workspace;
  assert.deepEqual(filtered.transactions.map(({ description }) => description), [
    'SYNTHETIC BACKUP TRANSACTION',
    'SYNTHETIC KEEP ORIGINAL CLASSIFICATION',
    'SYNTHETIC KEPT TRANSACTION',
  ]);
  assert.equal(filtered.transactions[0].category, 'spend');
  assert.equal(filtered.transactions[1].category, 'spend');
  assert.deepEqual(filtered.statements.map(({ transactionCount, skippedTransactionCount }) => [
    transactionCount, skippedTransactionCount,
  ]), [[1, 1]]);
  assert.deepEqual(await readFile(vaultFile), rotatedVault);
  await forceQuit();

  app = await launch();
  page = await app.firstWindow();
  await unlock(nextPassword);
  await expect(preview()).toBeVisible();
  await expect(preview().getByRole('row', { name: '交易记录 0 0 1' })).toBeVisible();
  await button('丢弃草稿').click();
  await expect(workspaceStatus()).toContainText('已丢弃恢复草稿');
  assert.deepEqual(await readFile(vaultFile), rotatedVault);
  await assert.rejects(readFile(draftFileFor(rotatedVault)), { code: 'ENOENT' });
  await button('锁定保险库').click();
  await unlock(nextPassword);
  await expect(rateField()).toHaveValue('');
  await expect(preview()).toHaveCount(0);
  await expect(page.locator('.transactions-section tbody')).toContainText('SYNTHETIC REMOVED TRANSACTION');

  await reviewSavedTransaction();
  await waitForDraft();
  await forceQuit();
  app = await launch();
  page = await app.firstWindow();
  await unlock(nextPassword);
  await expect(pending()).toHaveText('待恢复 0 笔交易');
  await expect(button('恢复草稿')).toBeDisabled();
  await choose('SYNTHETIC BACKUP TRANSACTION').check();
  await expect(button('恢复草稿')).toBeEnabled();
  await button('丢弃草稿').click();
  assert.deepEqual(await readFile(vaultFile), rotatedVault);

  await applyRate('0.98');
  await reviewSavedTransaction();
  await reviewSavedTransaction('SYNTHETIC KEEP ORIGINAL CLASSIFICATION');
  await waitForDraft();
  await forceQuit();
  app = await launch();
  page = await app.firstWindow();
  await unlock(nextPassword);
  await expect(preview()).toContainText('参考汇率 未设置 → 0.98');
  await expect(undoHiddenClear()).toHaveCount(0);
  await expect(redoHiddenClear()).toHaveCount(0);
  await expect(batchHistory()).toHaveCount(0);
  await choose('SYNTHETIC BACKUP TRANSACTION').check();
  await choose('SYNTHETIC KEEP ORIGINAL CLASSIFICATION').check();
  const finalSearch = preview().getByRole('searchbox', { name: '按商户与描述搜索', exact: true });
  await finalSearch.fill('synthetic backup transaction');
  await hiddenSelected(1).click();
  await button('取消全部隐藏勾选').click();
  await expect(pending()).toHaveText('待恢复 1 笔交易');
  await button('返回筛选结果').click();
  await finalSearch.fill('keep original classification');
  await hiddenSelected(1).click();
  await button('取消本页勾选').click();
  await expect(pending()).toHaveText('待恢复 0 笔交易');
  await undoHiddenClear().click();
  await expect(hiddenSelected(1)).toBeVisible();
  await expect(pending()).toHaveText('待恢复 1 笔交易');
  await undoHiddenClear().click();
  await expect(pending()).toHaveText('待恢复 2 笔交易');
  await redoHiddenClear().click();
  await expect(hiddenSelected(1)).toBeVisible();
  await expect(pending()).toHaveText('待恢复 1 笔交易');
  await expect(choose('SYNTHETIC BACKUP TRANSACTION')).toBeChecked();
  await expect(choose('SYNTHETIC KEEP ORIGINAL CLASSIFICATION')).not.toBeChecked();
  await button('恢复草稿').click();
  assert.deepEqual(await readFile(vaultFile), rotatedVault);
  await submitSave(nextPassword);
  await expect(dialog()).toBeHidden();
  const finalVault = await readFile(vaultFile);
  const finalWorkspace = await readSaved(vaultFile, nextPassword);
  assert.equal(finalWorkspace.exchangeRate.rate, 0.98);
  const savedReview = finalWorkspace.transactions.find(({ id }) => id === 'backup-transaction');
  assert.equal(savedReview.category, 'fee');
  assert.equal(savedReview.channel.key, 'applePay');
  const skippedReview = finalWorkspace.transactions.find(
    ({ description }) => description === 'SYNTHETIC KEEP ORIGINAL CLASSIFICATION',
  );
  assert.equal(skippedReview.category, 'spend');
  assert.deepEqual(await readdir(draftDirectory), []);
  await forceQuit();
  app = await launch();
  page = await app.firstWindow();
  await unlock(nextPassword);
  await expect(rateField()).toHaveValue('0.98');
  await expect(preview()).toHaveCount(0);
  assert.deepEqual(await readFile(vaultFile), finalVault);

  await app.close();
  app = null;
  const damagedDraft = Buffer.from('synthetic damaged recovery draft');
  await writeFile(draftFileFor(finalVault), damagedDraft);
  app = await launch();
  page = await app.firstWindow();
  await unlock(nextPassword);
  await expect(preview()).toContainText('无法读取恢复草稿');
  await button('保留文件并继续').click();
  await expect(rateField()).toHaveValue('0.98');
  assert.deepEqual(await readFile(draftFileFor(finalVault)), damagedDraft);
  assert.deepEqual(await readFile(vaultFile), finalVault);
  console.log('PASS: encrypted workspace and form drafts, password rotation, preview, restore, and discard.');

  await app.close();
  app = null;
  const makePageTransactions = (prefix, count, currency) =>
    Array.from({ length: count }, (_, index) => {
      const number = index + 1;
      return {
        id: `synthetic-page-${prefix}-${number}`,
        description: `SYNTHETIC PAGE ${prefix} ${number}`,
        day: date,
        amount: number.toFixed(2),
        currency,
        direction: 'debit',
        bankId: 'hsbc',
        ruleId: 'hsbc_pulse',
      };
    });
  const draftSession = await createDraftSession(parseBackup(finalVault.toString()), nextPassword);
  const paginationDraft = await draftSession.encrypt({
    workspace: {
      ...finalWorkspace,
      transactions: [
        ...finalWorkspace.transactions,
        ...makePageTransactions('BATCH', 120, 'HKD'),
        ...makePageTransactions('OTHER', 1, 'CNY'),
        ...makePageTransactions('SECOND', 55, 'CNY'),
        ...makePageTransactions('PREVIEW', 27, 'CNY'),
      ],
    },
    rateDraft: null,
    campaignDraft: null,
  });
  await writeFile(draftFileFor(finalVault), serializeBackup(paginationDraft));
  app = await launch();
  page = await app.firstWindow();
  await unlock(nextPassword);
  const paginationPreview = preview();
  const paginationPreviewSearch = paginationPreview.getByRole('searchbox', { name: '按商户与描述搜索' });
  const paginationPreviewCurrency = paginationPreview.getByRole('combobox', { name: '币种', exact: true });
  const paginationPreviewPager = paginationPreview.getByRole('navigation', { name: '草稿交易分页' });
  const secondBatchQuery = 'SYNTHETIC PAGE SECOND';
  await button('选中全部交易').click();
  await paginationPreviewSearch.fill(secondBatchQuery);
  await button('取消筛选结果的勾选').click();
  await paginationPreviewSearch.fill('SYNTHETIC PAGE PREVIEW');
  await paginationPreviewCurrency.selectOption('CNY');
  await hiddenSelected(121).click();
  await button('取消全部隐藏勾选').click();
  await button('返回筛选结果').click();
  await paginationPreviewSearch.fill(secondBatchQuery);
  await button('全选筛选结果').click();
  await paginationPreviewSearch.fill('SYNTHETIC PAGE PREVIEW');
  await hiddenSelected(55).click();
  await button('取消全部隐藏勾选').click();
  await button('返回筛选结果').click();
  await paginationPreviewPager.getByRole('button', { name: '下一页', exact: true }).click();
  await choose('SYNTHETIC PAGE PREVIEW 27').uncheck();
  await expect(pending()).toHaveText('待恢复 26 笔交易');
  await batchHistory().locator('summary').click();
  const openLargeBatch = historyBatch('可撤销', allBatch(121));
  const openSecondBatch = historyBatch('可撤销', allBatch(55));
  await openLargeBatch.click();

  const largeBatch = page.getByRole('dialog', { name: '批次交易明细', exact: true });
  const largeBatchSearch = largeBatch.getByRole('searchbox', { name: '在批次中搜索商户与描述' });
  const largeBatchCurrency = largeBatch.getByRole('combobox', { name: '币种', exact: true });
  const largeBatchSort = largeBatch.getByRole('combobox', { name: '排序' });
  const largeBatchPager = largeBatch.getByRole('navigation', { name: '批次交易分页' });
  const pageSizeControl = largeBatchPager.getByRole('combobox', { name: '每页笔数' });
  const jump = largeBatchPager.getByRole('spinbutton', { name: '跳到页码' });
  const jumpButton = largeBatchPager.getByRole('button', { name: '跳转', exact: true });
  const largeBatchRows = largeBatch.locator('.recovery-batch-row');
  const largeBatchFields = largeBatch.locator('.recovery-transaction-fields');
  const expandLargePage = largeBatch.getByRole('button', { name: '展开本页全部', exact: true });
  const collapseLargePage = largeBatch.getByRole('button', { name: '收起本页全部', exact: true });
  await largeBatchSearch.fill('SYNTHETIC PAGE BATCH');
  await largeBatchCurrency.selectOption('HKD');
  await largeBatchSort.selectOption({ label: '原币金额（降序）' });
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(840, 640));
  await expect(largeBatchPager).toBeInViewport({ ratio: 1 });
  await expect(largeBatchRows.first()).toBeInViewport({ ratio: 1 });
  await expect(pageSizeControl.locator('option')).toHaveText(['25 笔', '50 笔', '100 笔']);
  await pageSizeControl.selectOption('25');
  await expect(pageSizeControl).toHaveValue('25');

  for (const [size, pageCount, retained] of [[25, 5, 0], [50, 3, 25], [100, 2, 50]]) {
    if (size !== 25) await pageSizeControl.selectOption(String(size));
    await expect(largeBatchPager).toContainText(`第 1 / ${pageCount} 页`);
    await expect(largeBatchPager).toContainText(`第 1–${size} 笔，共 120 笔`);
    await expect(largeBatchRows).toHaveCount(size);
    await expect(largeBatchRows.first()).toContainText('SYNTHETIC PAGE BATCH 120');
    await expect(largeBatchSearch).toHaveValue('SYNTHETIC PAGE BATCH');
    await expect(largeBatchCurrency).toHaveValue('HKD');
    await expect(largeBatchSort).toHaveValue('amountDesc');
    await expect(jump).toHaveValue('1');
    await expect(jump).toHaveAttribute('max', String(pageCount));
    await expect(largeBatchFields).toHaveCount(retained);
    await expandLargePage.click();
    await expect(largeBatchFields).toHaveCount(size);
    await expect(largeBatchRows.first()).toBeInViewport({ ratio: 1 });
    await expect(largeBatchFields.first().getByRole('row', { name: '金额 120.00' })).toBeInViewport({ ratio: 1 });
    await expect(largeBatchPager).toBeInViewport({ ratio: 1 });
    await jump.fill(String(pageCount));
    if (size === 25) await jump.press('Enter');
    else await jumpButton.click();
    await expect(largeBatchPager).toContainText(`第 ${pageCount} / ${pageCount} 页`);
    await expect(largeBatchPager).toContainText('第 101–120 笔，共 120 笔');
    await expect(largeBatchRows).toHaveCount(20);
    await expect(largeBatchFields).toHaveCount(0);
    await expect(collapseLargePage).toBeDisabled();
    await expect(largeBatchRows.first()).toContainText('SYNTHETIC PAGE BATCH 20');
    await expandLargePage.click();
    await expect(largeBatchFields).toHaveCount(20);
    await largeBatchFields.last().scrollIntoViewIfNeeded();
    await expect(collapseLargePage).toBeInViewport({ ratio: 1 });
    await expect(largeBatchPager).toBeInViewport({ ratio: 1 });
    await collapseLargePage.click();
    await expect(largeBatchFields).toHaveCount(0);
    await expect(largeBatchPager).toContainText('第 101–120 笔，共 120 笔');
    await expect(largeBatchSearch).toHaveValue('SYNTHETIC PAGE BATCH');
    await expect(largeBatchCurrency).toHaveValue('HKD');
    await expect(largeBatchSort).toHaveValue('amountDesc');
    await expect(pageSizeControl).toHaveValue(String(size));
    await expect(jump).toHaveValue(String(pageCount));
    await jump.fill('1');
    await jump.press('Enter');
    await expect(largeBatchFields).toHaveCount(size);
    await expect(expandLargePage).toBeDisabled();
    await jump.fill(String(pageCount));
    await jump.press('Enter');
    await expect(largeBatchFields).toHaveCount(0);
  }
  for (const invalid of ['0', '3', '1.5', '']) {
    await jump.fill(invalid);
    await jumpButton.click();
    assert.equal(await jump.evaluate((input) => input.validity.valid), false);
    await expect(largeBatchPager).toContainText('第 2 / 2 页');
    await expect(largeBatchPager).toContainText('第 101–120 笔，共 120 笔');
  }
  const closeBatch = largeBatch.getByRole('button', { name: '返回批量取消历史', exact: true });
  const largeBatchChangeType = largeBatch.getByRole('combobox', { name: '变更类型', exact: true });
  await largeBatchChangeType.selectOption({ label: '新增 · 120 笔' });
  await expect(largeBatchPager).toContainText('第 1–100 笔，共 120 笔');
  await expect(largeBatchFields).toHaveCount(100);
  await expect(pageSizeControl).toHaveValue('100');
  await expect(largeBatchSort).toHaveValue('amountDesc');
  await expect(largeBatchCurrency).toHaveValue('HKD');
  const nextLargeBatchPage = largeBatchPager.getByRole('button', { name: '下一页', exact: true });
  await nextLargeBatchPage.click();
  await largeBatch.getByLabel('最低金额', { exact: true }).fill('20.00');
  await expect(pageSizeControl).toHaveValue('100');
  await expect(largeBatchSort).toHaveValue('amountDesc');
  await expect(largeBatchPager).toContainText('第 1 / 2 页');
  await expect(largeBatchPager).toContainText('第 1–100 笔，共 101 笔');
  await expect(largeBatchFields).toHaveCount(100);
  await nextLargeBatchPage.click();
  await expect(largeBatchPager).toContainText('第 101–101 笔，共 101 笔');
  await largeBatch.getByRole('button', { name: '清空全部筛选', exact: true }).click();
  await expect(largeBatchChangeType).toHaveValue('');
  await expect(pageSizeControl).toHaveValue('100');
  await expect(largeBatchSort).toHaveValue('amountDesc');
  await expect(largeBatchPager).toContainText('第 1 / 2 页');
  await expect(largeBatchPager).toContainText('第 1–100 笔，共 121 笔');
  await expect(largeBatchFields).toHaveCount(100);
  await nextLargeBatchPage.click();
  await expect(largeBatchPager).toContainText('第 101–121 笔，共 121 笔');
  const lastToggle = largeBatchRows.last().getByRole('button');
  await lastToggle.click();
  await expect(lastToggle).toBeInViewport({ ratio: 1 });
  await expect(largeBatch.locator('.recovery-transaction-fields thead')).toBeInViewport({ ratio: 1 });
  await expect(largeBatch.getByRole('row', { name: '金额 1.00', exact: true })).toBeInViewport({ ratio: 1 });
  const stickyHeader = largeBatch.getByRole('columnheader', { name: '原币金额', exact: true });
  const headerBox = await stickyHeader.boundingBox();
  assert.ok(headerBox.y + headerBox.height <= (await lastToggle.boundingBox()).y);
  await expect(largeBatchPager).toBeInViewport({ ratio: 1 });
  await expect(largeBatchPager).toContainText('第 101–121 笔，共 121 笔');
  await expect(largeBatchSort).toHaveValue('amountDesc');
  await expect(pageSizeControl).toHaveValue('100');
  const batchBody = largeBatch.locator('.recovery-draft-body');
  assert.equal(await batchBody.evaluate((body) => body.scrollWidth <= body.clientWidth), true);
  await closeBatch.click();

  await openLargeBatch.click();
  await expect(largeBatchFields).toHaveCount(0);
  await expect(pageSizeControl).toHaveValue('100');
  await expect(largeBatchPager).toContainText('第 1 / 2 页');
  await expect(largeBatchPager).toContainText('第 1–100 笔，共 121 笔');
  await closeBatch.click();
  await openSecondBatch.click();
  await expect(pageSizeControl).toHaveValue('100');
  await expect(largeBatchPager).toContainText('第 1 / 1 页');
  await expect(largeBatchPager).toContainText('第 1–55 笔，共 55 笔');
  await expect(largeBatchSort).toHaveValue('amountDesc');
  await pageSizeControl.selectOption('50');
  await nextLargeBatchPage.click();
  await expect(largeBatchPager).toContainText('第 51–55 笔，共 55 笔');
  await closeBatch.focus();
  await page.keyboard.press('Escape');
  await expect(largeBatch).toBeHidden();
  await openLargeBatch.click();
  await expect(pageSizeControl).toHaveValue('50');
  await expect(largeBatchPager).toContainText('第 1 / 3 页');
  await expect(largeBatchPager).toContainText('第 1–50 笔，共 121 笔');
  await closeBatch.click();
  await expect(paginationPreviewSearch).toHaveValue('SYNTHETIC PAGE PREVIEW');
  await expect(paginationPreviewCurrency).toHaveValue('CNY');
  await expect(paginationPreviewPager).toContainText('第 26–27 笔，共 27 笔');
  await expect(choose('SYNTHETIC PAGE PREVIEW 26')).toBeChecked();
  await expect(choose('SYNTHETIC PAGE PREVIEW 27')).not.toBeChecked();
  await expect(pending()).toHaveText('待恢复 26 笔交易');
  await button('恢复草稿').click();
  await expect(paginationPreview).toBeHidden();
  assert.deepEqual(await readFile(vaultFile), finalVault);
  await submitSave(nextPassword);
  await expect(dialog()).toBeHidden();
  const savedPaginationWorkspace = await readSaved(vaultFile, nextPassword);
  assert.deepEqual(
    savedPaginationWorkspace.transactions.filter(({ id }) => id.startsWith('synthetic-page-'))
      .map(({ id }) => id),
    makePageTransactions('PREVIEW', 26, 'CNY').map(({ id }) => id),
  );
  console.log('PASS: batch page sizes, direct jumps, retention across batches and filters, preserved preview, and manual save.');
  completed = true;
} finally {
  if (app) {
    if (completed) await app.close();
    else await forceQuit();
  }
  await rm(profile, { recursive: true, force: true });
}
