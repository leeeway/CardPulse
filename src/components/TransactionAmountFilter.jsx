import React, { useId } from 'react';
import { EMPTY_AMOUNT_FILTER } from '../core/transaction-amounts.js';

export default function TransactionAmountFilter({
  className,
  hint = '按原币金额匹配，包含最低和最高金额。',
  amountOnly = false,
  currency,
  minimum,
  maximum,
  error,
  onChange,
  disabled,
  t,
}) {
  const errorId = useId();
  return (
    <>
      <div
        className={className}
        role="group"
        aria-label={t(amountOnly ? '按原币金额筛选' : '按币种和金额筛选')}
      >
        {!amountOnly && (
          <label className="field">
            <span>{t('币种')}</span>
            <select
              aria-label={t('币种')}
              value={currency}
              disabled={disabled}
              onChange={(event) => onChange({ currency: event.target.value })}
            >
              <option value="">{t('所有币种')}</option>
              <option value="CNY">{t('人民币 CNY')}</option>
              <option value="HKD">{t('港币 HKD')}</option>
            </select>
          </label>
        )}
        <label className="field">
          <span>{t('最低金额')}</span>
          <input
            type="text"
            inputMode="decimal"
            value={minimum}
            disabled={disabled}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? errorId : undefined}
            onChange={(event) => onChange({ minimum: event.target.value })}
          />
        </label>
        <label className="field">
          <span>{t('最高金额')}</span>
          <input
            type="text"
            inputMode="decimal"
            value={maximum}
            disabled={disabled}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? errorId : undefined}
            onChange={(event) => onChange({ maximum: event.target.value })}
          />
        </label>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={disabled || !((!amountOnly && currency) || minimum || maximum)}
          onClick={() => onChange(amountOnly ? { minimum: '', maximum: '' } : EMPTY_AMOUNT_FILTER)}
        >
          {t(amountOnly ? '清空金额筛选' : '清空币种和金额筛选')}
        </button>
      </div>
      <p className="muted small">{t(hint)}</p>
      {error && (
        <p className="error" id={errorId} role="alert">
          {t(error)}
        </p>
      )}
    </>
  );
}
