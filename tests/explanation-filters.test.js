import { it } from 'node:test';
import assert from 'node:assert/strict';
import {
  filterExplanations,
  filterMonthlyExclusions,
  summarizeMonthlyExclusions,
} from '../src/core/explanation-filters.js';
const entries = [
  { included: true, reason: 'spend', transaction: { description: 'SHOP ONE' } },
  {
    included: true,
    reason: 'refund',
    transaction: { description: 'Shop Refund' },
  },
  {
    included: false,
    reason: 'channel',
    transaction: { description: 'SHOP TWO' },
  },
  { included: false, reason: 'merchant', transaction: {} },
];
it('逐笔说明可组合计入状态、精确原因与忽略大小写的描述搜索', () => {
  assert.deepEqual(filterExplanations(entries), entries);
  assert.deepEqual(
    filterExplanations(entries, {
      status: 'included',
      reason: 'refund',
      query: ' shop ',
    }),
    [entries[1]],
  );
  assert.deepEqual(
    filterExplanations(entries, { status: 'excluded', query: 'shop' }),
    [entries[2]],
  );
  assert.deepEqual(
    filterExplanations(entries, { status: 'included', reason: 'channel' }),
    [],
  );
  assert.deepEqual(filterExplanations(entries, { query: 'no match' }), []);
});
it('纠正后消失的原因产生空结果，不改变原说明、顺序或金额', () => {
  const original = structuredClone(entries);
  assert.deepEqual(filterExplanations(entries, { reason: 'future' }), []);
  assert.deepEqual(
    filterExplanations(entries, { status: 'excluded' }),
    entries.slice(2),
  );
  assert.deepEqual(entries, original);
});

it('月度未计入原因按商户搜索结果计数，原因之间互不限制，保留零笔选项', () => {
  const rows = [
    {
      reason: 'latePosting',
      details: { days: 15 },
      transaction: { description: 'CAFE 北店' },
    },
    { reason: 'channel', transaction: { description: 'Cafe 南店' } },
    {
      reason: 'latePosting',
      details: { days: 20 },
      transaction: { description: '小店' },
    },
    { reason: 'fee', transaction: {} },
  ];
  const original = structuredClone(rows);
  const all = filterMonthlyExclusions(rows);
  assert.deepEqual(all.rows, rows);
  assert.equal(all.total, 4);
  assert.equal(all.reasonCounts.get('latePosting'), 2);
  const filtered = filterMonthlyExclusions(rows, {
    query: '  cAfE ',
    reason: 'latePosting',
  });
  assert.equal(filtered.total, 2);
  assert.deepEqual(
    [...filtered.reasonCounts],
    [
      ['latePosting', 1],
      ['channel', 1],
      ['fee', 0],
    ],
  );
  assert.deepEqual(filtered.rows, [rows[0]]);
  const empty = filterMonthlyExclusions(rows, {
    query: '北店',
    reason: 'channel',
  });
  assert.deepEqual(empty.rows, []);
  assert.equal(empty.total, 1);
  assert.equal(empty.reasonCounts.get('channel'), 0);
  assert.deepEqual(
    filterMonthlyExclusions(rows, { query: '店', reason: 'latePosting' }).rows,
    [rows[0], rows[2]],
  );
  assert.deepEqual(rows, original);
});

it('未计入明细按计奖日期包含范围两端，先合并日期与商户再按原因筛选', () => {
  const entries = [
    {
      day: '2027-01-02',
      reason: 'channel',
      transaction: { description: 'CAFE A' },
    },
    {
      day: '2027-01-03',
      reason: 'channel',
      transaction: { description: 'Cafe B' },
    },
    {
      day: '2027-01-04',
      reason: 'fee',
      transaction: { description: 'ANNUAL FEE' },
    },
    {
      day: '2027-01-05',
      reason: 'latePosting',
      transaction: { description: 'Cafe C', day: '2027-02-01' },
    },
    {
      day: '2027-01-06',
      reason: 'channel',
      transaction: { description: 'Cafe D' },
    },
  ];
  const before = structuredClone(entries);
  const select = (filters) => filterMonthlyExclusions(entries, filters);
  const from = '2027-01-03',
    to = '2027-01-05';
  const result = select({ from, to, query: ' cafe ', reason: 'latePosting' });
  assert.deepEqual(result.rows, [entries[3]]);
  assert.equal(result.total, 2);
  assert.deepEqual(
    [...result.reasonCounts],
    [
      ['channel', 1],
      ['fee', 0],
      ['latePosting', 1],
    ],
  );
  assert.deepEqual(select({ from }).rows, entries.slice(1));
  assert.deepEqual(select({ to }).rows, entries.slice(0, 4));
  assert.deepEqual(select({ from, to: from }).rows, [entries[1]]);
  for (const bad of [{ from: to, to: from }, { from: '2027-02-29' }]) {
    const invalid = select(bad);
    assert.ok(invalid.dateError);
    assert.equal(invalid.total, 0);
    assert.deepEqual(invalid.rows, []);
    assert.deepEqual([...invalid.reasonCounts.values()], [0, 0, 0]);
  }
  assert.deepEqual(entries, before);
});

it('尾号与原因交叉计数，保留前导零，缺失或格式错误的尾号单独归组', () => {
  const entries = ['0012', '0012', '1234', undefined, 'bad'].map(
    (last4, i) => ({
      transaction: { description: 'Shop', last4 },
      day: '2027-01-03',
      reason: i === 1 ? 'fee' : 'channel',
    }),
  );
  const result = filterMonthlyExclusions(entries, {
    last4: '0012',
    reason: 'channel',
  });
  assert.deepEqual(result.rows, [entries[0]]);
  assert.equal(result.total, 2);
  assert.equal(result.cardTotal, 4);
  assert.deepEqual(
    [...result.reasonCounts],
    [
      ['channel', 1],
      ['fee', 1],
    ],
  );
  assert.deepEqual(
    [...result.cardCounts],
    [
      ['0012', 1],
      ['1234', 1],
      ['missing', 2],
    ],
  );
  assert.deepEqual(
    filterMonthlyExclusions(entries, { last4: 'missing' }).rows,
    entries.slice(3),
  );
});

it('Pulse 未计入交易按原币分值包含边界，退款按绝对值匹配并联动卡号和原因', () => {
  const entries = [
    ['HKD', '9.99', '0012', 'hkd'],
    ['HKD', '10.00', '0012', 'hkd'],
    ['HKD', '10.01', '0012', 'fee'],
    ['CNY', '10.00', '0012', 'channel'],
    ['HKD', '10.01', '1234', 'hkd'],
    ['HKD', '10.02', '0012', 'hkd'],
  ].map(([currency, amount, last4, reason], i) => ({
    reason,
    day: '2027-01-03',
    transaction: {
      description: 'CAFE',
      direction: i === 1 ? 'credit' : 'debit',
      amount,
      currency,
      last4,
    },
  }));
  const before = structuredClone(entries);
  const filters = {
    currency: 'HKD',
    minimum: '10',
    maximum: '10.01',
    query: 'cafe',
    from: '2027-01-03',
    to: '2027-01-03',
    reason: 'hkd',
    last4: '0012',
  };
  const result = filterMonthlyExclusions(entries, filters);
  assert.deepEqual(result.rows, [entries[1]]);
  assert.deepEqual([...result.cardCounts.values()], [1, 1]);
  assert.deepEqual([...result.reasonCounts.values()], [1, 1, 0]);
  assert.deepEqual(
    filterMonthlyExclusions(entries, { minimum: '10', maximum: '10' }).rows,
    [entries[1], entries[3]],
  );
  assert.deepEqual(filterMonthlyExclusions(entries, { maximum: '9.99' }).rows, [
    entries[0],
  ]);
  assert.deepEqual(
    filterMonthlyExclusions(entries, { minimum: '10.02' }).rows,
    [entries[5]],
  );
  for (const minimum of ['10.02', '0.123', '-1', 'bad']) {
    const invalid = filterMonthlyExclusions(entries, { ...filters, minimum });
    assert.ok(invalid.amountError);
    assert.equal(invalid.total, 0);
    assert.equal(invalid.cardTotal, 0);
    assert.deepEqual(invalid.rows, []);
  }
  assert.deepEqual(entries, before);
});

it('sorts filtered exclusions by effective date or signed original amount without mutating rewards', () => {
  const make = (description, day, amount, currency = 'CNY') => ({
    transaction: { description, currency, amount: '10.00' },
    day: '2027-01-' + day,
    reason: 'channel',
    amount,
  });
  const source = Object.freeze([
    make('Cafe A', '09', 1000n),
    make('Cafe refund', '07', -1234n, 'HKD'),
    make('Cafe B', '09', 1000n),
    make('Cafe C', '06', 999n),
    make('Shop', '01', 0n),
  ]);
  const names = (sort) => {
    const result = filterMonthlyExclusions(source, { query: 'cafe', sort });
    assert.equal(result.reasonCounts.get('channel'), 4);
    assert.equal(result.cardTotal, 4);
    return result.rows.map((row) => row.transaction.description);
  };
  assert.deepEqual(names('dateAsc'), ['Cafe C', 'Cafe refund', 'Cafe A', 'Cafe B']);
  assert.deepEqual(names('dateDesc'), ['Cafe A', 'Cafe B', 'Cafe refund', 'Cafe C']);
  assert.deepEqual(names('amountAsc'), ['Cafe refund', 'Cafe C', 'Cafe A', 'Cafe B']);
  assert.deepEqual(names('amountDesc'), ['Cafe A', 'Cafe B', 'Cafe C', 'Cafe refund']);
  assert.deepEqual(names('original'), ['Cafe A', 'Cafe refund', 'Cafe B', 'Cafe C']);
});

it('sums signed original amounts per currency and ignores fees and repayments', () => {
  const entry = (currency, amount, category) => ({
    amount,
    transaction: { currency, category, direction: amount < 0n ? 'credit' : 'debit' },
  });
  const rows = [
    entry('HKD', -12345000n, 'credit'),
    entry('CNY', 1000n),
    entry('CNY', 2000n, 'spend'),
    entry('CNY', -1000n),
    entry('CNY', -10000000n, 'repayment'),
    entry('HKD', 3000000n, 'fee'),
  ];
  const expected = [
    { currency: 'CNY', spend: 3000n, refunds: -1000n, net: 2000n,
      counts: { spend: 2, credit: 1, repayment: 1, fee: 0 },
    },
    { currency: 'HKD', spend: 0n, refunds: -12345000n, net: -12345000n,
      counts: { spend: 0, credit: 1, repayment: 0, fee: 1 },
    },
  ];
  assert.deepEqual(summarizeMonthlyExclusions(rows), expected);
  assert.deepEqual(summarizeMonthlyExclusions([...rows].reverse()), expected);
  assert.deepEqual(summarizeMonthlyExclusions([rows[4]]), [
    { currency: 'CNY', spend: 0n, refunds: 0n, net: 0n,
      counts: { spend: 0, credit: 0, repayment: 1, fee: 0 },
    },
  ]);
  assert.deepEqual(summarizeMonthlyExclusions([]), []);
});

it('组内类型和卡片分别按其他筛选条件计数，兼容未标分类的消费与退款', () => {
  const rows = [
    ['0012', 'debit'], ['0012', 'credit'], ['0012', 'credit', 'repayment'],
    ['0012', 'debit', 'fee'], ['2222', 'credit'], ['2222', 'debit'],
  ].map(([last4, direction, category]) => ({
    reason: 'excluded', day: '2027-01-08',
    transaction: { last4, direction, category, description: 'CAFE', amount: '10.00', currency: 'HKD' },
  }));
  const filters = { last4: '0012', query: 'cafe', minimum: '10', maximum: '10' };
  for (const [i, category] of ['spend', 'credit', 'repayment', 'fee'].entries()) {
    const result = filterMonthlyExclusions(rows, { ...filters, category });
    assert.deepEqual(result.rows, [rows[i]]);
    assert.deepEqual(result.counts, { spend: 1, credit: 1, repayment: 1, fee: 1 });
    assert.equal(result.cardCounts.get('0012'), 1);
    assert.equal(result.cardCounts.get('2222'), i < 2 ? 1 : 0);
  }
  for (const change of [{ query: 'other' }, { from: '2027-01-09' }, { minimum: '11' }]) {
    const result = filterMonthlyExclusions(rows, { ...filters, ...change });
    assert.deepEqual(result.counts, { spend: 0, credit: 0, repayment: 0, fee: 0 });
    assert.equal(result.rows.length, 0);
  }
});

it('支付渠道、类型和卡号的选项笔数只忽略自身条件，未确认渠道单独统计', () => {
  const rows = [
    ['0012', 'spend', { key: 'standard' }],
    ['0012', 'credit', { key: 'standard' }],
    ['0012', 'spend', { key: 'standard', uncertain: true }],
    ['0012', 'spend', undefined],
    ['0012', 'fee', { key: 'online' }],
    ['2222', 'spend', { key: 'standard' }],
  ].map(([last4, category, channel]) => ({
    reason: 'hkd', day: '2027-01-03', transaction: { last4, category, channel },
  }));
  const filters = { channel: 'standard', category: 'spend', last4: '0012' };
  const result = filterMonthlyExclusions(rows, filters);
  assert.deepEqual(result.rows, [rows[0]]);
  assert.equal(result.channelTotal, 3);
  assert.deepEqual(Object.fromEntries(result.channelCounts), { standard: 1, unknown: 2, online: 0 });
  assert.deepEqual(result.counts, { spend: 1, credit: 1, repayment: 0, fee: 0 });
  assert.equal(result.cardTotal, 2);
  assert.equal(result.cardCounts.get('2222'), 1);
  const unknown = filterMonthlyExclusions(rows, { ...filters, channel: 'unknown' });
  assert.deepEqual(unknown.rows, rows.slice(2, 4));
  const invalid = filterMonthlyExclusions(rows, { ...filters, minimum: '10', maximum: '5' });
  assert.equal(invalid.channelTotal, 0);
  assert.deepEqual([...invalid.channelCounts.values()], [0, 0, 0]);
});
