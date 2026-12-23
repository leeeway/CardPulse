// HSBC Hong Kong, 2027 Pulse Special Reward terms, clauses 2–10 and 23–25.
export const PULSE_2027 = {
  year: '2027',
  monthlyThreshold: 3000n,
  monthlyRewardCap: 100n,
  monthlyPerMille: 26n,
  postingDays: 14,
  worldRewardCap: 2000n,
  cnyChannels: ['applePay', 'unionpayQr', 'googlePay', 'samsungPay'],
};

// Channel detection is independent of a year's registration, thresholds and caps.
// An HKD posting alone cannot confirm an eligible MOP purchase.
export const HSBC_PULSE_RULE = {
  id: 'hsbc_pulse',
  name: 'HSBC Pulse 汇丰脉搏双币信用卡',
  bank: 'HSBC_HK',
  currencies: ['CNY', 'HKD'],
  features: {
    dualCurrency: true,
    supportsApplePay: true,
    supportsUnionPayQR: true,
  },
  channels: {
    standard: { label: '普通人民币消费', pulse: false },
    applePay: { label: 'Apple Pay', pulse: true },
    googlePay: { label: 'Google Pay', pulse: true },
    samsungPay: { label: 'Samsung Pay', pulse: true },
    unionpayQr: { label: 'UnionPay QR', pulse: true },
    macauMop: { label: '澳门币合资格扫码或手机支付（港币入账）', pulse: true },
    exclude: { label: '不计返现', pulse: false },
  },
  allowances: [
    {
      id: 'world_5x',
      through: '2026',
      rate: 0.02,
      currency: 'CNY',
      cap: 100000n,
      period: 'annual',
    },
    {
      id: 'pulse_promo',
      through: '2026',
      rate: 0.02,
      currency: 'CNY',
      cap: 80000n,
      period: 'half_year',
    },
    {
      id: 'world_2027',
      year: PULSE_2027.year,
      rate: 0.02,
      currency: 'HKD',
      cap: 100000n,
      period: 'annual',
      rewardCap: PULSE_2027.worldRewardCap,
    },
    {
      id: 'pulse_2027',
      year: PULSE_2027.year,
      rate: Number(PULSE_2027.monthlyPerMille) / 1000,
      currency: 'CNY',
      threshold: PULSE_2027.monthlyThreshold,
      rewardCap: PULSE_2027.monthlyRewardCap,
      period: 'monthly',
    },
  ],
  detectChannel(transaction) {
    if (transaction.currency !== 'CNY') {
      return { key: 'baseOnly', pulse: false, label: '港币基础返现 (0.4%)' };
    }
    const text =
      `${transaction.description || ''} ${transaction.rawLine || ''} ${transaction.notes?.join(' ') || ''}`.toUpperCase();
    if (/APPLE[\s-]*PAY/.test(text)) {
      return { key: 'applePay', pulse: true, label: 'Apple Pay' };
    }
    if (/GOOGLE[\s-]*PAY/.test(text)) {
      return { key: 'googlePay', pulse: true, label: 'Google Pay' };
    }
    if (/SAMSUNG[\s-]*PAY/.test(text)) {
      return { key: 'samsungPay', pulse: true, label: 'Samsung Pay' };
    }
    if (
      /(?:UNION\s*PAY|银联|銀聯|云闪付|雲閃付|REWARD\+)/.test(text) &&
      /\bQR\b|二维码|二維碼/.test(text)
    ) {
      return { key: 'unionpayQr', pulse: true, label: 'UnionPay QR' };
    }
    const recognized = /TENPAY|ALIPAY|UNION\s*PAY/.test(text);
    return {
      key: 'standard',
      pulse: false,
      uncertain: !recognized,
      label: recognized ? '普通移动支付/银联' : '待确认渠道',
    };
  },
};
