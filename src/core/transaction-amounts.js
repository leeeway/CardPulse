import { cents } from './reconciliation.js';

export const EMPTY_AMOUNT_FILTER = { currency: '', minimum: '', maximum: '' };

export function parseAmountBound(value) {
  if (!value.trim()) return null;
  try {
    const amount = cents(value);
    return amount >= 0n ? amount : undefined;
  } catch {
    return undefined;
  }
}

export function transactionAmountRangeError(minimumCents, maximumCents) {
  if (minimumCents === undefined || maximumCents === undefined) {
    return '金额须为非负数，最多两位小数。';
  }
  return minimumCents !== null &&
    maximumCents !== null &&
    minimumCents > maximumCents
    ? '最低金额不能高于最高金额。'
    : '';
}

export function currencyAmountMatcher(currency, minimumCents, maximumCents) {
  return (transaction) => {
    if (currency && transaction.currency !== currency) return false;
    if (minimumCents === null && maximumCents === null) return true;
    const amount = cents(transaction.amount);
    return (
      (minimumCents === null || amount >= minimumCents) &&
      (maximumCents === null || amount <= maximumCents)
    );
  };
}
