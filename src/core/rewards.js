import { PULSE_2027 } from './rules/hsbc_pulse.js';
/**
 * 信用卡返现与额度精算引擎
 * 采用 BigInt 放大 100,000 倍（十万分之一元）消除浮点误差
 */

import { decimalUnits } from './reconciliation.js';

export const SCALE = 100000n;
export const ANNUAL_CAP = 100000n * SCALE;
export const PULSE_HALF_YEAR_CAP = 80000n * SCALE;
const FX_SCALE = 10000000000n;
const BASE_PER_MILLE = 4n;
const BONUS_PER_MILLE = 20n;

const nonnegative = (val) => (val > 0n ? val : 0n);
const minBigInt = (a, b) => (a < b ? a : b);
const rewardAtRate = (amount, perMille) => (amount * perMille) / 1000n;
const halfOfYear = (day) => (day.slice(5, 7) < '07' ? 0 : 1);

export function toScaledBigInt(amountStr) {
  if (!amountStr) return 0n;
  return decimalUnits(amountStr, 5);
}

export function fromScaledBigInt(scaled) {
  const roundedCents = ((scaled < 0n ? -scaled : scaled) + 500n) / 1000n;
  const whole = roundedCents / 100n;
  const fraction = String(roundedCents % 100n).padStart(2, '0');
  return `${scaled < 0n && roundedCents > 0n ? '-' : ''}${whole}.${fraction}`;
}

export function getHongKongDate(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Hong_Kong',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

/**
 * 计算奖赏额度池（额度扣减、封顶与退款扣回）
 */
function computePool(gross, refunds, cap) {
  const used = minBigInt(gross, cap);
  const beforeRefund = rewardAtRate(used, BONUS_PER_MILLE);
  const clawback = minBigInt(
    beforeRefund,
    rewardAtRate(refunds, BONUS_PER_MILLE),
  );
  return {
    gross,
    cap,
    used,
    refunds,
    remaining: cap - used,
    overCap: nonnegative(gross - cap),
    beforeRefund,
    clawback,
    cashback: beforeRefund - clawback,
    progress: cap > 0n ? (Number(used) / Number(cap)) * 100 : 0,
  };
}

/**
 * 计算指定卡片集合的返现
 */
export function calculateRewards(
  transactions,
  {
    today = getHongKongDate(),
    hkdCnyRate = null,
    overrides = {},
    allocateTransactions = false,
    year = today.slice(0, 4),
    pulse2027 = {},
  } = {},
) {
  const modern = year >= PULSE_2027.year;

  let cnyGross = 0n,
    cnyRefunds = 0n;
  let hkdGross = 0n,
    hkdRefunds = 0n;
  let pulseGross = 0n,
    worldRefunds = 0n,
    pulseRefunds = 0n;
  const pulseHalfSpend = [0n, 0n];

  let includedCount = 0;
  let pendingCount = 0;
  const matchedTransactions = allocateTransactions || modern ? [] : null;
  const auditMonthly = allocateTransactions && year === PULSE_2027.year;

  for (const tx of transactions) {
    const match = matchPulseTransaction(tx, today, overrides, year);
    if (match.pending) pendingCount++;
    // Keep even non-reward rows in the monthly audit's stable date order.
    // They must never enter the spend pools or per-transaction allocations.
    if (
      match.included ||
      (auditMonthly && match.reason !== 'outsideYear' && isPulseTransaction(tx))
    ) {
      matchedTransactions?.push({ transaction: tx, ...match });
    }
    if (!match.included) continue;
    const { amount, isCredit, isPulseEligible, refundBaseOnly } = match;
    includedCount++;

    if (tx.currency === 'HKD') {
      if (isCredit) hkdRefunds += amount;
      else hkdGross += amount;
      continue;
    }

    if (tx.currency === 'CNY') {
      if (isCredit) {
        cnyRefunds += amount;
        if (!modern && !refundBaseOnly) {
          worldRefunds += amount;
          if (isPulseEligible) pulseRefunds += amount;
        }
      } else {
        cnyGross += amount;
        if (!modern && isPulseEligible) {
          pulseGross += amount;
          pulseHalfSpend[halfOfYear(tx.day)] += amount;
        }
      }
    }
  }

  // 基础返现：0.4%
  const cnyBase = rewardAtRate(
    nonnegative(cnyGross - cnyRefunds),
    BASE_PER_MILLE,
  );
  const hkdBase = rewardAtRate(
    nonnegative(hkdGross - hkdRefunds),
    BASE_PER_MILLE,
  );

  const validRate =
    typeof hkdCnyRate === 'number' &&
    Number.isFinite(hkdCnyRate) &&
    hkdCnyRate > 0;
  const rateBig = validRate
    ? BigInt(Math.round(hkdCnyRate * Number(FX_SCALE)))
    : null;
  const toCny = (hkd) =>
    hkd === 0n
      ? 0n
      : rateBig
        ? (hkd * rateBig + FX_SCALE / 2n) / FX_SCALE
        : null;
  const hkdConvertedCny = toCny(hkdBase);
  const baseTotalCny =
    hkdConvertedCny === null ? null : cnyBase + hkdConvertedCny;
  const { world, pulse } = modern
    ? calculateMonthlyRewards(
        matchedTransactions,
        today,
        year,
        pulse2027,
        rateBig,
        toCny,
        allocateTransactions,
      )
    : calculateLegacyRewards({
        today,
        year,
        cnyGross,
        worldRefunds,
        pulseGross,
        pulseHalfSpend,
        pulseRefunds,
      });

  const totalCny =
    baseTotalCny === null || world.cashback === null
      ? null
      : baseTotalCny + world.cashback + pulse.cashback;

  const result = {
    today,
    year,
    includedCount,
    pendingCount,
    base: {
      cny: cnyBase,
      hkd: hkdBase,
      hkdConvertedCny,
      totalCny: baseTotalCny,
      cnyGross,
      cnyRefunds,
      hkdGross,
      hkdRefunds,
    },
    world,
    pulse,
    totalCny,
  };
  return allocateTransactions
    ? {
        ...result,
        allocations: allocatePulseTransactions(matchedTransactions, result),
      }
    : result;
}

function calculateLegacyRewards({
  today,
  year,
  cnyGross,
  worldRefunds,
  pulseGross,
  pulseHalfSpend,
  pulseRefunds,
}) {
  const midYear = `${year}-07-01`;
  // 赏世界 5x（额外 2%，年上限 10 万）
  const world = computePool(cnyGross, worldRefunds, ANNUAL_CAP);

  // PULSE 专属内地奖赏（额外 2%，半年各 8 万）
  const halfIdx = today < midYear ? 0 : 1;
  const periods = pulseHalfSpend.map((gross, idx) => ({
    ...computePool(gross, 0n, PULSE_HALF_YEAR_CAP),
    label: idx === 0 ? '上半年' : '下半年',
  }));

  const pulseBeforeRefund = periods.reduce(
    (sum, p) => sum + p.beforeRefund,
    0n,
  );
  const pulseClawback = minBigInt(
    pulseBeforeRefund,
    rewardAtRate(pulseRefunds, BONUS_PER_MILLE),
  );
  const pulse = {
    ...periods[halfIdx],
    periods,
    annualGross: pulseGross,
    refunds: pulseRefunds,
    beforeRefund: pulseBeforeRefund,
    clawback: pulseClawback,
    cashback: pulseBeforeRefund - pulseClawback,
    nextReset: halfIdx === 0 ? midYear : `${Number(year) + 1}-01-01`,
  };

  return { world, pulse };
}

// Each row gets the change in a pool's cumulative reward at full precision.
function allocateByAmount(rewardForTotal) {
  let total = 0n;
  let previous = 0n;
  return (amount) => {
    total += amount;
    const next = rewardForTotal(total);
    const allocated = next - previous;
    previous = next;
    return allocated;
  };
}

function allocatePulseTransactions(matchedTransactions, result) {
  const spend = (used, rate) =>
    allocateByAmount((total) => rewardAtRate(minBigInt(used, total), rate));
  const baseRefund = (gross) => {
    const grossReward = rewardAtRate(gross, BASE_PER_MILLE);
    return allocateByAmount(
      (total) =>
        grossReward - rewardAtRate(nonnegative(gross - total), BASE_PER_MILLE),
    );
  };
  const bonusRefund = (clawback) =>
    allocateByAmount((total) =>
      minBigInt(clawback, rewardAtRate(total, BONUS_PER_MILLE)),
    );

  const baseSpends = {
    CNY: spend(result.base.cnyGross, BASE_PER_MILLE),
    HKD: spend(result.base.hkdGross, BASE_PER_MILLE),
  };
  const baseRefunds = {
    CNY: baseRefund(result.base.cnyGross),
    HKD: baseRefund(result.base.hkdGross),
  };
  let annualSpend, annualRefund, halfYearSpends, halfYearRefund;
  if (!result.pulse.monthly) {
    annualSpend = spend(result.world.used, BONUS_PER_MILLE);
    annualRefund = bonusRefund(result.world.clawback);
    halfYearSpends = result.pulse.periods.map(({ used }) =>
      spend(used, BONUS_PER_MILLE),
    );
    halfYearRefund = bonusRefund(result.pulse.clawback);
    // The monthly path already sorted by transaction date.
    matchedTransactions.sort((left, right) =>
      left.transaction.day.localeCompare(right.transaction.day),
    );
  }
  const allocations = new Map();
  for (const match of matchedTransactions) {
    if (!match.included) continue;
    const { transaction, amount, isCredit, isPulseEligible, refundBaseOnly } =
      match;
    const { id, currency, day } = transaction;
    const base = (isCredit ? baseRefunds : baseSpends)[currency](amount);
    if (result.pulse.monthly) {
      const { annual, monthly, annualRate, monthlyRate, reason } = match;
      // Macau MOP purchases settle in HKD, while the special reward goes to the CNY account.
      const rate =
        BASE_PER_MILLE + annualRate + (currency === 'CNY' ? monthlyRate : 0n);
      const total = base + annual + (currency === 'CNY' ? monthly : 0n);
      allocations.set(id, {
        base,
        annual,
        monthly,
        reason,
        ratePercent: Number(rate) / 10,
        beforeCapCashback: rewardAtRate(isCredit ? -amount : amount, rate),
        cashback: isCredit ? 0n : total,
        clawback: isCredit ? total : 0n,
        ...(currency === 'HKD' &&
          match.macau && {
            specialRatePercent: Number(monthlyRate) / 10,
            specialCny: isCredit ? -monthly : monthly,
            beforeCapSpecialCny: rewardAtRate(
              isCredit ? -amount : amount,
              monthlyRate,
            ),
          }),
      });
      continue;
    }
    const eligibleForBonus =
      currency === 'CNY' && !(isCredit && refundBaseOnly);
    const annual = eligibleForBonus
      ? (isCredit ? annualRefund : annualSpend)(amount)
      : 0n;
    const halfYear =
      eligibleForBonus && isPulseEligible
        ? (isCredit ? halfYearRefund : halfYearSpends[halfOfYear(day)])(amount)
        : 0n;
    const total = base + annual + halfYear;
    const { ratePercent, cashback: beforeCapCashback } = estimateBeforeCap(
      currency,
      match,
    );
    allocations.set(id, {
      base,
      annual,
      halfYear,
      ratePercent,
      beforeCapCashback,
      cashback: isCredit ? 0n : total,
      clawback: isCredit ? total : 0n,
    });
  }
  return allocations;
}

export const PULSE_REASONS = {
  baseOnly: '仅计基础奖赏',
  annualOnly: '计入基础及赏世界奖赏',
  registration: '特别奖赏未登记或交易早于登记日',
  latePosting: '记账日期不在交易日起 14 天内',
  threshold: '累计月消费，达标后下一笔起计奖',
  monthlyBonus: '已达标，适用每月特别奖赏',
  monthlyRefund: '扣减当月合资格消费及相应特别奖赏',
  outsideYear: '不在本年度估算日期内',
  category: '还款或费用不计奖赏',
  unsupportedCard: '不适用 Pulse 内置模型',
  currency: '币种不适用 Pulse 内置模型',
  excluded: '已设为不计奖赏',
  cnyPulseSpend: '计入人民币基础、年度及半年额外奖赏',
  cnyStandardSpend: '计入人民币基础及年度额外奖赏',
  cnyPulseRefund: '扣回人民币基础、年度及半年额外奖赏',
  cnyStandardRefund: '扣回人民币基础及年度额外奖赏',
  baseOnlyRefund: '仅扣回人民币基础返现',
  hkdSpend: '仅计入港币基础返现',
  hkdRefund: '仅扣回港币基础返现',
};
export function isPulseTransaction({ bankId, ruleId }) {
  return (!bankId || bankId === 'hsbc') && (!ruleId || ruleId === 'hsbc_pulse');
}

function matchPulseTransaction(tx, today, overrides, year = today.slice(0, 4)) {
  const day = year >= PULSE_2027.year ? tx.transactionDay || tx.day : tx.day;
  let reason,
    pending = false;
  if (!tx.day || day.slice(0, 4) !== year || day > today || tx.day > today)
    reason = 'outsideYear';
  else if (['repayment', 'fee'].includes(tx.category)) reason = 'category';
  else if (!isPulseTransaction(tx)) {
    reason = 'unsupportedCard';
    pending = true;
  } else if (!['CNY', 'HKD'].includes(tx.currency)) {
    reason = 'currency';
    pending = true;
  }
  if (reason)
    return {
      included: false,
      reason,
      pending,
      day: day || null,
      period: null,
    };
  const amount = toScaledBigInt(tx.amount);
  const override = overrides[tx.id] || {};
  const channel = override.channel || tx.channel?.key || 'standard';
  if (channel === 'exclude')
    return {
      included: false,
      reason: 'excluded',
      pending: false,
      day,
      period: null,
    };
  const isCredit = tx.direction === 'credit';
  const isPulseEligible = ['applePay', 'unionpayQr'].includes(channel);
  const refundBaseOnly = Boolean(override.refundBaseOnly);
  const uncertain = Boolean(tx.channel?.uncertain && !override.channel);
  if (tx.currency === 'HKD') reason = isCredit ? 'hkdRefund' : 'hkdSpend';
  else if (isCredit && refundBaseOnly) reason = 'baseOnlyRefund';
  else if (isCredit)
    reason = isPulseEligible ? 'cnyPulseRefund' : 'cnyStandardRefund';
  else reason = isPulseEligible ? 'cnyPulseSpend' : 'cnyStandardSpend';
  return {
    included: true,
    reason,
    pending: uncertain,
    uncertain,
    day,
    ...(year >= PULSE_2027.year && { channel }),
    period:
      tx.currency === 'CNY' && isPulseEligible && !isCredit
        ? `${year}-H${halfOfYear(tx.day) + 1}`
        : year,
    amount,
    isCredit,
    isPulseEligible,
    refundBaseOnly,
  };
}

function estimateBeforeCap(
  currency,
  { amount, isCredit, isPulseEligible, refundBaseOnly },
) {
  const bonuses =
    currency === 'CNY' && !(isCredit && refundBaseOnly)
      ? isPulseEligible
        ? 2n
        : 1n
      : 0n;
  const perMille = BASE_PER_MILLE + bonuses * BONUS_PER_MILLE;
  const cashback = rewardAtRate(amount, perMille);
  return {
    ratePercent: Number(perMille) / 10,
    cashback: isCredit ? -cashback : cashback,
  };
}

/** Estimate a transaction in its original currency before allocating caps or netting refunds. */
export function estimatePulseTransaction(transaction, options = {}) {
  const {
    today = getHongKongDate(),
    year = today.slice(0, 4),
    overrides = {},
  } = options;
  const match = matchPulseTransaction(transaction, today, overrides, year);
  if (!match.included) return { included: false, reason: match.reason };
  if (year >= PULSE_2027.year) {
    // A single purchase has no preceding spend to qualify it for the monthly reward.
    const { allocations } = calculateRewards([transaction], {
      ...options,
      allocateTransactions: true,
    });
    const { ratePercent, beforeCapCashback } = allocations.get(transaction.id);
    return { included: true, ratePercent, cashback: beforeCapCashback };
  }
  return { included: true, ...estimateBeforeCap(transaction.currency, match) };
}

export function explainPulseTransactions(transactions, options = {}) {
  const {
    today = getHongKongDate(),
    year = today.slice(0, 4),
    overrides = {},
  } = options;
  const allocations =
    year >= PULSE_2027.year
      ? options.allocations ||
        calculateRewards(transactions, {
          ...options,
          allocateTransactions: true,
        }).allocations
      : null;
  return transactions.map((transaction) => {
    const {
      amount,
      isCredit,
      isPulseEligible,
      refundBaseOnly,
      channel,
      ...explanation
    } = matchPulseTransaction(transaction, today, overrides, year);
    if (allocations && explanation.included) {
      explanation.reason = allocations.get(transaction.id).reason;
      explanation.period = explanation.day.slice(0, 7);
    }
    return { transaction, ...explanation };
  });
}

const WORLD_REWARD_CAP = PULSE_2027.worldRewardCap * SCALE;
const MONTHLY_THRESHOLD = PULSE_2027.monthlyThreshold * SCALE;
const MONTHLY_REWARD_CAP = PULSE_2027.monthlyRewardCap * SCALE;
const MONTHLY_RATE = PULSE_2027.monthlyPerMille;

export const MONTHLY_EXCLUSIONS = {
  repayment: '还款不计入消费',
  fee: '费用不计入消费',
  currency: PULSE_REASONS.currency,
  excluded: PULSE_REASONS.excluded,
  baseOnlyRefund: '退款设为仅扣回基础返现',
  hkd: '港币交易未标记为合资格澳门币消费',
  channel: '支付渠道不符合特别奖赏条件',
  unknownChannel: '未识别到合资格支付渠道，请核对',
  notRegistered: '未填写特别奖赏登记日',
  beforeRegistration: '交易早于登记日 {date}',
  earlyPosting: '记账日期早于交易日期，请核对',
  latePosting: '交易后第 {days} 天入账，超过 {limit} 天期限',
};

function excludeMonthly(period, match, reason, details) {
  if (!period.excludedEntries) return;
  const { transaction, day } = match;
  const amount = match.amount ?? toScaledBigInt(transaction.amount);
  period.excludedEntries.push({
    transaction,
    day,
    amount: transaction.direction === 'credit' ? -amount : amount,
    reason,
    details,
  });
}

// 2027 special reward terms, clauses 2–10. The qualifying purchase itself
// never earns a bonus. A refund reduces the month's net qualifying spend and
// rewardable spend, then the RC cap is applied again.
function applyMonthlyReward(match, period, registeredOn) {
  const { day, amount, isCredit, transaction, channel, macau } = match;
  if (
    !macau &&
    !(
      transaction.currency === 'CNY' && PULSE_2027.cnyChannels.includes(channel)
    )
  ) {
    const reason =
      transaction.currency === 'HKD'
        ? 'hkd'
        : match.uncertain || !transaction.channel?.key
          ? 'unknownChannel'
          : 'channel';
    return excludeMonthly(period, match, reason);
  }
  if (!registeredOn || day < registeredOn) {
    match.reason = 'registration';
    return registeredOn
      ? excludeMonthly(period, match, 'beforeRegistration', {
          date: registeredOn,
        })
      : excludeMonthly(period, match, 'notRegistered');
  }
  const delay = (Date.parse(transaction.day) - Date.parse(day)) / 86400000;
  if (delay < 0 || delay > PULSE_2027.postingDays) {
    match.reason = 'latePosting';
    return delay < 0
      ? excludeMonthly(period, match, 'earlyPosting')
      : excludeMonthly(period, match, 'latePosting', {
          days: delay,
          limit: PULSE_2027.postingDays,
        });
  }
  const wasMet = period.net >= MONTHLY_THRESHOLD;
  if (isCredit) {
    match.reason = 'monthlyRefund';
    period.refunds += amount;
    if (period.rewardable > 0n) match.monthlyRate = MONTHLY_RATE;
    period.rewardable = nonnegative(period.rewardable - amount);
  } else {
    if (wasMet) {
      match.reason = 'monthlyBonus';
      match.monthlyRate = MONTHLY_RATE;
      period.rewardable += amount;
    } else {
      match.reason = 'threshold';
    }
    period.gross += amount;
  }
  period.net = nonnegative(period.gross - period.refunds);
  period.toThreshold = nonnegative(MONTHLY_THRESHOLD - period.net);
  const reward = minBigInt(
    MONTHLY_REWARD_CAP,
    rewardAtRate(period.rewardable, MONTHLY_RATE),
  );
  match.monthly = isCredit
    ? period.cashback - reward
    : reward - period.cashback;
  if (isCredit) period.clawback += match.monthly;
  else period.beforeRefund += match.monthly;
  period.cashback = reward;
  period.remaining = MONTHLY_REWARD_CAP - reward;

  // Capture the exact post-transaction state before the next match changes it.
  // An eligible row can earn zero at the threshold, at the cap or on a refund.
  period.entries?.push({
    transaction,
    day,
    amount: isCredit ? -amount : amount,
    net: period.net,
    wasMet,
    met: period.toThreshold === 0n,
    capped: period.remaining === 0n,
    cashback: isCredit ? 0n : match.monthly,
    clawback: isCredit ? match.monthly : 0n,
  });
}

function calculateMonthlyRewards(
  matches,
  today,
  year,
  settings,
  rateBig,
  toCny,
  allocateTransactions,
) {
  const active = year === PULSE_2027.year;
  const periods = Array.from({ length: 12 }, (_, i) => ({
    label: `${year}-${String(i + 1).padStart(2, '0')}`,
    gross: 0n,
    refunds: 0n,
    net: 0n,
    toThreshold: MONTHLY_THRESHOLD,
    rewardable: 0n,
    cashback: 0n,
    remaining: MONTHLY_REWARD_CAP,
    beforeRefund: 0n,
    clawback: 0n,
    ...(allocateTransactions && { entries: [] }),
    ...(active && allocateTransactions && { excludedEntries: [] }),
  }));
  const world = {
    used: 0n,
    cap: ANNUAL_CAP,
    cny: 0n,
    hkd: 0n,
    remaining: ANNUAL_CAP,
    estimatedFx: !rateBig,
    rewardRemaining: WORLD_REWARD_CAP,
  };
  const fx = rateBig || FX_SCALE;
  // Use the transaction date, retaining ledger order for ties. This also
  // handles late-posted purchases from the preceding calendar month.
  matches.sort((a, b) => a.day.localeCompare(b.day));
  for (const match of matches) {
    const { day, amount, isCredit, transaction, refundBaseOnly } = match;
    const period = periods[Number(day.slice(5, 7)) - 1];
    if (!match.included) {
      excludeMonthly(
        period,
        match,
        match.reason === 'category' ? transaction.category : match.reason,
      );
      continue;
    }
    const cny = transaction.currency === 'CNY';
    match.macau = !cny && match.channel === 'macauMop';
    match.annual = match.annualRate = match.monthly = match.monthlyRate = 0n;
    match.reason = 'baseOnly';
    if (!active) continue;
    if (isCredit && refundBaseOnly) {
      excludeMonthly(period, match, 'baseOnlyRefund');
      continue;
    }
    if (
      (cny || match.macau) &&
      settings.worldFrom &&
      day >= settings.worldFrom
    ) {
      match.reason = 'annualOnly';
      match.annualRate = BONUS_PER_MILLE;
      const account = cny ? 'cny' : 'hkd';
      if (isCredit) {
        match.annual = minBigInt(
          world[account],
          rewardAtRate(amount, BONUS_PER_MILLE),
        );
        world[account] -= match.annual;
      } else {
        const hkd = cny ? (amount * FX_SCALE + fx / 2n) / fx : amount;
        const used = minBigInt(hkd, world.remaining);
        const original =
          used === hkd ? amount : cny ? (used * fx) / FX_SCALE : used;
        match.annual = minBigInt(
          world.rewardRemaining,
          rewardAtRate(original, BONUS_PER_MILLE),
        );
        world.rewardRemaining -= match.annual;
        world.used += used;
        world.remaining -= used;
        world[account] += match.annual;
      }
    }
    applyMonthlyReward(match, period, settings.registeredOn);
  }
  world.progress = (Number(world.used) / Number(world.cap)) * 100;
  const converted = toCny(world.hkd);
  world.cashback = converted === null ? null : world.cny + converted;
  const current =
    periods[year < today.slice(0, 4) ? 11 : Number(today.slice(5, 7)) - 1];
  const sum = (key) =>
    periods.reduce((total, period) => total + period[key], 0n);
  const pulse = {
    monthly: true,
    active,
    periods,
    current,
    progress: (Number(current.cashback) / Number(MONTHLY_REWARD_CAP)) * 100,
    refunds: sum('refunds'),
    beforeRefund: sum('beforeRefund'),
    clawback: sum('clawback'),
    cashback: sum('cashback'),
  };
  return { world, pulse };
}
