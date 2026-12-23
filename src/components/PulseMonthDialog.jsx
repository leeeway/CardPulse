import React, { useEffect, useRef, useState } from 'react';
import { channelText } from '../core/i18n.js';
import { fromScaledBigInt as money } from '../core/rewards.js';
import TransactionPagination from './TransactionPagination.jsx';

const PAGE_SIZE = 25;

function thresholdLabel({ wasMet, met }) {
  if (met) return wasMet ? '已达标' : '本笔达标';
  return wasMet ? '退款后未达标' : '未达标';
}

export default function PulseMonthDialog({ period, onClose, t }) {
  const dialog = useRef(null);
  const scroller = useRef(null);
  const [page, setPage] = useState(0);
  const count = period.entries.length;
  const pages = Math.ceil(count / PAGE_SIZE);
  const current = Math.min(page, pages - 1);
  const start = current * PAGE_SIZE;
  const rows = period.entries.slice(start, start + PAGE_SIZE);
  const columns = [
    '商户与描述',
    '原币金额',
    '累计净消费',
    '额外返现',
    '退款扣回',
  ];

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
          {period.label} · {t('合资格交易')}
        </h2>
        <button type="button" className="btn btn-ghost" onClick={close}>
          {t('关闭')}
        </button>
      </div>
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
      <div className="pulse-month-scroll" ref={scroller} tabIndex={0}>
        <table aria-label={t('每月特别奖赏')}>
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
                    {refund && <small>{t('退款')}</small>}
                  </td>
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
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {pages > 1 && (
        <TransactionPagination
          label={t('每月合资格交易分页')}
          page={current}
          pageCount={pages}
          range={t('第 {start}–{end} 笔，共 {count} 笔', {
            start: start + 1,
            end: start + rows.length,
            count,
          })}
          onPageChange={(next) => {
            scroller.current.scrollTop = 0;
            setPage(next);
          }}
          t={t}
        />
      )}
    </dialog>
  );
}
