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

export function filterMonthlyExclusions(
  entries = [],
  { reason = 'all', query = '', from = '', to = '', last4 = 'all' } = {},
) {
  const needle = query.trim().toLowerCase();
  const dateError = transactionDateRangeError(from, to);
  const reasonCounts = new Map();
  const cardCounts = new Map();
  let cardTotal = 0;
  const rows = [];
  let total = 0;
  for (const entry of entries) {
    // Keep zero-count options visible as the other filters change.
    const key = entry.reason;
    const suffix = cardSuffix(entry.transaction);
    if (!cardCounts.has(suffix)) cardCounts.set(suffix, 0);
    if (!reasonCounts.has(key)) reasonCounts.set(key, 0);
    // entry.day is the same effective transaction date used for monthly rewards.
    if (
      dateError ||
      !isInDateRange(entry.day, from, to) ||
      !matchesDescription(entry, needle)
    )
      continue;
    // Each selector counts matches for all filters except itself.
    const matchesReason = reason === 'all' || reason === key;
    if (matchesReason) {
      cardCounts.set(suffix, cardCounts.get(suffix) + 1);
      cardTotal++;
    }
    if (last4 !== 'all' && last4 !== suffix) continue;
    reasonCounts.set(key, reasonCounts.get(key) + 1);
    total++;
    if (matchesReason) rows.push(entry);
  }
  return { rows, reasonCounts, total, cardCounts, cardTotal, dateError };
}
