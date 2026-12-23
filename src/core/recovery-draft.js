import { createEncryptionSession, decryptData } from './crypto.js';
import { MAX_CAMPAIGN_TIERS } from './campaign-tiers.js';
import { statementIdForTransaction } from './imports.js';
import { normalizeWorkspace } from './workspace.js';

export async function createDraftSession(vault, password) {
  const [digest, encrypt] = await Promise.all([
    crypto.subtle.digest('SHA-256', new TextEncoder().encode(vault)),
    createEncryptionSession(password),
  ]);
  const revision = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
  return {
    revision,
    encrypt: encryptSnapshot.bind(null, encrypt, revision),
  };
}

function encryptSnapshot(encrypt, revision, snapshot) {
  return encrypt({
    ...snapshot,
    version: 1,
    revision,
    savedAt: new Date().toISOString(),
  });
}

const isObject = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const campaignFields = [
  'id', 'name', 'bankId', 'cardId', 'currency', 'startDate', 'endDate',
  'ratePercent', 'rewardType', 'period', 'statementDay', 'dateBasis',
  'channel', 'spendingCap', 'rewardCap', 'minSpend', 'merchant', 'last4',
];
const campaignNumericFields = ['statementDay', 'spendingCap', 'rewardCap', 'minSpend'];

// An editor draft can contain incomplete input. Validate the shape here and
// leave the ordinary campaign rules to the editor when the user applies it.
function validCampaignDraft(draft) {
  return (
    isObject(draft) &&
    typeof draft.id === 'string' &&
    draft.id.length > 0 &&
    typeof draft.registrationConfirmed === 'boolean' &&
    campaignFields.every((field) =>
      draft[field] == null ||
      typeof draft[field] === 'string' ||
      (campaignNumericFields.includes(field) && Number.isFinite(draft[field])),
    ) &&
    (draft.rewardType !== 'progressive' || Array.isArray(draft.tiers)) &&
    (draft.tiers == null ||
      (Array.isArray(draft.tiers) &&
        draft.tiers.length <= MAX_CAMPAIGN_TIERS &&
        draft.tiers.every((tier) =>
          isObject(tier) &&
          typeof tier.from === 'string' &&
          typeof tier.ratePercent === 'string',
        )))
  );
}

export async function decryptRecoveryDraft(payload, password, revision) {
  const draft = await decryptData(payload, password);
  if (
    draft?.version !== 1 ||
    draft.revision !== revision ||
    typeof draft.savedAt !== 'string' ||
    !Number.isFinite(Date.parse(draft.savedAt)) ||
    (draft.rateDraft !== null && typeof draft.rateDraft !== 'string') ||
    (draft.campaignDraft !== null && !validCampaignDraft(draft.campaignDraft))
  )
    throw new Error('无法读取恢复草稿。');
  return {
    savedAt: draft.savedAt,
    workspace: draft.workspace === null ? null : normalizeWorkspace(draft.workspace),
    rateDraft: draft.rateDraft,
    campaignDraft: draft.campaignDraft,
  };
}

function sameValue(before, after) {
  if (before === after) return true;
  if (Array.isArray(before) || Array.isArray(after)) {
    return Array.isArray(before) && Array.isArray(after) &&
      before.length === after.length &&
      before.every((value, index) => sameValue(value, after[index]));
  }
  if (!isObject(before) || !isObject(after)) return false;
  const keys = Object.keys(before);
  return keys.length === Object.keys(after).length &&
    keys.every((key) => Object.hasOwn(after, key) && sameValue(before[key], after[key]));
}

// Distinct transactions can have the same merchant, date and amount.
export function compareDraftTransactions(before, after) {
  const remaining = new Map(before.map((transaction) => [transaction.id, transaction]));
  const added = [];
  const changed = [];
  for (const transaction of after) {
    const saved = remaining.get(transaction.id);
    if (!saved) added.push(transaction);
    else if (!sameValue(saved, transaction)) changed.push({ before: saved, after: transaction });
    remaining.delete(transaction.id);
  }
  return { added, changed, removed: Array.from(remaining.values()) };
}

export function changedTransactionFields(before, after) {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
    (field) => field !== 'id' && !sameValue(before[field], after[field]),
  );
}

function transactionCounts(transactions, affected) {
  const counts = new Map();
  for (const transaction of transactions) {
    const id = statementIdForTransaction(transaction);
    if (affected.has(id)) counts.set(id, (counts.get(id) || 0) + 1);
  }
  return counts;
}

function sourceTransactionCount(statement, observed = 0) {
  return Math.max(
    observed,
    (statement?.transactionCount ?? observed) + (statement?.skippedTransactionCount ?? 0),
  );
}

function reconcileSelectedStatements(saved, draft, transactions, affected) {
  if (!affected.size) return saved.statements;
  const savedCounts = transactionCounts(saved.transactions, affected);
  const draftCounts = transactionCounts(draft.transactions, affected);
  const retainedCounts = transactionCounts(transactions, affected);
  const savedById = new Map(saved.statements.map((row) => [row.id, row]));
  const draftById = new Map(draft.statements.map((row) => [row.id, row]));
  const update = (statement) => {
    const { id } = statement;
    const retained = retainedCounts.get(id);
    if (!retained) return [];
    const original = Math.max(
      retained,
      sourceTransactionCount(savedById.get(id), savedCounts.get(id)),
      sourceTransactionCount(draftById.get(id), draftCounts.get(id)),
    );
    // Keep the reconciliation of the original file and allow excluded rows to
    // be imported later from that same source.
    const { skippedTransactionCount: ignored, ...summary } = statement;
    return [{
      ...summary,
      transactionCount: retained,
      ...(original > retained ? { skippedTransactionCount: original - retained } : {}),
    }];
  };
  return [
    ...saved.statements.flatMap((statement) =>
      affected.has(statement.id) ? update(statement) : [statement],
    ),
    ...draft.statements.flatMap((statement) =>
      affected.has(statement.id) && !savedById.has(statement.id) ? update(statement) : [],
    ),
  ];
}

export function applyDraftTransactionSelection(saved, draft, selected) {
  const settingsChanged = hasDraftSettingsChanges(saved, draft);
  const settings = {
    campaigns: draft.campaigns,
    exchangeRate: draft.exchangeRate,
    pulse2027: draft.pulse2027,
  };
  if (!selected.size) {
    return settingsChanged
      ? normalizeWorkspace({ ...saved, ...settings })
      : saved;
  }
  const affected = new Set();
  const savedIds = new Set(saved.transactions.map(({ id }) => id));
  const draftById = new Map(draft.transactions.map((row) => [row.id, row]));
  let changed = false;
  const transactions = saved.transactions.flatMap((before) => {
    const after = draftById.get(before.id);
    if (!selected.has(before.id) || sameValue(before, after)) return [before];
    changed = true;
    const previousStatement = statementIdForTransaction(before);
    const nextStatement = after ? statementIdForTransaction(after) : null;
    if (previousStatement !== nextStatement) {
      if (previousStatement !== null) affected.add(previousStatement);
      if (nextStatement !== null) affected.add(nextStatement);
    }
    return after ? [after] : [];
  });
  for (const after of draft.transactions) {
    if (!selected.has(after.id) || savedIds.has(after.id)) continue;
    changed = true;
    const statement = statementIdForTransaction(after);
    if (statement !== null) affected.add(statement);
    transactions.push(after);
  }
  if (!changed && !settingsChanged) return saved;
  return normalizeWorkspace({
    ...saved,
    transactions: changed ? transactions : saved.transactions,
    statements: reconcileSelectedStatements(saved, draft, transactions, affected),
    ...settings,
  });
}

export function hasDraftSettingsChanges(saved, draft) {
  return !sameValue(saved.pulse2027, draft.pulse2027) ||
    !sameValue(saved.exchangeRate, draft.exchangeRate) ||
    !sameValue(saved.campaigns, draft.campaigns);
}
