import React, { useEffect, useRef, useState } from 'react';
import { channelText } from '../core/i18n.js';
import {
  fromScaledBigInt as money,
  MONTHLY_EXCLUSIONS,
} from '../core/rewards.js';
import TransactionPagination from './TransactionPagination.jsx';

const PAGE_SIZE = 25;

function thresholdLabel({ wasMet, met }) {
  if (met) return wasMet ? '已达标' : '本笔达标';
  return wasMet ? '退款后未达标' : '未达标';
}

export default function PulseMonthDialog({
  period,
  initialExcluded,
  onClose,
  t,
}) {
  const dialog = useRef(null);
  const scroller = useRef(null);
  const [showExcluded, setShowExcluded] = useState(initialExcluded);
  const [pageByView, setPageByView] = useState({
    entries: 0,
    excludedEntries: 0,
  });
  const eligibleCount = period.entries.length;
  const excludedCount = period.excludedEntries?.length || 0;
  const excluded = excludedCount > 0 && (showExcluded || !eligibleCount);
  const view = excluded ? 'excludedEntries' : 'entries';
  const count = period[view].length;
  const pages = Math.ceil(count / PAGE_SIZE);
  const current = Math.min(pageByView[view], pages - 1);
  const start = current * PAGE_SIZE;
  const rows = period[view].slice(start, start + PAGE_SIZE);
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

  return (
    <dialog
      ref={dialog}
      className="modal-content review-dialog pulse-month-dialog"
      aria-labelledby="pulse-month-title"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <div className="modal-header">
        <h2 id="pulse-month-title">
          {period.label} · {t(excluded ? '未计入特别奖赏' : '合资格交易')}
        </h2>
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
            onClick={() => setShowExcluded(false)}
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
        <p className="small muted">
          {t('这 {count} 笔未参与当月累计，其他奖赏单独计算。', {
            count,
          })}
        </p>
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
        key={view}
        className="pulse-month-scroll"
        ref={scroller}
        tabIndex={0}
      >
        <table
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
                      {t(channelText(tx.channel?.key))}
                      {tx.last4 && ` · •••• ${tx.last4}`}
                      {tx.channel?.uncertain && ` · ${t('待确认渠道')}`}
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
      {pages > 1 && (
        <TransactionPagination
          label={t(excluded ? '每月未计入交易分页' : '每月合资格交易分页')}
          page={current}
          pageCount={pages}
          range={t('第 {start}–{end} 笔，共 {count} 笔', {
            start: start + 1,
            end: start + rows.length,
            count,
          })}
          onPageChange={(next) => {
            scroller.current.scrollTop = 0;
            setPageByView({ ...pageByView, [view]: next });
          }}
          t={t}
        />
      )}
    </dialog>
  );
}
