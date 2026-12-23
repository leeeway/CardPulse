import { it } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateRewards,
  explainPulseTransactions,
  estimatePulseTransaction,
  toScaledBigInt as money,
} from '../src/core/rewards.js';
import {
  emptyWorkspace,
  hasWorkspaceData,
  normalizeWorkspace,
} from '../src/core/workspace.js';
import {
  applyDraftTransactionSelection,
  hasDraftSettingsChanges,
} from '../src/core/recovery-draft.js';
import { exportToSafeCsv } from '../src/core/transactions.js';
import { parseStandardCsv } from '../src/core/csv-import.js';
import { HSBC_PULSE_RULE } from '../src/core/rules/hsbc_pulse.js';
import { previewReviewRewards } from '../src/core/review-rewards.js';

const options = {
  today: '2027-12-31',
  pulse2027: { registeredOn: '2027-01-02', worldFrom: '2027-01-03' },
  allocateTransactions: true,
};
const tx = (id, amount, day, extra = {}) => ({
  id,
  description: id,
  day: '2027-' + day,
  channel: { key: 'applePay' },
  direction: 'debit',
  currency: 'CNY',
  amount: String(amount),
  ...extra,
});
const refund = { direction: 'credit', category: 'credit' };

it('2027 登记前不累计，达标当笔不返，按交易日和同日原顺序跨卡累计', () => {
  const rows = [
    tx('prior', 9000, '01-01'),
    tx('after', 100, '01-03', { last4: '1001', channel: { key: 'googlePay' } }),
    tx('reach', 3100, '01-16', { transactionDay: '2027-01-02', last4: '2002' }),
    tx('reset', 100, '02-01'),
    tx('reach2', 2900, '02-01'),
    tx('sameDay', 100, '02-01', { channel: { key: 'samsungPay' } }),
  ];
  const { allocations, pulse } = calculateRewards(rows, options);
  assert.equal(allocations.get('prior').reason, 'registration');
  assert.equal(allocations.get('reach').ratePercent, 0.4);
  assert.equal(allocations.get('after').ratePercent, 5);
  assert.equal(allocations.get('reset').ratePercent, 2.4);
  assert.equal(allocations.get('sameDay').cashback, money('5'));
  assert.equal(pulse.cashback, money('5.2'));
  assert.equal(pulse.periods[0].net, money('3200'));
  assert.equal(pulse.periods[1].remaining, money('97.4'));
  assert.equal(
    explainPulseTransactions(rows, options)[1].reason,
    'monthlyBonus',
  );
  assert.equal(estimatePulseTransaction(rows[1], options).ratePercent, 2.4);
  const unregistered = calculateRewards(rows, { today: options.today });
  assert.equal(unregistered.world.cashback, 0n);
  assert.equal(unregistered.pulse.cashback, 0n);
});

it('每月独立封顶，退款按净额重算，不多扣，重新达标后逐笔与汇总一致', () => {
  const rows = [
    tx('start', 3000, '03-01'),
    tx('large', 5000, '03-02'),
    tx('stillCapped', 500, '03-03', refund),
    tx('belowCap', 1000, '03-04', refund),
    tx('belowThreshold', 3600, '03-05', refund),
    tx('again', 100, '03-06'),
    tx('more', 100, '03-07'),
    tx('next', 3000, '04-01'),
    tx('nextCap', 5000, '04-02'),
  ];
  const { pulse, allocations, totalCny } = calculateRewards(rows, options);
  assert.equal(allocations.get('large').beforeCapCashback, money('250'));
  assert.equal(allocations.get('large').cashback, money('220'));
  assert.equal(allocations.get('stillCapped').monthly, 0n);
  assert.equal(allocations.get('belowCap').monthly, money('9'));
  assert.equal(allocations.get('belowThreshold').monthly, money('91'));
  assert.equal(allocations.get('again').monthly, 0n);
  assert.equal(allocations.get('more').monthly, money('2.6'));
  assert.equal(pulse.cashback, money('102.6'));
  assert.equal(pulse.beforeRefund - pulse.clawback, pulse.cashback);
  assert.equal(
    [...allocations.values()].reduce((s, a) => s + a.cashback - a.clawback, 0n),
    totalCny,
  );
});

it('跨月及跨年按交易日期，入账第 14 天包含，第 15 天及普通渠道、非 Pulse 不计特别奖赏', () => {
  const rows = [
    tx('reach', 3000, '12-31'),
    tx('valid', 100, '12-31', {
      day: '2028-01-14',
      transactionDay: '2027-12-31',
    }),
    tx('late', 200, '12-31', {
      day: '2028-01-15',
      transactionDay: '2027-12-31',
    }),
    tx('standard', 400, '12-31', { channel: { key: 'standard' } }),
    tx('other', 900, '12-31', { ruleId: 'hsbc_red' }),
    tx('fee', 300, '12-31', { category: 'fee' }),
  ];
  assert.equal(calculateRewards(rows, options).pulse.cashback, 0n);
  const result = calculateRewards(rows, {
    ...options,
    today: '2028-01-15',
    year: '2027',
  });
  assert.equal(result.pulse.cashback, money('2.6'));
  assert.equal(result.allocations.get('late').reason, 'latePosting');
  assert.equal(result.pulse.current.net, money('3100'));
  assert.equal(result.includedCount, 4);
  const next = calculateRewards(
    [tx('future', 5000, '01-01', { day: '2028-01-01' })],
    { ...options, today: '2028-01-15' },
  );
  assert.equal(next.totalCny, money('20'));
});

it('澳门币按港币入账 1:1 参与，普通港币排除，CSV 分列人民币特别奖赏及退款', () => {
  const parse = (currency) =>
    parseStandardCsv(
      [
        'day,description,amount,currency,direction,channel',
        '2027-05-01,HK,5000,HKD,debit,applePay',
        '2027-05-02,MAINLAND,3000,CNY,debit,unionpayQr',
        '2027-05-03,MACAU,200,' + currency + ',debit,macauMop',
        '2027-05-04,RETURN,100,HKD,credit,macauMop',
      ].join('\n'),
      'synthetic.csv',
      { bankId: 'hsbc', cardId: 'hsbc_pulse' },
    ).transactions;
  assert.throws(() => parse('CNY'), /港币/);
  const rows = parse('HKD');
  const result = calculateRewards(rows, { ...options, hkdCnyRate: 0.9 });
  assert.equal(result.pulse.periods[4].net, money('3100'));
  assert.equal(result.pulse.cashback, money('2.60'));
  assert.equal(result.world.hkd, money('2'));
  assert.equal(result.allocations.get(rows[2].id).cashback, money('4.80'));
  assert.equal(result.allocations.get(rows[2].id).specialCny, money('5.20'));
  const csv = exportToSafeCsv(rows, undefined, {
    pulseAllocations: result.allocations,
  });
  assert.match(csv, /"2.6%","5.20","5.20"/);
  assert.match(csv, /"2.6%","-2.60","-2.60"/);
  assert.equal(calculateRewards(rows, options).totalCny, null);
});

it('赏世界按港币上限分配，特别奖赏不占年度额度，修正预览与主界面相同', () => {
  const rows = [tx('reach', 90000, '01-03'), tx('after', 100, '01-04')];
  const result = calculateRewards(rows, { ...options, hkdCnyRate: 0.9 });
  assert.equal(result.world.used, money('100000'));
  assert.equal(result.world.cashback, money('1800'));
  assert.equal(result.allocations.get('after').annual, 0n);
  assert.equal(result.pulse.cashback, money('2.60'));
  const before = {
    ...emptyWorkspace(),
    transactions: rows,
    pulse2027: options.pulse2027,
  };
  const after = {
    ...before,
    transactions: [rows[0], { ...rows[1], channel: { key: 'standard' } }],
  };
  const [change] = previewReviewRewards(
    before,
    after,
    [{ before: rows[1] }],
    '2026-12-23',
    {
      year: '2027',
      today: '2027-12-31',
    },
  );
  assert.equal(change.previous - change.next, money('2.60'));
});

it('登记日期可单独随加密草稿恢复及清空，拒绝无效日期，兼容旧账本', () => {
  const before = emptyWorkspace();
  const draft = normalizeWorkspace({ ...before, pulse2027: options.pulse2027 });
  assert.ok(hasWorkspaceData(draft));
  assert.ok(hasDraftSettingsChanges(before, draft));
  assert.deepEqual(
    applyDraftTransactionSelection(before, draft, new Set()),
    draft,
  );
  assert.deepEqual(
    applyDraftTransactionSelection(draft, before, new Set()),
    before,
  );
  for (const date of ['2026-10-01', '2027-02-29', 123]) {
    assert.throws(
      () =>
        normalizeWorkspace({ ...before, pulse2027: { registeredOn: date } }),
      /登记日期/,
    );
  }
  for (const [description, key] of [
    ['Google Pay', 'googlePay'],
    ['SAMSUNG-PAY', 'samsungPay'],
    ['Reward+ QR', 'unionpayQr'],
    ['ALIPAY', 'standard'],
  ]) {
    assert.equal(
      HSBC_PULSE_RULE.detectChannel({ currency: 'CNY', description }).key,
      key,
    );
  }
});

it('赏世界额外奖赏最多 2000 RC，缺少汇率标示假设，两个登记日期独立', () => {
  const rows = [tx('first', 110000, '01-05'), tx('second', 100, '01-06')];
  const worldOnly = calculateRewards(rows, {
    ...options,
    pulse2027: { worldFrom: '2027-01-05' },
    hkdCnyRate: 1.2,
  });
  assert.equal(worldOnly.world.cashback, money('2000'));
  assert.equal(worldOnly.world.rewardRemaining, 0n);
  assert.equal(worldOnly.pulse.cashback, 0n);
  const monthlyOnly = calculateRewards(rows, {
    ...options,
    pulse2027: { registeredOn: '2027-01-05' },
  });
  assert.ok(monthlyOnly.world.estimatedFx);
  assert.equal(monthlyOnly.allocations.get('second').ratePercent, 3);
  assert.equal(monthlyOnly.pulse.cashback, money('2.6'));
});

it('每月明细只含合资格交易，按交易日保留每笔处理后的净额、门槛与封顶状态', () => {
  const rows = [
    tx('early', 500, '01-01'),
    tx('cross', 200, '01-04'),
    tx('first', 2800, '01-06', { transactionDay: '2027-01-03' }),
    tx('standard', 300, '01-05', { channel: { key: 'standard' } }),
    tx('capped', 4000, '01-07'),
    tx('zero', 100, '01-07'),
    tx('refund', 100, '01-08', refund),
    tx('drop', 4100, '01-09', refund),
    tx('again', 100, '01-10'),
    tx('macau', 200, '02-03', {
      transactionDay: '2027-01-31',
      currency: 'HKD',
      channel: { key: 'macauMop' },
    }),
    tx('late', 100, '02-15', { transactionDay: '2027-01-31' }),
    tx('next', 50, '02-01'),
  ];
  const { pulse, allocations } = calculateRewards(rows, options);
  const [january, february] = pulse.periods;
  assert.deepEqual(
    january.entries.map(
      ({ transaction, net, wasMet, met, capped, cashback, clawback }) => [
        transaction.id,
        net,
        wasMet,
        met,
        capped,
        cashback,
        clawback,
      ],
    ),
    [
      ['first', money('2800'), false, false, false, 0n, 0n],
      ['cross', money('3000'), false, true, false, 0n, 0n],
      ['capped', money('7000'), true, true, true, money('100'), 0n],
      ['zero', money('7100'), true, true, true, 0n, 0n],
      ['refund', money('7000'), true, true, true, 0n, 0n],
      ['drop', money('2900'), true, false, false, 0n, money('100')],
      ['again', money('3000'), false, true, false, 0n, 0n],
      ['macau', money('3200'), true, true, false, money('5.20'), 0n],
    ],
  );
  assert.equal(january.entries[5].amount, money('-4100'));
  assert.equal(january.entries.at(-1).day, '2027-01-31');
  assert.equal(february.entries.length, 1);
  assert.equal(february.entries[0].net, money('50'));
  assert.equal(february.entries[0].met, false);
  for (const period of pulse.periods) {
    assert.equal(
      period.entries.reduce((sum, row) => sum + row.cashback, 0n),
      period.beforeRefund,
    );
    assert.equal(
      period.entries.reduce((sum, row) => sum + row.clawback, 0n),
      period.clawback,
    );
    for (const row of period.entries)
      assert.equal(
        row.cashback + row.clawback,
        allocations.get(row.transaction.id).monthly,
      );
  }
  const unregistered = calculateRewards(rows, { ...options, pulse2027: {} });
  assert.ok(unregistered.pulse.periods.every((p) => !p.entries.length));
  const summary = calculateRewards(rows, {
    ...options,
    allocateTransactions: false,
  });
  assert.equal(summary.pulse.cashback, pulse.cashback);
  assert.equal(summary.pulse.current.entries, undefined);
});

it('每月未计入原因覆盖各层排除条件，按交易日归月，不改变其他奖赏和原账本', () => {
  const rows = [
    tx('late', 100, '02-15', { transactionDay: '2027-01-31' }),
    tx('prior', 200, '01-01'),
    tx('reach', 3000, '01-02'),
    tx('ordinary', 400, '01-04', { channel: { key: 'standard' } }),
    tx('repayment', 250, '01-04', { ...refund, category: 'repayment' }),
    tx('fee', 24, '01-04', { category: 'fee' }),
    tx('unknown', 300, '01-04', {
      channel: { key: 'standard', uncertain: true },
    }),
    tx('manual', 9000, '01-04'),
    tx('dollar', 13, '01-04', { currency: 'USD' }),
    tx('hkd', 12.34, '01-04', { ...refund, currency: 'HKD' }),
    tx('base', 100, '01-04', refund),
    tx('earlyPosting', 10, '01-04', { transactionDay: '2027-01-05' }),
    tx('day14', 5000, '02-14', { transactionDay: '2027-01-31' }),
    tx('atCap', 100, '01-31'),
    tx('otherBank', 8, '01-01', { bankId: 'other', category: 'fee' }),
    tx('otherCard', 8, '01-01', { ruleId: 'hsbc_red' }),
    tx('previous', 8, '01-01', { transactionDay: '2026-12-31' }),
    tx('futurePosting', 8, '02-16', { transactionDay: '2027-01-31' }),
  ];
  const config = {
    ...options,
    today: '2027-02-15',
    overrides: {
      manual: { channel: 'exclude' },
      base: { refundBaseOnly: true },
    },
  };
  const before = structuredClone(rows);
  const result = calculateRewards(rows, config);
  const { entries, excludedEntries, net, cashback } = result.pulse.periods[0];
  assert.deepEqual(
    entries.map((e) => e.transaction.id),
    ['reach', 'day14', 'atCap'],
  );
  assert.equal(net, money('8100'));
  assert.equal(cashback, money('100'));
  assert.deepEqual(
    excludedEntries.map((e) => [e.transaction.id, e.reason]),
    [
      ['prior', 'beforeRegistration'],
      ['ordinary', 'channel'],
      ['repayment', 'repayment'],
      ['fee', 'fee'],
      ['unknown', 'unknownChannel'],
      ['manual', 'excluded'],
      ['dollar', 'currency'],
      ['hkd', 'hkd'],
      ['base', 'baseOnlyRefund'],
      ['earlyPosting', 'earlyPosting'],
      ['late', 'latePosting'],
    ],
  );
  assert.deepEqual(excludedEntries[0].details, { date: '2027-01-02' });
  assert.equal(excludedEntries[2].amount, money('-250'));
  assert.equal(excludedEntries[7].amount, money('-12.34'));
  assert.deepEqual(excludedEntries.at(-1).details, { days: 15, limit: 14 });
  assert.equal(result.pulse.periods[1].excludedEntries.length, 0);
  assert.equal(result.allocations.get('ordinary').annual, money('8'));
  for (const id of [
    'manual',
    'repayment',
    'fee',
    'dollar',
    'otherCard',
    'otherBank',
    'futurePosting',
    'previous',
  ]) {
    assert.equal(result.allocations.has(id), false, id);
  }
  const summary = calculateRewards(rows, {
    ...config,
    allocateTransactions: false,
  });
  assert.equal(summary.pulse.periods[0].excludedEntries, undefined);
  for (const key of ['base', 'world', 'includedCount', 'pendingCount'])
    assert.deepEqual(result[key], summary[key]);
  assert.equal(result.pulse.cashback, summary.pulse.cashback);
  assert.deepEqual(rows, before);
});

it('未登记时保留整月待核对记录，补填后重新分类，不扩展到其他年度', () => {
  const rows = [tx('shop', 100, '01-02')];
  const { entries, excludedEntries } = calculateRewards(rows, {
    ...options,
    pulse2027: {},
  }).pulse.periods[0];
  assert.equal(entries.length, 0);
  assert.equal(excludedEntries[0].reason, 'notRegistered');
  assert.equal(
    calculateRewards(rows, options).pulse.periods[0].excludedEntries.length,
    0,
  );
  for (const year of ['2026', '2028']) {
    const result = calculateRewards([{ ...rows[0], day: year + '-01-02' }], {
      ...options,
      today: year + '-12-31',
    });
    assert.equal(result.pulse.periods[0].excludedEntries, undefined);
  }
});
