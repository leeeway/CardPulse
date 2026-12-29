import { it } from 'node:test';
import assert from 'node:assert/strict';
import { translate } from '../src/core/i18n.js';
import { summarizeMonthlyExclusions } from '../src/core/explanation-filters.js';
import { exportMonthlyExclusionTotalsCsv, exportMonthlyExclusionsCsv } from '../src/core/monthly-exclusions-csv.js';
import { toScaledBigInt } from '../src/core/rewards.js';

it('escapes merchant text and exports signed amounts and localized exclusion details', () => {
  const entry = {
    day: '2027-01-31',
    amount: -toScaledBigInt('123.45'),
    transaction: {
      day: '2027-02-15',
      transactionDay: '2027-01-31',
      description: ' =SUM(1,2) "sale"',
      currency: 'HKD',
      direction: 'credit',
      last4: '0012',
      channel: { uncertain: true },
    },
    reason: 'latePosting',
    details: { days: 15, limit: 14 },
  };
  const repayment = {
    ...entry,
    transaction: {
      ...entry.transaction, transactionDay: '', day: entry.day, category: 'repayment',
      last4: 'invalid', description: 'PAYMENT',
    },
    reason: 'repayment',
  };
  const csv = exportMonthlyExclusionsCsv([entry, repayment], translate.bind(null, 'zh-TW'));
  const [header, refund, payment] = csv.split('\r\n');
  assert.ok(header.startsWith('\uFEFF"交易日期","日期依據","入賬日期"'));
  assert.ok(refund.includes(`"0012","'=SUM(1,2) ""sale""","待確認渠道","HKD","-123.45","退款"`));
  assert.ok(refund.endsWith('"交易後第 15 天入賬，超過 14 天期限"'));
  assert.ok(payment.includes('"依入賬日期","2027-01-31","","PAYMENT"'));
  assert.ok(payment.endsWith('"-123.45","還款","還款不計入簽賬"'));
});

it('exports localized totals without merchant or card data and counts non-spend separately', () => {
  const entry = (category, amount) => ({
    transaction: { category, currency: 'HKD', description: 'PRIVATE', last4: '7777' },
    amount,
  });
  const totals = summarizeMonthlyExclusions([
    entry('spend', 100000n), entry('credit', -123000n),
    entry('fee', 10000n), entry('repayment', -100000n),
  ]);
  const csv = exportMonthlyExclusionTotalsCsv('2027-02', totals, translate.bind(null, 'zh-TW'));
  assert.equal(csv, '\uFEFF"月份","幣種","符合筆數","消費筆數","退款筆數","還款筆數","費用筆數","消費","退款","淨額"\r\n' +
    '"2027-02","HKD","4","1","1","1","1","1.00","-1.23","-0.23"');
});
