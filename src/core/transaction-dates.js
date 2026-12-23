import { isIsoDate } from './campaigns.js';

export function transactionDate(transaction) {
  return transaction.transactionDay || transaction.day;
}

export function isInDateRange(date, from, to) {
  return (!from || date >= from) && (!to || date <= to);
}

export function transactionDateRangeError(from, to) {
  if ((from && !isIsoDate(from)) || (to && !isIsoDate(to))) {
    return '日期须为有效的 YYYY-MM-DD';
  }
  return from && to && from > to ? '起始日期不能晚于结束日期' : '';
}
