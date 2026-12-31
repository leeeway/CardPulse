import React, { useCallback, useState } from 'react';
import {
  explainPulseTransactions,
  PULSE_REASONS,
  fromScaledBigInt,
} from '../core/rewards.js';
import TransactionExplanations from './TransactionExplanations.jsx';
import PulseMonthDialog from './PulseMonthDialog.jsx';

export default function PulseBreakdown({
  result, transactions, rate, t, groupView, onGroupViewChange,
  excludedPageSize, onExcludedPageSizeChange, exclusionSort, onExclusionSortChange,
}) {
  const getEntries = useCallback(
    () =>
      explainPulseTransactions(transactions, {
        today: result.today,
        year: result.year,
        allocations: result.allocations,
      }),
    [transactions, result],
  );
  const money = (value, currency = 'CNY') =>
    value === null ? t('待折算') : `${currency} ${fromScaledBigInt(value)}`;
  const net = (gross, refunds) => (gross > refunds ? gross - refunds : 0n);
  return (
    <div className="pulse-breakdown">
      <details className="pulse-calculation-details">
        <summary>{t('Pulse 计算明细')}</summary>
        <p className="muted small">
          {t('估算截止日')}：{result.today} ·{' '}
          {t(result.pulse.monthly ? '按交易日期' : '按记账日期')}
        </p>
        <div className="pulse-calculation-grid">
          <Calculation
            title="人民币基础返现"
            t={t}
            rows={[
              ['匹配消费总额', money(result.base.cnyGross)],
              ['匹配退款总额', money(result.base.cnyRefunds)],
              [
                '退款后净消费',
                money(net(result.base.cnyGross, result.base.cnyRefunds)),
              ],
              ['回赠比例', '0.4%'],
              ['本期预计奖赏', money(result.base.cny)],
            ]}
          />
          <Calculation
            title="港币基础返现"
            t={t}
            rows={[
              ['匹配消费总额', money(result.base.hkdGross, 'HKD')],
              ['匹配退款总额', money(result.base.hkdRefunds, 'HKD')],
              [
                '退款后净消费',
                money(net(result.base.hkdGross, result.base.hkdRefunds), 'HKD'),
              ],
              ['回赠比例', '0.4%'],
              ['本期预计奖赏', money(result.base.hkd, 'HKD')],
              ['参考汇率', rate ? `1 HKD ≈ ${rate} CNY` : t('未设置')],
              ['人民币折算', money(result.base.hkdConvertedCny)],
            ]}
          />
          {result.pulse.active && (
            <Calculation
              title="赏世界年度额外奖赏"
              t={t}
              rows={[
                ['消费上限', money(result.world.cap, 'HKD')],
                ['参与计奖消费', money(result.world.used, 'HKD')],
                ['剩余消费额度', money(result.world.remaining, 'HKD')],
                [
                  '剩余奖赏',
                  fromScaledBigInt(result.world.rewardRemaining) +
                    ' / 2,000 RC',
                ],
                [
                  '本期预计奖赏',
                  money(result.world.cny) +
                    ' / ' +
                    money(result.world.hkd, 'HKD'),
                ],
                ['人民币折算', money(result.world.cashback)],
              ]}
            />
          )}
          {!result.pulse.monthly && (
            <>
              <Calculation
                title="赏世界年度额外奖赏"
                t={t}
                rows={[
                  ['匹配消费总额', money(result.world.gross)],
                  ['匹配退款总额', money(result.world.refunds)],
                  ['消费上限', money(result.world.cap)],
                  ['参与计奖消费', money(result.world.used)],
                  ['剩余消费额度', money(result.world.remaining)],
                  ['封顶后扣回前奖赏', money(result.world.beforeRefund)],
                  ['本期退款扣回', money(result.world.clawback)],
                  ['本期预计奖赏', money(result.world.cashback)],
                ]}
              />
              <section className="period-calculation">
                <h4>{t('Pulse 半年额外奖赏')}</h4>
                {result.pulse.periods.map((period) => (
                  <div className="pulse-half" key={period.label}>
                    <h5>
                      {result.year} · {t(period.label)}
                    </h5>
                    <dl>
                      {[
                        ['匹配消费总额', money(period.gross)],
                        ['消费上限', money(period.cap)],
                        ['参与计奖消费', money(period.used)],
                        ['剩余消费额度', money(period.remaining)],
                        ['封顶后扣回前奖赏', money(period.beforeRefund)],
                      ].map(([label, value]) => (
                        <div key={label}>
                          <dt>{t(label)}</dt>
                          <dd>{value}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                ))}
                <dl>
                  {[
                    ['两半年扣回前合计', money(result.pulse.beforeRefund)],
                    ['本年度匹配退款', money(result.pulse.refunds)],
                    ['本年度退款扣回', money(result.pulse.clawback)],
                    ['本年预计专属奖赏', money(result.pulse.cashback)],
                  ].map(([label, value]) => (
                    <div key={label}>
                      <dt>{t(label)}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            </>
          )}
        </div>
        {result.pulse.active && (
          <MonthlyBreakdown
            pulse={result.pulse}
            groupView={groupView}
            onGroupViewChange={onGroupViewChange}
            excludedPageSize={excludedPageSize}
            onExcludedPageSizeChange={onExcludedPageSizeChange}
            exclusionSort={exclusionSort}
            onExclusionSortChange={onExclusionSortChange}
            t={t}
          />
        )}
        {!result.pulse.monthly && (
          <p className="notice-inline">
            {t(
              '当前模型先合并两半年封顶后的奖赏，再按本年度匹配退款扣回；不追溯退款原单，退款不回补额度。',
            )}
          </p>
        )}
        <p className="muted small">
          {t(
            '内置规则仅作估算，未确认渠道会保留提醒；显示金额舍入可能产生尾差。',
          )}
        </p>
      </details>
      <TransactionExplanations
        getEntries={getEntries}
        matchedCount={result.includedCount}
        reasonLabels={PULSE_REASONS}
        title="Pulse 逐笔说明"
        description="排除记录显示首个不满足的条件。逐笔封顶后返现及退款扣回可在交易列表查看。"
        t={t}
      />
    </div>
  );
}
function Calculation({ title, rows, t }) {
  return (
    <section className="period-calculation">
      <h4>{t(title)}</h4>
      <dl>
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{t(label)}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function MonthlyRow({ period, open, t }) {
  const { label, entries, excludedEntries } = period;
  const eligible = entries?.length || 0;
  const excluded = excludedEntries?.length || 0;
  const canOpen = eligible + excluded > 0;
  return (
    <tr
      className={canOpen ? 'pulse-month-link' : undefined}
      onClick={canOpen ? () => open({ label, excluded: !eligible }) : undefined}
    >
      <th scope="row">
        {label}
        {eligible > 0 && (
          <button
            type="button"
            aria-haspopup="dialog"
            aria-label={t('查看 {month} 合资格交易，共 {count} 笔', {
              month: label,
              count: eligible,
            })}
          >
            {t('合资格 {count} 笔', { count: eligible })} ›
          </button>
        )}
        {excluded > 0 && (
          <button
            type="button"
            aria-haspopup="dialog"
            aria-label={t('查看 {month} 未计入特别奖赏的交易，共 {count} 笔', {
              month: label,
              count: excluded,
            })}
            onClick={(event) => {
              event.stopPropagation();
              open({ label, excluded: true });
            }}
          >
            {t('未计入 {count} 笔', { count: excluded })} ›
          </button>
        )}
      </th>
      {[
        period.net,
        period.toThreshold,
        period.rewardable,
        period.clawback,
        period.cashback,
        period.remaining,
      ].map((value, i) => (
        <td key={i}>{fromScaledBigInt(value)}</td>
      ))}
    </tr>
  );
}

function MonthlyBreakdown({
  pulse, t, groupView, onGroupViewChange, excludedPageSize, onExcludedPageSizeChange, exclusionSort, onExclusionSortChange,
}) {
  const [detail, setDetail] = useState(null);
  const selected = pulse.periods.find(
    (period) => period.label === detail?.label,
  );
  return (
    <section>
      <h4>{t('每月特别奖赏')} · CNY</h4>
      <div className="pulse-months">
        <table>
          <thead>
            <tr>
              {[
                '月份',
                '合资格净消费',
                '距门槛',
                '达标后计奖消费',
                '本期退款扣回',
                '本期预计奖赏',
                '剩余奖赏',
              ].map((title) => (
                <th key={title} scope="col">
                  {t(title)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pulse.periods
              .filter((p) => p.label <= pulse.current.label)
              .map((p) => (
                <MonthlyRow key={p.label} period={p} open={setDetail} t={t} />
              ))}
          </tbody>
        </table>
      </div>
      {selected &&
        (selected.entries?.length > 0 ||
          selected.excludedEntries?.length > 0) && (
          <PulseMonthDialog
            key={selected.label}
            period={selected}
            initialExcluded={detail.excluded}
            groupView={groupView ?? { sort: exclusionSort, pageSize: excludedPageSize }}
            onGroupViewChange={onGroupViewChange}
            excludedPageSize={excludedPageSize}
            onExcludedPageSizeChange={onExcludedPageSizeChange}
            sort={exclusionSort}
            onSortChange={onExclusionSortChange}
            onClose={() => setDetail(null)}
            t={t}
          />
        )}
      <p className="notice-inline">
        {t(
          '按同一持卡人合并计算。登记日起，内地或澳门合资格签账须在交易日起 14 天内入账。同日按工作区顺序，缺少交易日期时用记账日期。',
        )}
      </p>
      <p className="muted small">
        {t(
          '支持 Apple Pay、Google Pay、Samsung Pay 和 Reward+ 或云闪付银联二维码。澳门币合资格交易请在港币记录中手动标记，特别奖赏按港币 1:1 计算。',
        )}
      </p>
      <p className="muted small">
        {t(
          '请核实商户地区及交易资格。退款按当月扣减，不追溯原单。赏世界按参考汇率估算港币额度，退款不回补年度额度。',
        )}
      </p>
    </section>
  );
}
