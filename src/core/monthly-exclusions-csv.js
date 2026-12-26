import { cardSuffix } from './explanation-filters.js';
import { channelText } from './i18n.js';
import { fromScaledBigInt, MONTHLY_EXCLUSIONS } from './rewards.js';
import { escapeCsvCell } from './safe-csv.js';

export function exportMonthlyExclusionsCsv(entries, t) {
  const headers = [
    '交易日期', '日期依据', '记账日期', '卡号末四位', '商户与描述',
    '支付渠道', '币种', '原币金额', '收支方向', '未计入原因',
  ];
  const cell = escapeCsvCell;
  const lines = [headers.map((header) => cell(t(header))).join(',')];
  for (const { transaction: tx, day, amount, reason, details } of entries) {
    const suffix = cardSuffix(tx);
    const credit = tx.category === 'repayment' ? '还款' : '退款';
    lines.push([
      cell(day),
      cell(t(tx.transactionDay ? '按交易日期' : '按记账日期')),
      cell(tx.day),
      cell(suffix === 'missing' ? '' : suffix),
      cell(tx.description),
      cell(t(tx.channel?.uncertain ? '待确认渠道' : channelText(tx.channel?.key))),
      cell(tx.currency),
      // Only the computed fixed-point number bypasses text escaping.
      `"${fromScaledBigInt(amount)}"`,
      cell(t(tx.direction === 'credit' ? credit : '支出')),
      cell(t(MONTHLY_EXCLUSIONS[reason], details)),
    ].join(','));
  }
  return '\uFEFF' + lines.join('\r\n');
}
