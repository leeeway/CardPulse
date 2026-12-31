import { it } from 'node:test';
import assert from 'node:assert/strict';
import { translate } from '../src/core/i18n.js';
import {
  summarizeMonthlyExclusions,
  summarizeMonthlyExclusionsByChannel,
  summarizeMonthlyExclusionsByReason,
} from '../src/core/explanation-filters.js';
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

it('groups by reason and original currency, independent of details and transaction order', () => {
  const entry = (reason, currency, category, amount, days) => ({
    reason, details: { days, limit: 14 }, amount: toScaledBigInt(amount),
    transaction: { currency, category, description: 'PRIVATE', last4: '9999' },
  });
  const rows = [
    entry('latePosting', 'CNY', 'spend', '15.01', 15),
    entry('latePosting', 'HKD', 'credit', '-8.01', 20),
    entry('latePosting', 'CNY', 'credit', '-5.02', 16),
    entry('repayment', 'CNY', 'repayment', '-100'),
    entry('fee', 'CNY', 'fee', '9.99'),
  ];
  const groups = summarizeMonthlyExclusionsByReason(rows);
  assert.deepEqual(groups, summarizeMonthlyExclusionsByReason([...rows].reverse()));
  assert.deepEqual(summarizeMonthlyExclusionsByReason([]), []);
  const csv = exportMonthlyExclusionTotalsCsv('2027-03', groups, translate.bind(null, 'zh-TW'), { byReason: true });
  assert.deepEqual(csv.split('\r\n'), [
    '\uFEFF"月份","未計入原因","幣種","符合筆數","消費筆數","退款筆數","還款筆數","費用筆數","消費","退款","淨額"',
    '"2027-03","費用 / 利息","CNY","1","0","0","0","1","0.00","0.00","0.00"',
    '"2027-03","入賬逾期","CNY","2","1","1","0","0","15.01","-5.02","9.99"',
    '"2027-03","入賬逾期","HKD","1","0","1","0","0","0.00","-8.01","-8.01"',
    '"2027-03","還款","CNY","1","0","0","1","0","0.00","0.00","0.00"',
  ]);
});

it('channel totals keep currencies separate, merge uncertain channels and count repayments and fees only', () => {
  const entry = (channel, currency, category, amount) => ({
    transaction: { channel, currency, category, description: 'PRIVATE', last4: '9999' },
    amount: toScaledBigInt(amount),
  });
  const online = { key: 'online' };
  const rows = [
    entry(online, 'HKD', 'spend', '10.01'),
    entry(online, 'HKD', 'credit', '-10.02'),
    entry(online, 'CNY', 'spend', '15.03'),
    entry(online, 'HKD', 'fee', '42.20'),
    entry(online, 'HKD', 'repayment', '-500'),
    entry({ ...online, uncertain: true }, 'HKD', 'credit', '-2.00'),
    entry(undefined, 'HKD', 'spend', '3.00'),
  ];
  const totals = summarizeMonthlyExclusionsByChannel(rows);
  assert.deepEqual(totals, summarizeMonthlyExclusionsByChannel([...rows].reverse()));
  assert.deepEqual(summarizeMonthlyExclusionsByChannel([]), []);
  const csv = exportMonthlyExclusionTotalsCsv('2027-03', totals, translate.bind(null, 'zh-TW'), { byChannel: true });
  assert.deepEqual(csv.split('\r\n'), [
    '\uFEFF"月份","支付渠道","幣種","符合筆數","消費筆數","退款筆數","還款筆數","費用筆數","消費","退款","淨額"',
    '"2027-03","網上簽賬","CNY","1","1","0","0","0","15.03","0.00","15.03"',
    '"2027-03","網上簽賬","HKD","4","1","1","1","1","10.01","-10.02","-0.01"',
    '"2027-03","待確認渠道","HKD","2","1","1","0","0","3.00","-2.00","1.00"',
  ]);
});
