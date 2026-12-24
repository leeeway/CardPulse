import React, { useId } from 'react';

export default function TransactionDateRange({
  from,
  to,
  error,
  onChange,
  disabled,
  showHint = true,
  className,
  t,
}) {
  const errorId = useId();
  return (
    <>
      <div className={className} role="group" aria-label={t('按交易日期筛选')}>
        <label className="field">
          <span>{t('交易起始日期')}</span>
          <input
            type="date"
            value={from}
            max={to || undefined}
            disabled={disabled}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? errorId : undefined}
            onChange={(event) => onChange(event.target.value, to)}
          />
        </label>
        <label className="field">
          <span>{t('交易截止日期')}</span>
          <input
            type="date"
            value={to}
            min={from || undefined}
            disabled={disabled}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? errorId : undefined}
            onChange={(event) => onChange(from, event.target.value)}
          />
        </label>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={disabled || (!from && !to)}
          onClick={() => onChange('', '')}
        >
          {t('清空日期筛选')}
        </button>
      </div>
      {showHint && (
        <p className="muted small">{t('没有交易日期时，按记账日期筛选。')}</p>
      )}
      {error && (
        <p className="error" id={errorId} role="alert">
          {t(error)}
        </p>
      )}
    </>
  );
}
