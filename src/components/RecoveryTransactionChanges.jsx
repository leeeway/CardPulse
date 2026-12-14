import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { bankOf, cardName, cardsFor, getBank } from '../core/banks.js';
import { isIsoDate } from '../core/campaigns.js';
import { channelText } from '../core/i18n.js';
import { RECOVERY_BATCH_SORT } from '../core/preferences.js';
import { cents } from '../core/reconciliation.js';
import { categoryForTransaction, categoryText } from '../core/review.js';
import { changedTransactionFields } from '../core/recovery-draft.js';
import BatchTransactionPagination from './TransactionPagination.jsx';

const PAGE_SIZE = 25;
const EMPTY_AMOUNT_FILTER = { currency: '', minimum: '', maximum: '' };
const HIDDEN_CLEAR_LABELS = {
  page: '取消本页勾选',
  all: '取消全部隐藏勾选',
};
const BATCH_SORTS = {
  [RECOVERY_BATCH_SORT.ORIGINAL]: { label: '批次原顺序' },
  [RECOVERY_BATCH_SORT.DATE_ASC]: { label: '交易日期（升序）', column: 'date', direction: 'ascending' },
  [RECOVERY_BATCH_SORT.DATE_DESC]: { label: '交易日期（降序）', column: 'date', direction: 'descending' },
  [RECOVERY_BATCH_SORT.AMOUNT_ASC]: { label: '原币金额（升序）', column: 'amount', direction: 'ascending' },
  [RECOVERY_BATCH_SORT.AMOUNT_DESC]: { label: '原币金额（降序）', column: 'amount', direction: 'descending' },
};
const GROUPS = [
  ['added', '新增交易 {count}', '新增'],
  ['changed', '修改交易 {count}', '修改'],
  ['removed', '删除交易 {count}', '删除'],
];
const FIELDS = {
  __proto__: null,
  description: '商户与描述',
  day: '记账日期',
  transactionDay: '交易日期',
  currency: '币种',
  amount: '金额',
  direction: '收支方向',
  category: '分类',
  channel: '支付渠道',
  bankId: '银行',
  ruleId: '卡片',
  last4: '卡号末四位',
  statementId: '结单',
  sources: '文件来源',
  notes: '交易备注',
  rawLine: '结单原文',
  reviewHistory: '修改记录',
};
const SNAPSHOT_FIELDS = Object.keys(FIELDS).filter(
  (field) => !['rawLine', 'reviewHistory', 'statementId'].includes(field),
);

function transactionId(group, row) {
  return group === 'changed' ? row.after.id : row.id;
}

function transactionVersions(group, row) {
  if (group === 'changed') return row;
  return group === 'added' ? { after: row } : { before: row };
}

function transactionDate(transaction) {
  return transaction.transactionDay || transaction.day;
}

function isInTransactionDateRange(transaction, from, to) {
  const date = transactionDate(transaction);
  return (!from || date >= from) && (!to || date <= to);
}

function transactionDateRangeError(from, to) {
  if ((from && !isIsoDate(from)) || (to && !isIsoDate(to))) {
    return '日期须为有效的 YYYY-MM-DD';
  }
  return from && to && from > to ? '起始日期不能晚于结束日期' : '';
}

function transactionAmount(transaction) {
  const sign = transaction.direction === 'credit' ? '−' : '+';
  return `${sign}${transaction.amount} ${transaction.currency}`;
}

function signedTransactionCents(transaction) {
  const amount = cents(transaction.amount);
  return transaction.direction === 'credit' ? -amount : amount;
}

function parseAmountBound(value) {
  if (!value.trim()) return null;
  try {
    const amount = cents(value);
    return amount >= 0n ? amount : undefined;
  } catch {
    return undefined;
  }
}

function transactionAmountRangeError(minimumCents, maximumCents) {
  if (minimumCents === undefined || maximumCents === undefined) {
    return '金额须为非负数，最多两位小数。';
  }
  return minimumCents !== null && maximumCents !== null && minimumCents > maximumCents
    ? '最低金额不能高于最高金额。'
    : '';
}

function currencyAmountMatcher(currency, minimumCents, maximumCents) {
  return (transaction) => {
    if (currency && transaction.currency !== currency) return false;
    if (minimumCents === null && maximumCents === null) return true;
    const amount = cents(transaction.amount);
    return (minimumCents === null || amount >= minimumCents) &&
      (maximumCents === null || amount <= maximumCents);
  };
}

function bankLabel(bankId, locale) {
  const bank = getBank(bankId);
  return (locale === 'zh-TW' ? bank?.traditional : bank?.name) || bankId;
}

function transactionBankCards(...groups) {
  const cardsByBank = new Map();
  for (const transactions of groups) {
    for (const transaction of transactions) {
      const bankId = bankOf(transaction);
      if (!cardsByBank.has(bankId)) cardsByBank.set(bankId, new Set());
      cardsByBank.get(bankId).add(transaction.ruleId || '');
    }
  }
  return [...cardsByBank];
}

function bankCardMatcher(bank, card) {
  const [cardBank, cardRule] = card ? JSON.parse(card) : [];
  const effectiveBank = bank || cardBank;
  return (transaction) =>
    (!effectiveBank || bankOf(transaction) === effectiveBank) &&
    (cardRule === undefined || (transaction.ruleId || '') === cardRule);
}

function literal(value) {
  if (value == null) return '—';
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

function channelName(channel, t) {
  if (!channel) return '—';
  return channel.uncertain ? t('待确认渠道') : t(channelText(channel.key));
}

function fieldValue(tx, field, statements, locale, t) {
  const value = tx[field];
  switch (field) {
    case 'direction':
      return t(value === 'credit' ? '入账 / 退款 / 还款' : '支出');
    case 'category':
      return t(categoryText(categoryForTransaction(tx)));
    case 'channel':
      return channelName(value, t);
    case 'bankId':
      return bankLabel(bankOf(tx), locale);
    case 'ruleId':
      return value ? t(cardName(value)) : '—';
    case 'statementId':
      return statements.find(({ id }) => id === value)?.fileName || literal(value);
    case 'notes':
      return value?.join('\n') || '—';
    case 'sources':
      return value?.map(({ fileName, page, row }) => {
        if (row) return `${fileName} · ${t('CSV 第 {row} 行', { row })}`;
        if (page) return `${fileName} · ${t('PDF 第 {page} 页', { page })}`;
        return fileName;
      }).join('\n') || '—';
    case 'reviewHistory':
      return value?.map(({ at, before, after }) => {
        const describe = (item) => `${t(categoryText(item.category))} · ${channelName(item.channel, t)}`;
        return `${new Date(at).toLocaleString(locale)} · ${describe(before)} → ${describe(after)}`;
      }).join('\n') || '—';
    default:
      return value === '' ? '—' : literal(value);
  }
}

function TransactionDetails({ before, after, savedStatements, draftStatements, locale, t }) {
  const isModified = Boolean(before && after);
  const fields = isModified ? changedTransactionFields(before, after) : SNAPSHOT_FIELDS;
  return (
    <table className="recovery-transaction-fields">
      <thead>
        <tr>
          <th scope="col">{t('字段')}</th>
          {before && <th scope="col">{t('正式账本')}</th>}
          {after && <th scope="col">{t('恢复草稿')}</th>}
        </tr>
      </thead>
      <tbody>
        {fields.map((field) => {
          let saved = before && fieldValue(before, field, savedStatements, locale, t);
          let draft = after && fieldValue(after, field, draftStatements, locale, t);
          // Distinguish a storage-only change when both formatted values agree.
          if (isModified && saved === draft) {
            saved = JSON.stringify(before[field]) ?? '—';
            draft = JSON.stringify(after[field]) ?? '—';
          }
          return (
            <tr key={field}>
              <th scope="row">{FIELDS[field] ? t(FIELDS[field]) : field}</th>
              {before && <td>{saved}</td>}
              {after && <td>{draft}</td>}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function TransactionChangeRow({
  group,
  row,
  kind,
  checked,
  busy,
  expanded,
  onChange,
  onToggle,
  ...details
}) {
  const { t } = details;
  const { before, after } = transactionVersions(group, row);
  const transaction = after || before;
  const day = transactionDate(transaction);
  const previousDay = before && after ? transactionDate(before) : day;
  return (
    <li>
      <div className="recovery-transaction-row">
        <input
          type="checkbox"
          aria-label={t('恢复交易 {description}', { description: transaction.description })}
          checked={checked}
          disabled={busy}
          onChange={onChange}
        />
        <button
          type="button"
          className="recovery-transaction-toggle"
          aria-expanded={expanded}
          onClick={onToggle}
        >
          <strong>{kind && `${t(kind)} · `}{transaction.description}</strong>
          <span className="muted small">
            {previousDay !== day ? `${previousDay} → ${day}` : day}
            {' · '}{transactionAmount(transaction)}
          </span>
        </button>
      </div>
      {expanded && <TransactionDetails before={before} after={after} {...details} />}
    </li>
  );
}

function TransactionPagination({ label, page, total, onPageChange, t, children }) {
  const pageCount = Math.ceil(total / PAGE_SIZE);
  if (pageCount <= 1) return null;
  return (
    <nav className="recovery-transaction-controls" aria-label={label}>
      <button
        type="button"
        className="btn btn-secondary"
        disabled={page === 0}
        onClick={() => onPageChange(page - 1)}
      >
        {t('上一页')}
      </button>
      <span aria-live="polite">
        {t('第 {start}–{end} 笔，共 {count} 笔', {
          start: page * PAGE_SIZE + 1,
          end: Math.min((page + 1) * PAGE_SIZE, total),
          count: total,
        })}
      </span>
      <button
        type="button"
        className="btn btn-secondary"
        disabled={page + 1 === pageCount}
        onClick={() => onPageChange(page + 1)}
      >
        {t('下一页')}
      </button>
      {children}
    </nav>
  );
}

function TransactionSearch({ inputRef, label, value, onChange, disabled, t }) {
  return (
    <div className="recovery-transaction-controls recovery-transaction-filters">
      <label className="field">
        <span>{label}</span>
        <input
          ref={inputRef}
          type="search"
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
        />
      </label>
      <button
        type="button"
        className="btn btn-secondary"
        disabled={disabled || !value}
        onClick={() => {
          onChange('');
          inputRef.current.focus();
        }}
      >
        {t('清空搜索')}
      </button>
    </div>
  );
}

function TransactionDateRange({ from, to, error, onChange, disabled, t }) {
  const errorId = useId();
  return (
    <>
      <div
        className="recovery-transaction-controls recovery-transaction-filters"
        role="group"
        aria-label={t('按交易日期筛选')}
      >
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
      <p className="muted small">{t('没有交易日期时，按记账日期筛选。')}</p>
      {error && <p className="error" id={errorId} role="alert">{t(error)}</p>}
    </>
  );
}

function TransactionBankCardFilter({ bank, card, options, onChange, disabled, locale, t }) {
  return (
    <div
      className="recovery-transaction-controls recovery-transaction-filters"
      role="group"
      aria-label={t('按银行和卡片筛选')}
    >
      <label className="field">
        <span>{t('银行')}</span>
        <select
          aria-label={t('银行')}
          value={bank}
          disabled={disabled}
          onChange={(event) => {
            const nextBank = event.target.value;
            const [cardBank] = card ? JSON.parse(card) : [];
            onChange(nextBank, nextBank && cardBank && nextBank !== cardBank ? '' : card);
          }}
        >
          <option value="">{t('全部银行')}</option>
          {options.map(([id]) => (
            <option key={id} value={id}>{bankLabel(id, locale)}</option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>{t('卡片')}</span>
        <select
          aria-label={t('卡片')}
          value={card}
          disabled={disabled}
          onChange={(event) => onChange(bank, event.target.value)}
        >
          <option value="">{t('全部卡片')}</option>
          {options.filter(([id]) => !bank || id === bank).map(([id, rules]) => (
            <optgroup key={id} label={bankLabel(id, locale)}>
              {[...rules].map((rule) => {
                const name = rule ? cardName(rule) : '卡片未记录';
                const label = name === '自定义卡片' && !cardsFor(id).includes(rule)
                  ? `${t(name)} · ${rule}`
                  : t(name);
                return <option key={rule} value={JSON.stringify([id, rule])}>{label}</option>;
              })}
            </optgroup>
          ))}
        </select>
      </label>
      <button
        type="button"
        className="btn btn-secondary"
        disabled={disabled || (!bank && !card)}
        onClick={() => onChange('', '')}
      >
        {t('清空银行和卡片筛选')}
      </button>
    </div>
  );
}

function TransactionAmountFilter({ currency, minimum, maximum, error, onChange, disabled, t }) {
  const errorId = useId();
  return (
    <>
      <div
        className="recovery-transaction-controls recovery-transaction-filters recovery-amount-filters"
        role="group"
        aria-label={t('按币种和金额筛选')}
      >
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
          disabled={disabled || !(currency || minimum || maximum)}
          onClick={() => onChange(EMPTY_AMOUNT_FILTER)}
        >
          {t('清空币种和金额筛选')}
        </button>
      </div>
      <p className="muted small">{t('按原币金额匹配，包含最低和最高金额。')}</p>
      {error && <p className="error" id={errorId} role="alert">{t(error)}</p>}
    </>
  );
}

function HiddenClearHistoryButtons({ canUndo, canRedo, busy, onAction, t }) {
  return (
    <>
      {canUndo && (
        <button type="button" className="btn btn-secondary" disabled={busy}
          onClick={() => onAction('undo')}>
          {t('撤销批量取消')}
        </button>
      )}
      {canRedo && (
        <button type="button" className="btn btn-secondary" disabled={busy}
          onClick={() => onAction('redo')}>
          {t('重做批量取消')}
        </button>
      )}
    </>
  );
}

function hiddenClearBatchLabel({ scope, ids }, t) {
  return t('{operation} · {count} 笔', {
    operation: t(HIDDEN_CLEAR_LABELS[scope]),
    count: ids.length,
  });
}

function BatchTransactionRow({ entry, expanded, onToggle, ...details }) {
  const { t } = details;
  const { kind, transaction, versions } = entry;
  const date = transactionDate(transaction);
  const rowRef = useRef(null);
  return (
    <>
      <tr ref={rowRef} className="recovery-batch-row">
        <td>{t(kind)}</td>
        <td>
          <button
            type="button"
            className="recovery-batch-toggle"
            aria-expanded={expanded}
            onClick={() => onToggle(rowRef.current)}
          >
            <ChevronRight size={14} aria-hidden="true" />
            {transaction.description}
          </button>
        </td>
        <td><time dateTime={date}>{date}</time></td>
        <td className="amount">{transactionAmount(transaction)}</td>
      </tr>
      {expanded && (
        <tr>
          <td colSpan={4} className="recovery-batch-details">
            <TransactionDetails {...versions} {...details} />
          </td>
        </tr>
      )}
    </>
  );
}

function HiddenClearBatchDialog({
  batch, changes, sortBy, onSortChange, pageSize, onPageSizeChange, onClose, ...details
}) {
  const { locale, t } = details;
  const dialogRef = useRef(null);
  const searchInput = useRef(null);
  const tableScroll = useRef(null);
  const batchTable = useRef(null);
  const pendingScroll = useRef(null);
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [bank, setBank] = useState('');
  const [card, setCard] = useState('');
  const [changeType, setChangeType] = useState('');
  const [{ currency, minimum, maximum }, setAmountFilter] = useState(EMPTY_AMOUNT_FILTER);
  const [page, setPage] = useState(0);
  const [expandedIds, setExpandedIds] = useState(() => new Set());
  // Scroll once after layout, even when opening a full page of details.
  useLayoutEffect(() => {
    pendingScroll.current?.scrollIntoView({ block: 'start' });
    pendingScroll.current = null;
  }, [expandedIds, page, pageSize]);
  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const entries = useMemo(() => {
    const ids = new Set(batch.ids);
    return GROUPS.flatMap(([group, , kind]) => changes[group]
      .filter((row) => ids.has(transactionId(group, row)))
      .map((row) => {
        const versions = transactionVersions(group, row);
        return { group, kind, versions, transaction: versions.after || versions.before };
      }));
  }, [batch, changes]);
  const bankCards = useMemo(
    () => transactionBankCards(entries.map(({ transaction }) => transaction)),
    [entries],
  );
  const query = search.trim().toLowerCase();
  const dateError = transactionDateRangeError(from, to);
  const minimumCents = parseAmountBound(minimum);
  const maximumCents = parseAmountBound(maximum);
  const amountError = transactionAmountRangeError(minimumCents, maximumCents);
  const hasOtherFilters = Boolean(from || to || bank || card || currency) ||
    minimumCents !== null || maximumCents !== null;
  const matchingEntries = useMemo(() => {
    if (dateError || amountError) return [];
    if (!query && !hasOtherFilters) return entries;
    const matchesBankCard = bankCardMatcher(bank, card);
    const matchesAmount = currencyAmountMatcher(currency, minimumCents, maximumCents);
    return entries.filter(({ transaction }) =>
      isInTransactionDateRange(transaction, from, to) &&
      matchesBankCard(transaction) &&
      matchesAmount(transaction) &&
      (!query || transaction.description.toLowerCase().includes(query)),
    );
  }, [
    amountError, bank, card, currency, dateError, entries, from,
    hasOtherFilters, maximumCents, minimumCents, query, to,
  ]);
  const matchingByType = useMemo(() => {
    const groups = { added: [], changed: [], removed: [] };
    for (const entry of matchingEntries) groups[entry.group].push(entry);
    return groups;
  }, [matchingEntries]);
  const matches = changeType ? matchingByType[changeType] : matchingEntries;
  const sort = BATCH_SORTS[sortBy];
  const orderedMatches = useMemo(() => {
    if (!sort.column) return matches;
    const sortKey = sort.column === 'date' ? transactionDate : signedTransactionCents;
    const direction = sort.direction === 'ascending' ? 1 : -1;
    return matches
      .map((entry) => ({ entry, key: sortKey(entry.transaction) }))
      .sort((left, right) => {
        if (left.key === right.key) return 0;
        return left.key < right.key ? -direction : direction;
      })
      .map(({ entry }) => entry);
  }, [matches, sort]);
  const resultsLabel = changeType || hasOtherFilters ? '筛选结果 {count} 笔交易' :
    query ? '搜索结果 {count} 笔交易' : '{count} 笔交易';
  const start = page * pageSize;
  const pageEntries = orderedMatches.slice(start, start + pageSize);
  const expandedOnPage = pageEntries.filter(({ transaction }) => expandedIds.has(transaction.id)).length;
  const toggleEntry = (id, row) => {
    const next = new Set(expandedIds);
    if (next.has(id)) next.delete(id);
    else {
      next.add(id);
      pendingScroll.current = row;
    }
    setExpandedIds(next);
  };
  const setPageExpanded = (expanded) => {
    pendingScroll.current = batchTable.current;
    setExpandedIds((previous) => {
      const next = new Set(previous);
      for (const { transaction } of pageEntries) {
        if (expanded) next.add(transaction.id);
        else next.delete(transaction.id);
      }
      return next;
    });
  };
  const goToPage = (nextPage) => {
    pendingScroll.current = batchTable.current;
    setPage(nextPage);
  };
  const resetResults = () => {
    setPage(0);
    tableScroll.current.scrollTop = 0;
  };
  const resetFilters = () => {
    setSearch('');
    setFrom('');
    setTo('');
    setBank('');
    setCard('');
    setChangeType('');
    setAmountFilter(EMPTY_AMOUNT_FILTER);
    resetResults();
    searchInput.current.focus();
  };
  const close = () => {
    dialogRef.current.close();
    onClose();
  };
  return (
    <dialog
      ref={dialogRef}
      className="modal-content vault-dialog recovery-history-batch"
      aria-labelledby="recovery-history-batch-title"
      aria-describedby="recovery-history-batch-summary"
      onCancel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        close();
      }}
    >
      <div className="modal-header">
        <h2 id="recovery-history-batch-title">{t('批次交易明细')}</h2>
        <div className="header-actions">
          <button
            type="button"
            className="btn btn-secondary"
            disabled={expandedOnPage === pageEntries.length}
            onClick={() => setPageExpanded(true)}
          >
            {t('展开本页全部')}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={!expandedOnPage}
            onClick={() => setPageExpanded(false)}
          >
            {t('收起本页全部')}
          </button>
          <button type="button" className="btn btn-secondary" onClick={close}>
            {t('返回批量取消历史')}
          </button>
        </div>
      </div>
      <p id="recovery-history-batch-summary" className="muted small">{hiddenClearBatchLabel(batch, t)}</p>
      <div className="recovery-draft-body" ref={tableScroll}>
        <TransactionSearch
          inputRef={searchInput}
          label={t('在批次中搜索商户与描述')}
          value={search}
          onChange={(value) => {
            setSearch(value);
            resetResults();
          }}
          t={t}
        />
        <TransactionDateRange
          from={from}
          to={to}
          error={dateError}
          onChange={(nextFrom, nextTo) => {
            setFrom(nextFrom);
            setTo(nextTo);
            resetResults();
          }}
          t={t}
        />
        <TransactionBankCardFilter
          bank={bank}
          card={card}
          options={bankCards}
          onChange={(nextBank, nextCard) => {
            setBank(nextBank);
            setCard(nextCard);
            resetResults();
          }}
          locale={locale}
          t={t}
        />
        <TransactionAmountFilter
          currency={currency}
          minimum={minimum}
          maximum={maximum}
          error={amountError}
          onChange={(fields) => {
            setAmountFilter((previous) => ({ ...previous, ...fields }));
            resetResults();
          }}
          t={t}
        />
        <div className="recovery-history-batch-results">
          <p className="muted small" aria-live="polite" aria-atomic="true">
            {t(resultsLabel, { count: matches.length })}
          </p>
          <label className="recovery-history-batch-control small">
            <span className="muted">{t('变更类型')}</span>
            <select
              value={changeType}
              onChange={(event) => {
                setChangeType(event.target.value);
                resetResults();
              }}
            >
              <option value="">
                {t('{operation} · {count} 笔', {
                  operation: t('全部类型'),
                  count: matchingEntries.length,
                })}
              </option>
              {GROUPS.map(([group, , kind]) => (
                <option key={group} value={group}>
                  {t('{operation} · {count} 笔', {
                    operation: t(kind),
                    count: matchingByType[group].length,
                  })}
                </option>
              ))}
            </select>
          </label>
          <label className="recovery-history-batch-control small">
            <span className="muted">{t('排序')}</span>
            <select
              value={sortBy}
              onChange={(event) => {
                onSortChange(event.target.value);
                resetResults();
              }}
            >
              {Object.entries(BATCH_SORTS).map(([value, { label }]) => (
                <option key={value} value={value}>{t(label)}</option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={!(search || changeType || from || to || bank || card || currency || minimum || maximum)}
            onClick={resetFilters}
          >
            {t('清空全部筛选')}
          </button>
        </div>
        {matches.length ? (
          <table ref={batchTable} className="recovery-batch-table">
            <thead>
              <tr>
                <th scope="col">{t('变更类型')}</th>
                <th scope="col">{t('商户与描述')}</th>
                <th scope="col" aria-sort={sort.column === 'date' ? sort.direction : undefined}>
                  {t('交易日期')}
                </th>
                <th scope="col" aria-sort={sort.column === 'amount' ? sort.direction : undefined}>
                  {t('原币金额')}
                </th>
              </tr>
            </thead>
            <tbody>
              {pageEntries.map((entry) => {
                const { id } = entry.transaction;
                return (
                  <BatchTransactionRow
                    {...details}
                    key={id}
                    entry={entry}
                    expanded={expandedIds.has(id)}
                    onToggle={(row) => toggleEntry(id, row)}
                  />
                );
              })}
            </tbody>
          </table>
        ) : (
          <p className="muted small">{t('未找到匹配的交易记录')}</p>
        )}
      </div>
      {matches.length > 0 && (
        <BatchTransactionPagination
          label={t('批次交易分页')}
          page={page}
          pageCount={Math.ceil(matches.length / pageSize)}
          pageSize={pageSize}
          range={t('第 {start}–{end} 笔，共 {count} 笔', {
            start: start + 1,
            end: Math.min(start + pageSize, matches.length),
            count: matches.length,
          })}
          onPageChange={goToPage}
          onPageSizeChange={(size) => {
            onPageSizeChange(size);
            goToPage(0);
          }}
          t={t}
        />
      )}
    </dialog>
  );
}

function HiddenClearHistory({
  history: { undo, redo }, changes, open, onOpenChange, sortBy, onSortChange,
  pageSize, onPageSizeChange, busy, ...details
}) {
  const { t } = details;
  const [activeBatch, setActiveBatch] = useState(null);
  return (
    <>
      <details
        className="recovery-hidden-history"
        open={open}
        onToggle={(event) => onOpenChange(event.currentTarget.open)}
      >
        <summary>
          <strong>{t('批量取消历史')}</strong>
          <span className="muted recovery-hidden-history-count" aria-live="polite" aria-atomic="true">
            {t('可撤销 {undo} 批 · 可重做 {redo} 批', { undo: undo.length, redo: redo.length })}
          </span>
        </summary>
        {undo.length || redo.length ? (
          <div className="recovery-hidden-history-lists">
            {[['可撤销', undo], ['可重做', redo]].map(([label, batches]) => batches.length > 0 && (
              <div key={label}>
                <h5>{t(label)}</h5>
                <ol aria-label={t(label)}>
                  {batches.slice().reverse().map((batch) => (
                    <li key={batch.id}>
                      <button
                        type="button"
                        className="recovery-hidden-history-link"
                        aria-haspopup="dialog"
                        disabled={busy}
                        onClick={(event) => {
                          event.currentTarget.focus({ preventScroll: true });
                          setActiveBatch(batch);
                        }}
                      >
                        {hiddenClearBatchLabel(batch, t)}
                      </button>
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
        ) : (
          <p className="muted small">{t('暂无批量取消记录。')}</p>
        )}
      </details>
      {activeBatch && (
        <HiddenClearBatchDialog
          {...details}
          batch={activeBatch}
          changes={changes}
          sortBy={sortBy}
          onSortChange={onSortChange}
          pageSize={pageSize}
          onPageSizeChange={onPageSizeChange}
          onClose={() => setActiveBatch(null)}
        />
      )}
    </>
  );
}

function HiddenTransactionReview({
  changes, hiddenIds, busy, onSelect, onClear, historyControls, historyDetails,
  onHistoryAction, onReturn, ...details
}) {
  const { t } = details;
  const returnButton = useRef(null);
  const [page, setPage] = useState(0);
  const [expandedId, setExpandedId] = useState(null);
  const rows = useMemo(() => {
    const hiddenRows = [];
    for (const [group, , kind] of GROUPS) {
      for (const row of changes[group]) {
        const id = transactionId(group, row);
        if (hiddenIds.has(id)) hiddenRows.push({ id, group, kind, row });
      }
    }
    return hiddenRows;
  }, [changes, hiddenIds]);
  const currentPage = Math.min(page, Math.max(0, Math.ceil(rows.length / PAGE_SIZE) - 1));
  const start = currentPage * PAGE_SIZE;
  const pageRows = rows.slice(start, start + PAGE_SIZE);
  useEffect(() => {
    returnButton.current?.focus();
  }, []);
  const clearHidden = (scope, ids) => {
    if (ids.length === rows.length) returnButton.current?.focus({ preventScroll: true });
    setExpandedId(null);
    onClear(scope, ids);
  };

  return (
    <section
      id="recovery-hidden-selection"
      className="recovery-hidden-selection"
      aria-labelledby="recovery-hidden-selection-title"
    >
      <div className="recovery-transaction-controls recovery-hidden-selection-header">
        <h4 id="recovery-hidden-selection-title">{t('筛选隐藏的已勾选交易')}</h4>
        <button ref={returnButton} type="button" className="btn btn-secondary" onClick={onReturn}>
          {t('返回筛选结果')}
        </button>
      </div>
      <TransactionPagination
        label={t('隐藏交易分页')}
        total={rows.length}
        page={currentPage}
        t={t}
        onPageChange={(nextPage) => {
          setPage(nextPage);
          setExpandedId(null);
        }}
      />
      <div className="recovery-transaction-controls">
        <button
          type="button"
          className="btn btn-secondary"
          disabled={busy || !pageRows.length}
          onClick={() => clearHidden('page', pageRows.map(({ id }) => id))}
        >
          {t(HIDDEN_CLEAR_LABELS.page)}
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={busy || !hiddenIds.size}
          onClick={() => clearHidden('all', [...hiddenIds])}
        >
          {t(HIDDEN_CLEAR_LABELS.all)}
        </button>
        <HiddenClearHistoryButtons
          {...historyControls}
          busy={busy}
          t={t}
          onAction={(direction) => {
            setPage(currentPage);
            if (!onHistoryAction(direction)) returnButton.current?.focus({ preventScroll: true });
          }}
        />
      </div>
      {historyDetails}
      {rows.length > 0 ? (
        <ul className="recovery-transaction-list">
          {pageRows.map(({ id, group, kind, row }) => (
            <TransactionChangeRow
              {...details}
              key={id}
              group={group}
              row={row}
              kind={kind}
              checked
              busy={busy}
              expanded={expandedId === id}
              onToggle={() => setExpandedId(expandedId === id ? null : id)}
              onChange={(event) => {
                const item = event.currentTarget.closest('li');
                const neighbor = item.nextElementSibling || item.previousElementSibling;
                const nextControl = neighbor?.querySelector('input') || returnButton.current;
                nextControl?.focus({ preventScroll: true });
                onSelect([id], false);
              }}
            />
          ))}
        </ul>
      ) : (
        <p className="muted small">{t('当前没有筛选隐藏的已勾选交易。')}</p>
      )}
    </section>
  );
}

function SelectionButtons({
  ids,
  selectedIds,
  onSelect,
  busy,
  selectLabel,
  clearLabel,
  allowSelect,
}) {
  return (
    <>
      {allowSelect && (
        <button
          type="button"
          className="btn btn-secondary"
          disabled={busy || ids.every((id) => selectedIds.has(id))}
          onClick={() => onSelect(ids, true)}
        >
          {selectLabel}
        </button>
      )}
      <button
        type="button"
        className="btn btn-secondary"
        disabled={busy || !ids.some((id) => selectedIds.has(id))}
        onClick={() => onSelect(ids, false)}
      >
        {clearLabel}
      </button>
    </>
  );
}

export default function RecoveryTransactionChanges({
  changes,
  selectedIds,
  allSelected,
  onSelect,
  onToggleAll,
  batchPageSize,
  onBatchPageSizeChange,
  batchSortBy,
  onBatchSortChange,
  busy,
  ...details
}) {
  const { locale, t } = details;
  const searchInput = useRef(null);
  const hiddenCountButton = useRef(null);
  const nextHiddenClearId = useRef(0);
  const [hiddenReviewOpen, setHiddenReviewOpen] = useState(false);
  const [hiddenClearHistory, setHiddenClearHistory] = useState({ undo: [], redo: [] });
  const [hiddenHistoryOpen, setHiddenHistoryOpen] = useState(false);
  const [activeGroup, setActiveGroup] = useState(() => GROUPS.find(([key]) => changes[key].length)[0]);
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [bank, setBank] = useState('');
  const [card, setCard] = useState('');
  const [{ currency, minimum, maximum }, setAmountFilter] = useState(EMPTY_AMOUNT_FILTER);
  const [selectedOnly, setSelectedOnly] = useState(false);
  const [expandedId, setExpandedId] = useState(null);
  const query = search.trim().toLowerCase();
  const bankCards = useMemo(() => transactionBankCards(
    changes.added,
    changes.changed.flatMap(({ before, after }) => [before, after]),
    changes.removed,
  ), [changes]);
  const hasBankCardFilter = Boolean(bank || card);
  const hasDateFilter = Boolean(from || to);
  const minimumCents = parseAmountBound(minimum);
  const maximumCents = parseAmountBound(maximum);
  const hasAmountRange = minimumCents !== null || maximumCents !== null;
  const hasAmountFilter = Boolean(currency) || hasAmountRange;
  const hasStructuredFilters = hasDateFilter || hasBankCardFilter || hasAmountFilter;
  const hasFilters = Boolean(query) || hasStructuredFilters;
  const dateError = transactionDateRangeError(from, to);
  const amountError = transactionAmountRangeError(minimumCents, maximumCents);
  const matchingGroups = useMemo(() => {
    if (dateError || amountError) return { added: [], changed: [], removed: [] };
    if (!hasFilters) return changes;
    const matchesBankCard = bankCardMatcher(bank, card);
    const matchesAmount = currencyAmountMatcher(currency, minimumCents, maximumCents);
    const matches = (transaction) =>
      isInTransactionDateRange(transaction, from, to) &&
      matchesBankCard(transaction) &&
      matchesAmount(transaction) &&
      (!query || transaction.description.toLowerCase().includes(query));
    return {
      added: changes.added.filter(matches),
      changed: changes.changed.filter(({ before, after }) => matches(before) || matches(after)),
      removed: changes.removed.filter(matches),
    };
  }, [
    amountError, bank, card, changes, currency, dateError, from,
    hasFilters, maximumCents, minimumCents, query, to,
  ]);
  const displayedGroups = useMemo(() => {
    if (!selectedOnly) return matchingGroups;
    return Object.fromEntries(GROUPS.map(([key]) => [
      key, matchingGroups[key].filter((row) => selectedIds.has(transactionId(key, row))),
    ]));
  }, [matchingGroups, selectedIds, selectedOnly]);
  const group = hasFilters && !displayedGroups[activeGroup].length
    ? GROUPS.find(([key]) => displayedGroups[key].length)?.[0] ?? activeGroup
    : activeGroup;
  const availableGroups = hasFilters ? displayedGroups : changes;
  const resultCount = displayedGroups.added.length + displayedGroups.changed.length +
    displayedGroups.removed.length;
  const matchingIds = useMemo(
    () => hasFilters
      ? GROUPS.flatMap(([key]) => matchingGroups[key].map((row) => transactionId(key, row)))
      : [],
    [hasFilters, matchingGroups],
  );
  const hiddenSelectedIds = useMemo(() => {
    if (!hasFilters || !selectedIds.size) return new Set();
    const ids = new Set(selectedIds);
    for (const id of matchingIds) ids.delete(id);
    return ids;
  }, [hasFilters, matchingIds, selectedIds]);
  const rows = displayedGroups[group];
  const pageCount = Math.ceil(rows.length / PAGE_SIZE);
  const currentPage = Math.min(page, Math.max(0, pageCount - 1));
  const start = currentPage * PAGE_SIZE;
  const visibleRows = rows.slice(start, start + PAGE_SIZE);
  const groupIds = useMemo(
    () => rows.map((row) => transactionId(group, row)),
    [rows, group],
  );
  const selection = { selectedIds, onSelect, busy, allowSelect: !selectedOnly };
  const goTo = (nextPage) => {
    setPage(nextPage);
    setExpandedId(null);
  };
  const updateSearch = (value) => {
    setSearch(value);
    goTo(0);
  };
  const updateAmountFilter = (fields) => {
    setAmountFilter((previous) => ({ ...previous, ...fields }));
    goTo(0);
  };
  const returnToResults = () => {
    setHiddenReviewOpen(false);
    (hiddenCountButton.current || searchInput.current)?.focus();
  };
  const clearHiddenSelection = (scope, ids) => {
    const batch = { id: nextHiddenClearId.current++, scope, ids };
    setHiddenClearHistory(({ undo }) => ({ undo: [...undo, batch], redo: [] }));
    onSelect(ids, false);
  };
  const historyControls = {
    canUndo: hiddenClearHistory.undo.length > 0,
    canRedo: hiddenClearHistory.redo.length > 0,
  };
  const applyHiddenClearHistory = (direction) => {
    const restore = direction === 'undo';
    const opposite = restore ? 'redo' : 'undo';
    const entries = hiddenClearHistory[direction];
    const batch = entries.at(-1);
    // Carry only the changes made here into the next undo or redo.
    const affectedIds = batch.ids.filter((id) => selectedIds.has(id) !== restore);
    const nextHistory = { ...hiddenClearHistory, [direction]: entries.slice(0, -1) };
    if (affectedIds.length) {
      nextHistory[opposite] = [...nextHistory[opposite], { ...batch, ids: affectedIds }];
      setActiveGroup(group);
      setPage(currentPage);
      onSelect(affectedIds, restore);
    }
    setHiddenClearHistory(nextHistory);
    return nextHistory[direction].length > 0;
  };
  const resetFilters = () => {
    setSearch('');
    setFrom('');
    setTo('');
    setBank('');
    setCard('');
    setAmountFilter(EMPTY_AMOUNT_FILTER);
    setSelectedOnly(false);
    setHiddenReviewOpen(false);
    goTo(0);
    searchInput.current?.focus();
  };
  const toggleSelectedOnly = (checked) => {
    setSelectedOnly(checked);
    goTo(0);
    if (!checked || hasFilters) return;
    const hasSelection = (key) => changes[key].some((row) => selectedIds.has(transactionId(key, row)));
    if (!hasSelection(group)) {
      const selectedGroup = GROUPS.find(([key]) => hasSelection(key));
      if (selectedGroup) setActiveGroup(selectedGroup[0]);
    }
  };
  const historyDetails = (
    <HiddenClearHistory
      {...details}
      history={hiddenClearHistory}
      changes={changes}
      open={hiddenHistoryOpen}
      onOpenChange={setHiddenHistoryOpen}
      sortBy={batchSortBy}
      onSortChange={onBatchSortChange}
      pageSize={batchPageSize}
      onPageSizeChange={onBatchPageSizeChange}
      busy={busy}
    />
  );
  return (
    <section className="recovery-transactions" aria-labelledby="recovery-transactions-title">
      <h3 id="recovery-transactions-title">{t('逐笔交易变更')}</h3>
      <p className="muted small">
        {t('确认后，草稿只保留勾选的交易变更。未勾选的交易沿用正式账本中的状态。')}
      </p>
      <TransactionSearch
        inputRef={searchInput}
        label={t('按商户与描述搜索')}
        value={search}
        onChange={updateSearch}
        disabled={busy}
        t={t}
      />
      <TransactionDateRange
        from={from}
        to={to}
        error={dateError}
        onChange={(nextFrom, nextTo) => {
          setFrom(nextFrom);
          setTo(nextTo);
          goTo(0);
        }}
        disabled={busy}
        t={t}
      />
      <TransactionBankCardFilter
        bank={bank}
        card={card}
        options={bankCards}
        onChange={(nextBank, nextCard) => {
          setBank(nextBank);
          setCard(nextCard);
          goTo(0);
        }}
        disabled={busy}
        locale={locale}
        t={t}
      />
      <TransactionAmountFilter
        currency={currency}
        minimum={minimum}
        maximum={maximum}
        error={amountError}
        onChange={updateAmountFilter}
        disabled={busy}
        t={t}
      />
      <p className="muted small" aria-live="polite" aria-atomic="true">
        {hasFilters && t(hasStructuredFilters ? '筛选结果 {count} 笔交易' : '搜索结果 {count} 笔交易', {
          count: resultCount,
        })}
      </p>
      <div className="muted small" aria-live="polite" aria-atomic="true">
        {hiddenSelectedIds.size > 0 && (
          <button
            ref={hiddenCountButton}
            type="button"
            className="recovery-hidden-count"
            aria-expanded={hiddenReviewOpen}
            aria-controls={hiddenReviewOpen ? 'recovery-hidden-selection' : undefined}
            onClick={() => setHiddenReviewOpen(!hiddenReviewOpen)}
          >
            {t('当前筛选隐藏了 {count} 笔已勾选交易，恢复时仍会包含这些交易。', {
              count: hiddenSelectedIds.size,
            })}
          </button>
        )}
      </div>
      {!hiddenReviewOpen && (historyControls.canUndo || historyControls.canRedo) && (
        <div className="recovery-transaction-controls">
          <HiddenClearHistoryButtons
            {...historyControls}
            busy={busy}
            t={t}
            onAction={(direction) => {
              if (!applyHiddenClearHistory(direction)) searchInput.current?.focus({ preventScroll: true });
            }}
          />
        </div>
      )}
      {!hiddenReviewOpen && (hiddenHistoryOpen || historyControls.canUndo || historyControls.canRedo) &&
        historyDetails}
      {hiddenReviewOpen && (
        <HiddenTransactionReview
          {...details}
          changes={changes}
          hiddenIds={hiddenSelectedIds}
          busy={busy}
          onSelect={onSelect}
          onClear={clearHiddenSelection}
          historyControls={historyControls}
          historyDetails={historyDetails}
          onHistoryAction={applyHiddenClearHistory}
          onReturn={returnToResults}
        />
      )}
      {(hasFilters || selectedOnly || search || minimum || maximum) && (
        <div className="recovery-transaction-controls">
          {hasFilters && resultCount > 0 && (
            <SelectionButtons
              {...selection}
              ids={matchingIds}
              selectLabel={t('全选筛选结果')}
              clearLabel={t('取消筛选结果的勾选')}
            />
          )}
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={resetFilters}>
            {t('重置预览筛选')}
          </button>
        </div>
      )}
      <div className="recovery-transaction-controls">
        <label className="checkbox-label">
          <input
            type="checkbox"
            role="switch"
            checked={selectedOnly}
            disabled={busy}
            onChange={(event) => toggleSelectedOnly(event.target.checked)}
          />
          {t('只看已勾选')}
        </label>
        {GROUPS.map(([key, label]) => (
          <button
            key={key}
            className={group === key ? 'btn btn-primary' : 'btn btn-secondary'}
            type="button"
            aria-pressed={group === key}
            disabled={!availableGroups[key].length}
            onClick={() => {
              setActiveGroup(key);
              goTo(0);
            }}
          >
            {t(label, { count: displayedGroups[key].length })}
          </button>
        ))}
        {!selectedOnly && !hasFilters && (
          <button type="button" className="btn btn-secondary" disabled={busy}
            onClick={onToggleAll}>
            {t(allSelected ? '清空交易选择' : '选中全部交易')}
          </button>
        )}
      </div>
      {rows.length > 0 && (
        <div className="recovery-transaction-controls">
          <SelectionButtons
            {...selection}
            ids={groupIds}
            selectLabel={t('全选本组')}
            clearLabel={t('取消本组选择')}
          />
        </div>
      )}
      <TransactionPagination
        label={t('草稿交易分页')}
        page={currentPage}
        total={rows.length}
        onPageChange={goTo}
        t={t}
      >
        <SelectionButtons
          {...selection}
          ids={groupIds.slice(start, start + PAGE_SIZE)}
          selectLabel={t('全选本页')}
          clearLabel={t('取消本页选择')}
        />
      </TransactionPagination>
      {rows.length === 0 && !hasFilters && (
        <p className="muted small">{t('本组暂无已勾选交易。')}</p>
      )}
      {rows.length > 0 && (
        <ul className="recovery-transaction-list">
          {visibleRows.map((row) => {
            const id = transactionId(group, row);
            return (
              <TransactionChangeRow
                {...details}
                key={id}
                group={group}
                row={row}
                checked={selectedIds.has(id)}
                busy={busy}
                expanded={expandedId === id}
                onChange={(event) => onSelect([id], event.target.checked)}
                onToggle={() => setExpandedId(expandedId === id ? null : id)}
              />
            );
          })}
        </ul>
      )}
    </section>
  );
}
