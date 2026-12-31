import { MONTHLY_EXCLUSIONS } from './rewards.js';
import { categoryForTransaction, REVIEW_CHANNELS } from './review.js';
import {
  currencyAmountMatcher,
  parseAmountBound,
  transactionAmountRangeError,
} from './transaction-amounts.js';
import {
  isInDateRange,
  transactionDateRangeError,
} from './transaction-dates.js';

function matchesDescription(entry, needle) {
  return (
    !needle ||
    (entry.transaction.description || '').toLowerCase().includes(needle)
  );
}

export function filterExplanations(
  entries,
  { status = 'all', reason = 'all', query = '' } = {},
) {
  const needle = query.trim().toLowerCase();
  return entries.filter(
    (entry) =>
      (status === 'all' || entry.included === (status === 'included')) &&
      (reason === 'all' || entry.reason === reason) &&
      matchesDescription(entry, needle),
  );
}

export function cardSuffix(transaction) {
  return /^\d{4}$/.test(transaction.last4) ? transaction.last4 : 'missing';
}

// Compare the displayed ISO date or signed, scaled original amount (BigInt).
// Equal keys retain the reward engine's order in either direction.
function compareValues(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

const exclusionComparators = {
  dateAsc: (a, b) => compareValues(a.day, b.day),
  dateDesc: (a, b) => compareValues(b.day, a.day),
  amountAsc: (a, b) => compareValues(a.amount, b.amount),
  amountDesc: (a, b) => compareValues(b.amount, a.amount),
};

export function exclusionChannel({ channel }) {
  return !channel?.uncertain && REVIEW_CHANNELS.includes(channel?.key)
    ? channel.key
    : 'unknown';
}

function emptyCategoryCounts() {
  return { spend: 0, credit: 0, repayment: 0, fee: 0 };
}

export function filterMonthlyExclusions(
  entries = [],
  {
    reason = 'all',
    query = '',
    from = '',
    to = '',
    last4 = 'all',
    category = 'all',
    channel = 'all',
    currency = '',
    minimum = '',
    maximum = '',
    sort = 'original',
  } = {},
) {
  const needle = query.trim().toLowerCase();
  const dateError = transactionDateRangeError(from, to);
  const min = parseAmountBound(minimum);
  const max = parseAmountBound(maximum);
  const amountError = transactionAmountRangeError(min, max);
  const matchesAmount = currencyAmountMatcher(currency, min, max);
  const reasonCounts = new Map();
  const cardCounts = new Map();
  const counts = emptyCategoryCounts();
  const channelCounts = new Map();
  let channelTotal = 0;
  let cardTotal = 0;
  const rows = [];
  let total = 0;
  for (const entry of entries) {
    // Keep zero-count options visible as the other filters change.
    const key = entry.reason;
    const suffix = cardSuffix(entry.transaction);
    const payment = exclusionChannel(entry.transaction);
    if (!channelCounts.has(payment)) channelCounts.set(payment, 0);
    if (!cardCounts.has(suffix)) cardCounts.set(suffix, 0);
    if (!reasonCounts.has(key)) reasonCounts.set(key, 0);
    // entry.day is the same effective transaction date used for monthly rewards.
    if (
      dateError ||
      amountError ||
      !isInDateRange(entry.day, from, to) ||
      !matchesDescription(entry, needle) ||
      !matchesAmount(entry.transaction)
    )
      continue;
    // Each selector counts matches for all filters except itself.
    const matchesReason = reason === 'all' || reason === key;
    const matchesCard = last4 === 'all' || last4 === suffix;
    const type = categoryForTransaction(entry.transaction);
    const matchesType = category === 'all' || category === type;
    const matchesChannel = channel === 'all' || channel === payment;
    if (matchesReason && matchesCard) {
      if (matchesChannel && Object.hasOwn(counts, type)) counts[type]++;
      if (matchesType) {
        channelCounts.set(payment, channelCounts.get(payment) + 1);
        channelTotal++;
      }
    }
    if (!matchesType || !matchesChannel) continue;
    if (matchesReason) {
      cardCounts.set(suffix, cardCounts.get(suffix) + 1);
      cardTotal++;
    }
    if (!matchesCard) continue;
    reasonCounts.set(key, reasonCounts.get(key) + 1);
    total++;
    if (matchesReason) rows.push(entry);
  }
  if (Object.hasOwn(exclusionComparators, sort)) {
    rows.sort(exclusionComparators[sort]);
  }
  return {
    rows,
    reasonCounts,
    total,
    counts,
    channelCounts,
    channelTotal,
    cardCounts,
    cardTotal,
    dateError,
    amountError,
  };
}

// Monthly entries already carry signed, fixed-point amounts in the original currency.
export function summarizeMonthlyExclusions(entries) {
  const totals = new Map();
  for (const { transaction, amount } of entries) {
    const { currency } = transaction;
    if (!totals.has(currency)) {
      totals.set(currency, {
        currency, spend: 0n, refunds: 0n, net: 0n,
        counts: emptyCategoryCounts(),
      });
    }
    const row = totals.get(currency);
    const category = categoryForTransaction(transaction);
    if (!Object.hasOwn(row.counts, category)) continue;
    row.counts[category]++;
    if (category === 'spend') row.spend += amount;
    else if (category === 'credit') row.refunds += amount;
    else continue;
    row.net += amount;
  }
  return [...totals.values()].sort((a, b) => a.currency.localeCompare(b.currency));
}

const REASON_LABELS = {
  repayment: '还款',
  fee: '费用 / 利息',
  currency: '不适用的币种',
  baseOnlyRefund: '仅扣回基础返现',
  hkd: '未标记澳门币消费',
  channel: '非合资格支付渠道',
  unknownChannel: '待确认渠道',
  notRegistered: '未填写登记日',
  beforeRegistration: '交易早于登记日',
  earlyPosting: '记账早于交易',
  latePosting: '入账超期',
};

export function exclusionReasonLabel(reason) {
  return REASON_LABELS[reason] ?? MONTHLY_EXCLUSIONS[reason];
}

export function exclusionCount({ counts }) {
  return counts.spend + counts.credit + counts.repayment + counts.fee;
}

function summarizeGroups(entries, field, getKey) {
  const groups = new Map();
  for (const entry of entries) {
    const key = getKey(entry);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(entry);
  }
  // Keep group order independent of the transaction list's sort order.
  return [...groups.keys()].sort().flatMap((key) =>
    summarizeMonthlyExclusions(groups.get(key)).map((row) => ({ ...row, [field]: key })),
  );
}

export function summarizeMonthlyExclusionsByReason(entries) {
  return summarizeGroups(entries, 'reason', (entry) => entry.reason);
}

export function summarizeMonthlyExclusionsByChannel(entries) {
  return summarizeGroups(entries, 'channel', (entry) => exclusionChannel(entry.transaction));
}
