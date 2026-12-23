import { bankOf } from './banks.js';
import { calculateCampaign } from './campaigns.js';
import { calculateRewards } from './rewards.js';

export function previewReviewRewards(
  before,
  after,
  changes,
  today,
  pulseOptions = {},
) {
  const rows = [];
  const add = (key, label, currency, previous, next) => {
    if (previous !== next) rows.push({ key, label, currency, previous, next });
  };
  if (changes.some(({ before: tx }) => bankOf(tx) === 'hsbc')) {
    const estimate = (workspace) =>
      calculateRewards(workspace.transactions, {
        today,
        ...pulseOptions,
        pulse2027: workspace.pulse2027,
        hkdCnyRate: workspace.exchangeRate?.rate,
      });
    const previous = estimate(before);
    const next = estimate(after);
    const cny = ({ base, world, pulse }) =>
      base.cny + (world.cny ?? world.cashback) + pulse.cashback;
    const hkd = ({ base, world }) => base.hkd + (world.hkd ?? 0n);
    add('pulse:cny', 'Pulse', 'CNY', cny(previous), cny(next));
    add('pulse:hkd', 'Pulse', 'HKD', hkd(previous), hkd(next));
  }
  for (const campaign of before.campaigns) {
    if (
      !campaign.registrationConfirmed ||
      !changes.some(
        ({ before: tx }) =>
          bankOf(tx) === campaign.bankId && tx.currency === campaign.currency,
      )
    )
      continue;
    add(
      `campaign:${campaign.id}`,
      campaign.name,
      campaign.currency,
      calculateCampaign(before.transactions, campaign, { today }).cashback,
      calculateCampaign(after.transactions, campaign, { today }).cashback,
    );
  }
  return rows;
}
