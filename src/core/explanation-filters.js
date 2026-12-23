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

export function filterMonthlyExclusions(
  entries = [],
  { reason = 'all', query = '', from = '', to = '' } = {},
) {
  const needle = query.trim().toLowerCase();
  const dateError = transactionDateRangeError(from, to);
  const reasonCounts = new Map();
  const rows = [];
  let total = 0;
  for (const entry of entries) {
    // Keep zero-count options visible. Count date and merchant matches
    // before narrowing the rows to the selected reason.
    const key = entry.reason;
    if (!reasonCounts.has(key)) reasonCounts.set(key, 0);
    // entry.day is the same effective transaction date used for monthly rewards.
    if (
      dateError ||
      !isInDateRange(entry.day, from, to) ||
      !matchesDescription(entry, needle)
    )
      continue;
    reasonCounts.set(key, reasonCounts.get(key) + 1);
    total++;
    if (reason === 'all' || reason === key) rows.push(entry);
  }
  return { rows, reasonCounts, total, dateError };
}
