import React from 'react';
import { TRANSACTION_PAGE_SIZES } from '../core/preferences.js';

export default function TransactionPagination({
  page,
  pageCount,
  pageSize,
  range,
  footer,
  navigationRef,
  label,
  onPageChange,
  onPageSizeChange,
  t,
}) {
  const previousButton = (
    <button
      type="button"
      className="btn btn-ghost"
      disabled={page === 0}
      onClick={() => onPageChange(page - 1)}
    >
      {t('上一页')}
    </button>
  );
  const nextButton = (
    <button
      type="button"
      className="btn btn-ghost"
      disabled={page === pageCount - 1}
      onClick={() => onPageChange(page + 1)}
    >
      {t('下一页')}
    </button>
  );
  const jumpToPage = (event) => {
    event.preventDefault();
    const nextPage = event.currentTarget.elements.page.valueAsNumber - 1;
    if (
      Number.isInteger(nextPage) &&
      nextPage >= 0 &&
      nextPage < pageCount &&
      nextPage !== page
    )
      onPageChange(nextPage);
  };
  const hasPageSizeControls = Boolean(onPageSizeChange);
  const announceStatus = !footer || pageCount === 1;
  return (
    <nav
      className={
        footer
          ? 'transaction-pagination transaction-pagination-footer'
          : 'transaction-pagination'
      }
      aria-label={label ?? t(footer ? '列表底部交易分页' : '交易分页')}
      ref={navigationRef}
      tabIndex={navigationRef ? -1 : undefined}
    >
      {!hasPageSizeControls && previousButton}
      <span
        className="transaction-page-status"
        aria-live={announceStatus ? 'polite' : undefined}
        aria-atomic={announceStatus ? true : undefined}
      >
        <span>
          {t('第 {page} / {pages} 页', { page: page + 1, pages: pageCount })}
        </span>
        {range && <span className="transaction-page-range">{range}</span>}
      </span>
      {hasPageSizeControls ? (
        <div className="transaction-page-controls">
          <label>
            {t('每页笔数')}
            <select
              value={pageSize}
              onChange={(event) => onPageSizeChange(Number(event.target.value))}
            >
              {TRANSACTION_PAGE_SIZES.map((size) => (
                <option key={size} value={size}>
                  {t('{count} 笔', { count: size })}
                </option>
              ))}
            </select>
          </label>
          {pageCount > 1 && (
            <>
              <form onSubmit={jumpToPage}>
                <label>
                  {t('跳到页码')}
                  <input
                    key={`${page}-${pageCount}-${pageSize}`}
                    type="number"
                    inputMode="numeric"
                    name="page"
                    required
                    min={1}
                    max={pageCount}
                    step={1}
                    defaultValue={page + 1}
                  />
                </label>
                <button type="submit" className="btn btn-ghost">
                  {t('跳转')}
                </button>
              </form>
              <div className="transaction-page-arrows">
                {previousButton}
                {nextButton}
              </div>
            </>
          )}
        </div>
      ) : nextButton}
    </nav>
  );
}
