import { it } from 'node:test';
import assert from 'node:assert/strict';
import {
  filterExplanations,
  filterMonthlyExclusions,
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
