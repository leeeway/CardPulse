import { categoryForTransaction } from './review.js';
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

export function filterMonthlyExclusions(
  entries = [],
  {
    reason = 'all',
    query = '',
    from = '',
    to = '',
    last4 = 'all',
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
      amountError ||
      !isInDateRange(entry.day, from, to) ||
      !matchesDescription(entry, needle) ||
      !matchesAmount(entry.transaction)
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
  if (Object.hasOwn(exclusionComparators, sort)) {
    rows.sort(exclusionComparators[sort]);
  }
  return {
    rows,
    reasonCounts,
    total,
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
        counts: { spend: 0, credit: 0, repayment: 0, fee: 0 },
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
