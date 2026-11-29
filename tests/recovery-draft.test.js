import assert from 'node:assert/strict';
import { it } from 'node:test';
import {
  applyDraftTransactionSelection,
  changedTransactionFields,
  compareDraftTransactions,
  createDraftSession,
  decryptRecoveryDraft,
} from '../src/core/recovery-draft.js';
import { mergeStatement, stageStatementSupplement } from '../src/core/imports.js';
import { emptyWorkspace } from '../src/core/workspace.js';

it('草稿加密保留表单输入，使用不同 IV，并拒绝错误密码和旧账本版本', async () => {
  const session = await createDraftSession('original vault ciphertext', 'draft master password');
  const snapshot = {
    workspace: emptyWorkspace(),
    rateDraft: '',
    campaignDraft: {
      id: 'campaign-id',
      name: 'DRAFT CAMPAIGN',
      registrationConfirmed: false,
      rewardType: 'progressive',
      tiers: [{ from: '0', ratePercent: '' }, { from: '', ratePercent: '2' }],
    },
  };
  const first = await session.encrypt(snapshot);
  const second = await session.encrypt(snapshot);
  assert.equal(first.split(':')[0], second.split(':')[0]);
  assert.notEqual(first.split(':')[1], second.split(':')[1]);
  assert.doesNotMatch(first, /DRAFT CAMPAIGN|draft master password/);
  const { savedAt, ...decoded } = await decryptRecoveryDraft(
    first, 'draft master password', session.revision,
  );
  assert.ok(Number.isFinite(Date.parse(savedAt)));
  assert.deepEqual(decoded, snapshot);
  await assert.rejects(decryptRecoveryDraft(first, 'wrong password', session.revision));
  await assert.rejects(
    decryptRecoveryDraft(first, 'draft master password', 'new vault revision'),
    /无法读取恢复草稿/,
  );
});

it('拒绝损坏的草稿表单和无效的工作区内容', async () => {
  const password = 'recovery password';
  const session = await createDraftSession('vault ciphertext', password);
  for (const snapshot of [
    { workspace: null, rateDraft: 0.95, campaignDraft: null },
    { workspace: null, rateDraft: null, campaignDraft: { id: '' } },
    { workspace: { transactions: [{}] }, rateDraft: null, campaignDraft: null },
  ]) {
    const ciphertext = await session.encrypt(snapshot);
    await assert.rejects(decryptRecoveryDraft(ciphertext, password, session.revision));
  }
});

it('按交易 ID 区分新增、修改和删除，忽略记录及对象键顺序', () => {
  const record = { day: '2026-11-20', description: 'SHOP', amount: '12.34' };
  const removed = { ...record, id: 'removed' };
  const added = { ...record, id: 'added' };
  const before = { ...record, id: 'modified', category: 'spend' };
  const after = { ...before, category: 'fee' };
  const unchanged = { ...record, id: 'unchanged', channel: { key: 'standard', pulse: false } };
  const reordered = { channel: { pulse: false, key: 'standard' }, ...record, id: 'unchanged' };
  assert.deepEqual(
    compareDraftTransactions([removed, before, unchanged], [reordered, added, after]),
    { added: [added], changed: [{ before, after }], removed: [removed] },
  );
  assert.deepEqual(changedTransactionFields(before, after), ['category']);
});

it('逐项比较交易字段，包括缺省值及来源或核对记录的变化', () => {
  const before = {
    id: 'same',
    currency: 'HKD',
    notes: ['old note'],
    channel: { key: 'standard', uncertain: true },
    sources: [{ fileName: 'statement.pdf', page: 1 }],
    reviewHistory: [{ at: '2026-11-21T00:00:00Z', before: { category: 'spend' } }],
  };
  const after = {
    id: 'same',
    currency: 'HKD',
    channel: { key: 'standard', uncertain: false },
    sources: [{ fileName: 'statement.pdf', page: 2 }],
    reviewHistory: [{ at: '2026-11-21T00:00:00Z', before: { category: 'fee' } }],
    transactionDay: '2026-11-20',
  };
  assert.deepEqual(changedTransactionFields(before, after), [
    'notes', 'channel', 'sources', 'reviewHistory', 'transactionDay',
  ]);
});

const transaction = (id, statementId) => ({
  id,
  ...(statementId ? { statementId } : {}),
  day: '2026-11-20',
  description: id,
  amount: '12.34',
  direction: 'debit',
  currency: 'HKD',
  bankId: 'hsbc',
  ruleId: 'hsbc_pulse',
  category: 'spend',
});

it('只恢复选中的交易增删改，并保留未选交易、原顺序和选中结单的对账结果', () => {
  const kept = transaction('to-review');
  const unchangedReview = transaction('keep-original-review');
  const deleted = transaction('legacy:0');
  const retained = transaction('legacy:1');
  const add = transaction('new:0', 'new');
  const skipped = transaction('new:1', 'new');
  const reconciliation = [{ currency: 'HKD', status: 'matched', difference: '0.00' }];
  const oldStatement = { id: 'legacy', fileName: 'original.csv', transactionCount: 2 };
  const newStatement = {
    id: 'new', fileName: 'new.csv', transactionCount: 2, skippedTransactionCount: 1, reconciliation,
  };
  const whollyOmitted = { id: 'omitted', fileName: 'omitted.csv', transactionCount: 1 };
  const updated = { ...kept, category: 'fee' };
  const saved = {
    ...emptyWorkspace(), transactions: [kept, deleted, unchangedReview, retained],
    statements: [oldStatement],
  };
  const draft = {
    ...emptyWorkspace(),
    transactions: [
      { ...unchangedReview, category: 'fee' }, updated, add, skipped,
      transaction('omitted:0', 'omitted'),
    ],
    statements: [newStatement, whollyOmitted],
  };
  const result = applyDraftTransactionSelection(saved, draft, new Set([kept.id, deleted.id, add.id]));
  assert.deepEqual(result.transactions, [updated, unchangedReview, retained, add]);
  assert.equal(result.transactions[1], unchangedReview);
  assert.equal(result.transactions[2], retained);
  assert.deepEqual(result.statements, [
    { ...oldStatement, transactionCount: 1, skippedTransactionCount: 1 },
    { ...newStatement, transactionCount: 1, skippedTransactionCount: 2 },
  ]);
  assert.equal(result.statements[1].reconciliation, reconciliation);
  assert.equal(applyDraftTransactionSelection(saved, draft, new Set()), saved);
  assert.deepEqual(
    applyDraftTransactionSelection(saved, draft, new Set([deleted.id, retained.id])).statements,
    [],
  );
});

it('部分恢复原结单的补录后，仍能用原文件继续补录剩余交易', () => {
  const fingerprint = 'csv:hsbc:hsbc_pulse:test-file';
  const parsed = {
    fileName: 'supplement.csv',
    bankId: 'hsbc',
    ruleId: 'hsbc_pulse',
    transactions: [transaction('row-one'), transaction('row-two'), transaction('row-three')],
  };
  const full = mergeStatement(emptyWorkspace(), parsed, fingerprint);
  const saved = {
    ...emptyWorkspace(), transactions: full.transactions.slice(0, 1),
    statements: [{ ...full.statements[0], transactionCount: 1, skippedTransactionCount: 2 }],
  };
  const draft = stageStatementSupplement(saved, parsed, fingerprint);
  const result = applyDraftTransactionSelection(saved, draft, new Set([full.transactions[2].id]));
  assert.deepEqual(result.transactions, [full.transactions[0], full.transactions[2]]);
  assert.deepEqual(result.statements, [
    { ...full.statements[0], transactionCount: 2, skippedTransactionCount: 1 },
  ]);
  assert.equal(stageStatementSupplement(result, parsed, fingerprint).transactions.length, 3);
});

it('零笔交易选择仍能恢复独立的汇率设置', () => {
  const original = transaction('original');
  const saved = { ...emptyWorkspace(), transactions: [original] };
  const exchangeRate = { rate: 0.92, date: '2026-11-20', source: 'manual' };
  const draft = { ...emptyWorkspace(), exchangeRate };
  const result = applyDraftTransactionSelection(saved, draft, new Set());
  assert.equal(result.transactions, saved.transactions);
  assert.equal(result.statements, saved.statements);
  assert.equal(result.exchangeRate, exchangeRate);
});
