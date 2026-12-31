import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ChevronRight, Download } from 'lucide-react';
import { download } from '../download.js';
import { exportMonthlyExclusionsCsv, exportMonthlyExclusionTotalsCsv } from '../core/monthly-exclusions-csv.js';
import {
  cardSuffix,
  exclusionChannel,
  exclusionReasonLabel,
  summarizeMonthlyExclusionsByChannel,
  summarizeMonthlyExclusionsByReason,
  exclusionCount,
  filterMonthlyExclusions,
  summarizeMonthlyExclusions,
} from '../core/explanation-filters.js';
import { TRANSACTION_PAGE_SIZES, TRANSACTION_SORT } from '../core/preferences.js';
import { channelText } from '../core/i18n.js';
import {
  fromScaledBigInt as money,
  MONTHLY_EXCLUSIONS,
} from '../core/rewards.js';
import TransactionAmountFilter from './TransactionAmountFilter.jsx';
import TransactionDateRange from './TransactionDateRange.jsx';
import TransactionPagination from './TransactionPagination.jsx';

const DEFAULT_PAGE_SIZE = TRANSACTION_PAGE_SIZES[0];
const SORT_LABELS = {
  [TRANSACTION_SORT.ORIGINAL]: '原顺序',
  [TRANSACTION_SORT.DATE_ASC]: '交易日期（升序）',
  [TRANSACTION_SORT.DATE_DESC]: '交易日期（降序）',
  [TRANSACTION_SORT.AMOUNT_ASC]: '原币金额（升序）',
  [TRANSACTION_SORT.AMOUNT_DESC]: '原币金额（降序）',
};
const CATEGORY_LABELS = { spend: '消费', credit: '退款', repayment: '还款', fee: '费用' };
const DEFAULT_GROUP_FILTERS = {
  category: 'all',
  channel: 'all',
  query: '',
  from: '',
  to: '',
  last4: 'all',
  minimum: '',
  maximum: '',
};
const DEFAULT_FILTERS = {
  ...DEFAULT_GROUP_FILTERS,
  reason: 'all',
  currency: '',
};

function hasActiveFilters(values, defaults) {
  return Object.keys(defaults).some((key) => values[key] !== defaults[key]);
}

function CountFilter({ label, value, allLabel, total, counts, optionLabel, onChange, t }) {
  return (
    <label className="field">
      <span>{t(label)}</span>
      <select aria-label={t(label)} value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="all">
          {t(allLabel)} · {t('{count} 笔', { count: total })}
        </option>
        {Array.from(counts, ([key, count]) => (
          <option key={key} value={key}>
            {optionLabel(key)} · {t('{count} 笔', { count })}
          </option>
        ))}
      </select>
    </label>
  );
}

function CardSuffixFilter({ last4, results, onChange, t }) {
  return (
    <CountFilter
      label="卡号末四位"
      value={last4}
      allLabel="全部卡片"
      total={results.cardTotal}
      counts={results.cardCounts}
      optionLabel={(suffix) => suffix === 'missing' ? t('末四位未记录') : suffix}
      onChange={onChange}
      t={t}
    />
  );
}

function ExclusionFilters({ filters, results, onChange, t }) {
  const { reason, query, from, to, last4, currency, minimum, maximum } =
    filters;
  const showCards = results.cardCounts.size > 1;
  return (
    <>
      <div
        className={
          showCards
            ? 'pulse-exclusion-filters pulse-exclusion-cards'
            : 'pulse-exclusion-filters'
        }
      >
        <label className="field">
          <span>{t('未计入原因')}</span>
          <select
            aria-label={t('未计入原因')}
            value={reason}
            onChange={(event) =>
              onChange({ ...filters, reason: event.target.value })
            }
          >
            <option value="all">
              {t('全部原因')} · {t('{count} 笔', { count: results.total })}
            </option>
            {Array.from(results.reasonCounts, ([key, count]) => (
              <option key={key} value={key}>
                {t(exclusionReasonLabel(key))} ·{' '}
                {t('{count} 笔', { count })}
              </option>
            ))}
          </select>
        </label>
        {showCards && (
          <CardSuffixFilter
            last4={last4}
            results={results}
            onChange={(last4) => onChange({ ...filters, last4 })}
            t={t}
          />
        )}
        <label className="field">
          <span>{t('商户与描述')}</span>
          <input
            type="search"
            autoComplete="off"
            placeholder={t('按商户与描述搜索')}
            value={query}
            onChange={(event) =>
              onChange({ ...filters, query: event.target.value })
            }
          />
        </label>
        <button
          className="btn btn-secondary"
          type="button"
          disabled={!hasActiveFilters(filters, DEFAULT_FILTERS)}
          onClick={() => onChange(DEFAULT_FILTERS)}
        >
          {t('重置筛选')}
        </button>
      </div>
      <TransactionDateRange
        className="pulse-exclusion-filters pulse-exclusion-dates"
        from={from}
        to={to}
        showHint={false}
        error={results.dateError}
        onChange={(from, to) => onChange({ ...filters, from, to })}
        t={t}
      />
      <TransactionAmountFilter
        className="pulse-exclusion-filters pulse-exclusion-amounts"
        currency={currency}
        minimum={minimum}
        maximum={maximum}
        error={results.amountError}
        hint="缺交易日时用记账日。原币金额含上下限，退款按绝对值匹配。"
        onChange={(patch) => onChange({ ...filters, ...patch })}
        t={t}
      />
    </>
  );
}

function ExclusionTotals({ totals, t }) {
  if (!totals.length) return null;
  return (
    <section
      className="pulse-exclusion-totals"
      aria-label={t('全部匹配交易金额汇总')}
      aria-live="polite"
      aria-atomic="true"
    >
      {totals.map(({ currency, spend, refunds, net }) => (
        <div key={currency}>
          <strong>{currency}</strong>
          <span>{t('消费')} {money(spend)}</span>
          <span>{t('退款')} {money(refunds)}</span>
          <strong>{t('净额')} {money(net)}</strong>
        </div>
      ))}
    </section>
  );
}

function ReasonTotals({ entries, month, onSelect, returnTo, t }) {
  const [expanded, setExpanded] = useState(Boolean(returnTo));
  const totals = useMemo(() => summarizeMonthlyExclusionsByReason(entries), [entries]);
  return (
    <details
      className="pulse-reason-totals"
      open={expanded}
      onToggle={(event) => setExpanded(event.currentTarget.open)}
    >
      <summary>{t('按未计入原因汇总')}</summary>
      <button
        type="button"
        className="btn btn-secondary"
        disabled={!totals.length}
        onClick={() => download(
          exportMonthlyExclusionTotalsCsv(month, totals, t, { byReason: true }),
          `CardPulse_Pulse_${month}_excluded_by_reason.csv`,
          'text/csv;charset=utf-8;',
        )}
      >
        <Download size={14} aria-hidden="true" />
        {t('导出原因汇总 CSV')}
      </button>
      <ul aria-live="polite">
        {totals.map((row) => (
          <li key={row.reason + ':' + row.currency}>
            <button
              type="button"
              autoFocus={returnTo?.reason === row.reason && returnTo.currency === row.currency}
              onClick={() => onSelect(row)}
            >
              <strong>{t(exclusionReasonLabel(row.reason))} · {row.currency}</strong>
              <span>{t('{count} 笔', { count: exclusionCount(row) })}</span>
              <span>{t('消费')} {money(row.spend)}</span>
              <span>{t('退款')} {money(row.refunds)}</span>
              <strong>{t('净额')} {money(row.net)}</strong>
              <ChevronRight size={14} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}

function ChannelTotals({ entries, month, reason, t }) {
  const totals = useMemo(() => summarizeMonthlyExclusionsByChannel(entries), [entries]);
  const exportTotals = () => {
    const rows = totals.map((row) => ({ ...row, reason }));
    download(
      exportMonthlyExclusionTotalsCsv(month, rows, t, { byReason: true, byChannel: true }),
      `CardPulse_Pulse_${month}_excluded_by_channel.csv`,
      'text/csv;charset=utf-8;',
    );
  };
  return (
    <details className="pulse-channel-totals">
      <summary>{t('按支付渠道汇总')}</summary>
      <button
        type="button"
        className="btn btn-secondary"
        disabled={!totals.length}
        onClick={exportTotals}
      >
        <Download size={14} aria-hidden="true" />
        {t('导出渠道汇总 CSV')}
      </button>
      <ul aria-live="polite">
        {totals.map((row) => (
          <li key={row.channel + ':' + row.currency}>
            <div className="pulse-channel-title">
              <strong>{t(channelText(row.channel))} · {row.currency}</strong>
              <span>{t('{count} 笔', { count: exclusionCount(row) })}</span>
            </div>
            <div className="pulse-channel-amounts">
              <span>{t('消费')} {money(row.spend)}</span>
              <span>{t('退款')} {money(row.refunds)}</span>
              <strong>{t('净额')} {money(row.net)}</strong>
            </div>
            <div className="pulse-channel-counts muted">
              {Object.entries(CATEGORY_LABELS).map(([key, label]) => (
                <span key={key}>{t(label)} {t('{count} 笔', { count: row.counts[key] })}</span>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </details>
  );
}

function thresholdLabel({ wasMet, met }) {
  if (met) return wasMet ? '已达标' : '本笔达标';
  return wasMet ? '退款后未达标' : '未达标';
}

export default function PulseMonthDialog({
  period,
  initialExcluded,
  groupView,
  onGroupViewChange,
  excludedPageSize,
  onExcludedPageSizeChange,
  sort,
  onSortChange,
  onClose,
  t,
}) {
  const dialog = useRef(null);
  const scroller = useRef(null);
  const [showExcluded, setShowExcluded] = useState(initialExcluded);
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  // Filters and page belong to this visit only.
  const [group, setGroup] = useState(null);
  const [returnTo, setReturnTo] = useState(null);
  const openGroup = ({ reason, currency }) => {
    setGroup({ ...DEFAULT_GROUP_FILTERS, reason, currency, page: 0 });
  };
  const backToSummary = () => {
    setReturnTo({ reason: group.reason, currency: group.currency });
    setGroup(null);
  };
  const activeSort = group ? groupView.sort : sort;
  const activeReason = group?.reason ?? filters.reason;
  const activeCurrency = group?.currency ?? filters.currency;
  const results = useMemo(
    () => filterMonthlyExclusions(period.excludedEntries, {
      ...filters, reason: activeReason, currency: activeCurrency, sort: activeSort,
    }),
    [period.excludedEntries, filters, activeReason, activeCurrency, activeSort],
  );
  // Apply group filters to the monthly matches so clearing them never widens the parent scope.
  const { query, from, to, last4, category, channel, minimum, maximum } = group ?? DEFAULT_GROUP_FILTERS;
  const groupOpen = group !== null;
  const groupResults = useMemo(
    () => groupOpen
      ? filterMonthlyExclusions(results.rows, { query, from, to, last4, category, channel, minimum, maximum })
      : results,
    [results, groupOpen, query, from, to, last4, category, channel, minimum, maximum],
  );
  const matchedRows = groupResults.rows;
  const totals = useMemo(
    () => summarizeMonthlyExclusions(matchedRows),
    [matchedRows],
  );
  const [pageByView, setPageByView] = useState({
    entries: 0,
    excludedEntries: 0,
  });
  const eligibleCount = period.entries.length;
  const excludedCount = period.excludedEntries?.length || 0;
  const excluded = excludedCount > 0 && (showExcluded || !eligibleCount);
  const view = excluded ? 'excludedEntries' : 'entries';
  const inGroup = excluded && groupOpen;
  const entries = excluded ? matchedRows : period.entries;
  const count = entries.length;
  const pageSize = inGroup ? groupView.pageSize : excluded ? excludedPageSize : DEFAULT_PAGE_SIZE;
  const pages = Math.max(1, Math.ceil(count / pageSize));
  const current = Math.min(inGroup ? group.page : pageByView[view], pages - 1);
  const start = current * pageSize;
  const rows = entries.slice(start, start + pageSize);
  const columns = excluded
    ? ['商户与描述', '原币金额', '未计入原因']
    : ['商户与描述', '原币金额', '累计净消费', '额外返现', '退款扣回'];

  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);

  const close = () => {
    dialog.current.close();
    onClose();
  };

  const changePage = (next, groupChanges = {}) => {
    scroller.current.scrollTop = 0;
    if (inGroup) {
      setGroup({ ...group, ...groupChanges, page: next });
      return;
    }
    setPageByView((previous) => ({ ...previous, [view]: next }));
  };

  const changeExcludedPageSize = (size) => {
    if (inGroup) onGroupViewChange({ ...groupView, pageSize: size });
    else onExcludedPageSizeChange(size);
    changePage(0);
  };

  return (
    <dialog
      ref={dialog}
      className="modal-content review-dialog pulse-month-dialog"
      aria-labelledby="pulse-month-title"
      onKeyDown={(event) => {
        // Repeated native dialog cancel events can become non-cancelable in Chromium.
        if (inGroup && event.key === 'Escape' && !event.nativeEvent.isComposing) {
          event.preventDefault();
          backToSummary();
        }
      }}
      onCancel={(event) => {
        event.preventDefault();
        if (inGroup) backToSummary();
        else close();
      }}
    >
      <div className="modal-header">
        <h2 id="pulse-month-title">
          {period.label} · {t(excluded ? '未计入特别奖赏' : '合资格交易')}
        </h2>
        {excluded && (
          <div className="pulse-exclusion-export">
            <button
              type="button"
              className="btn btn-secondary"
              aria-label={t('导出未计入交易 CSV')}
              title={t('按当前排序导出全部匹配交易（明文 CSV）')}
              disabled={!count}
              onClick={() =>
                download(
                  exportMonthlyExclusionsCsv(entries, t),
                  `CardPulse_Pulse_${period.label}_excluded.csv`,
                  'text/csv;charset=utf-8;',
                )
              }
            >
              <Download size={14} aria-hidden="true" />
              <span>{t('明细 CSV')}</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              aria-label={t('导出未计入交易汇总 CSV')}
              title={t('按币种导出全部匹配交易的金额和笔数（明文 CSV）')}
              disabled={!count}
              onClick={() =>
                download(
                  exportMonthlyExclusionTotalsCsv(period.label, totals, t),
                  `CardPulse_Pulse_${period.label}_excluded_summary.csv`,
                  'text/csv;charset=utf-8;',
                )
              }
            >
              <Download size={14} aria-hidden="true" />
              <span>{t('汇总 CSV')}</span>
            </button>
          </div>
        )}
        <button type="button" className="btn btn-ghost" onClick={close}>
          {t('关闭')}
        </button>
      </div>
      {eligibleCount > 0 && excludedCount > 0 && (
        <div
          className="pulse-month-views"
          role="group"
          aria-label={t('每月特别奖赏')}
        >
          <button
            type="button"
            className="btn"
            aria-pressed={!excluded}
            onClick={() => {
              setReturnTo(null);
              setShowExcluded(false);
            }}
          >
            {t('合资格 {count} 笔', { count: eligibleCount })}
          </button>
          <button
            type="button"
            className="btn"
            aria-pressed={excluded}
            onClick={() => setShowExcluded(true)}
          >
            {t('未计入 {count} 笔', { count: excludedCount })}
          </button>
        </div>
      )}
      {excluded ? (
        <>
          {inGroup ? (
            <>
              <div className="pulse-group-header">
                <button type="button" className="btn btn-secondary" autoFocus onClick={backToSummary}>
                  <ArrowLeft size={14} aria-hidden="true" />
                  {t('返回原因汇总')}
                </button>
                <strong>{t(exclusionReasonLabel(group.reason))} · {group.currency}</strong>
                <button
                  type="button"
                  className="btn btn-ghost pulse-group-reset"
                  disabled={!hasActiveFilters(group, DEFAULT_GROUP_FILTERS)}
                  onClick={() => changePage(0, DEFAULT_GROUP_FILTERS)}
                >
                  {t('清空全部筛选')}
                </button>
              </div>
              <div className="pulse-group-filters">
                <CountFilter
                  label="交易类型"
                  value={category}
                  allLabel="全部类型"
                  total={exclusionCount(groupResults)}
                  counts={Object.entries(groupResults.counts)}
                  optionLabel={(key) => t(CATEGORY_LABELS[key])}
                  onChange={(category) => changePage(0, { category })}
                  t={t}
                />
                <CountFilter
                  label="支付渠道"
                  value={channel}
                  allLabel="全部渠道"
                  total={groupResults.channelTotal}
                  counts={groupResults.channelCounts}
                  optionLabel={(key) => t(channelText(key))}
                  onChange={(channel) => changePage(0, { channel })}
                  t={t}
                />
                <CardSuffixFilter
                  last4={last4}
                  results={groupResults}
                  onChange={(last4) => changePage(0, { last4 })}
                  t={t}
                />
                <div className="pulse-group-search">
                  <input
                    type="search"
                    autoComplete="off"
                    aria-label={t('在组内搜索商户或交易描述')}
                    placeholder={t('在组内搜索商户或交易描述')}
                    value={group.query}
                    onChange={(event) => changePage(0, { query: event.target.value })}
                  />
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={!group.query}
                    onClick={() => changePage(0, { query: '' })}
                  >
                    {t('清空搜索')}
                  </button>
                </div>
              </div>
              <TransactionDateRange
                className="pulse-exclusion-filters pulse-exclusion-dates"
                from={from}
                to={to}
                showHint={false}
                error={groupResults.dateError}
                onChange={(from, to) => changePage(0, { from, to })}
                t={t}
              />
              <TransactionAmountFilter
                amountOnly
                className="pulse-exclusion-filters pulse-group-amounts"
                minimum={minimum}
                maximum={maximum}
                error={groupResults.amountError}
                hint="缺交易日时用记账日。原币金额含上下限，退款按绝对值匹配。"
                onChange={(patch) => changePage(0, patch)}
                t={t}
              />
            </>
          ) : (
            <ExclusionFilters
              filters={filters}
              results={results}
              t={t}
              onChange={(next) => {
                setReturnTo(null);
                setFilters(next);
                changePage(0);
              }}
            />
          )}
          <div className="pulse-exclusion-results">
            <p className="small muted" aria-live="polite">
              {inGroup
                ? t('组内匹配 {count} 笔，共 {total} 笔。汇总不含还款和费用。', {
                    count, total: results.rows.length,
                  })
                : t('匹配 {count} 笔，共 {total} 笔。汇总不含还款和费用。', {
                    count, total: excludedCount,
                  })}
            </p>
            <label>
              {t('排序')}
              <select
                value={activeSort}
                onChange={(event) => {
                  const nextSort = event.target.value;
                  if (inGroup) onGroupViewChange({ ...groupView, sort: nextSort });
                  else onSortChange(nextSort);
                  changePage(0);
                }}
              >
                {Object.entries(SORT_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {t(label)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <ExclusionTotals totals={totals} t={t} />
        </>
      ) : (
        <>
          <div className="pulse-month-summary">
            <span>{t('{count} 笔', { count })} · CNY</span>
            <span>
              {t('额外返现')} {money(period.beforeRefund)}
            </span>
            <span>
              {t('退款扣回')} {money(-period.clawback)}
            </span>
            <strong>
              {t('净奖赏')} {money(period.cashback)}
            </strong>
          </div>
          <p className="small muted">
            {t(
              '每笔交易后更新累计净消费。满 3,000 元后从下一笔起计奖，每月净奖赏上限为 100 奖赏钱。',
            )}
          </p>
        </>
      )}
      <div
        key={inGroup ? 'group' : view}
        className="pulse-month-scroll"
        ref={scroller}
        tabIndex={0}
      >
        {inGroup && (
          <ChannelTotals entries={entries} month={period.label} reason={group.reason} t={t} />
        )}
        {excluded && !inGroup && (
          <ReasonTotals entries={entries} month={period.label} onSelect={openGroup} returnTo={returnTo} t={t} />
        )}
        {!count && (
          <p className="small muted pulse-exclusion-empty">
            {t('此范围没有记录')}
          </p>
        )}
        <table
          hidden={!count}
          className={excluded ? 'pulse-month-exclusions' : undefined}
          aria-label={t(excluded ? '未计入特别奖赏' : '每月特别奖赏')}
        >
          <thead>
            <tr>
              {columns.map((column) => (
                <th scope="col" key={column}>
                  {t(column)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((entry) => {
              const {
                transaction: tx,
                day,
                amount,
                net,
                capped,
                cashback,
                clawback,
              } = entry;
              const refund = tx.direction === 'credit';
              const suffix = cardSuffix(tx);
              return (
                <tr key={tx.id}>
                  <td>
                    <strong>{tx.description}</strong>
                    <small>
                      {day}
                      {!tx.transactionDay && ` · ${t('按记账日期')}`}
                      {day !== tx.day && ` · ${t('记账日期')} ${tx.day}`}
                    </small>
                    <small>
                      {t(channelText(excluded ? exclusionChannel(tx) : tx.channel?.key))}
                      {suffix !== 'missing'
                        ? ` · •••• ${suffix}`
                        : excluded &&
                          results.cardCounts.size > 1 &&
                          ` · ${t('末四位未记录')}`}
                      {!excluded && tx.channel?.uncertain && ` · ${t('待确认渠道')}`}
                    </small>
                  </td>
                  <td data-label={t(columns[1])}>
                    {tx.currency} {money(amount)}
                    {refund && (
                      <small>
                        {t(tx.category === 'repayment' ? '还款' : '退款')}
                      </small>
                    )}
                  </td>
                  {excluded ? (
                    <td
                      className="pulse-month-reason"
                      data-label={t(columns[2])}
                    >
                      {t(MONTHLY_EXCLUSIONS[entry.reason], entry.details)}
                    </td>
                  ) : (
                    <>
                      <td data-label={t(columns[2])}>
                        {money(net)}
                        <small className={entry.met ? 'pulse-met' : undefined}>
                          {t(thresholdLabel(entry))}
                        </small>
                      </td>
                      <td data-label={t(columns[3])}>
                        {refund ? '—' : money(cashback)}
                        {capped && <small>{t('已封顶')}</small>}
                      </td>
                      <td data-label={t(columns[4])}>
                        {refund ? money(-clawback) : '—'}
                      </td>
                    </>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {(excluded ? count > 0 : pages > 1) && (
        <TransactionPagination
          label={t(excluded ? '每月未计入交易分页' : '每月合资格交易分页')}
          page={current}
          pageCount={pages}
          pageSize={pageSize}
          onPageSizeChange={excluded ? changeExcludedPageSize : undefined}
          range={t('第 {start}–{end} 笔，共 {count} 笔', {
            start: start + 1,
            end: start + rows.length,
            count,
          })}
          onPageChange={changePage}
          t={t}
        />
      )}
    </dialog>
  );
}
