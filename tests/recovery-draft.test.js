import assert from 'node:assert/strict';
import { it } from 'node:test';
import { createDraftSession, decryptRecoveryDraft } from '../src/core/recovery-draft.js';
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
