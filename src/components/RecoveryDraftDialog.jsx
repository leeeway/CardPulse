import React, { useEffect, useMemo, useRef, useState } from 'react';
import { compareDraftTransactions, hasDraftSettingsChanges } from '../core/recovery-draft.js';
import RecoveryTransactionChanges from './RecoveryTransactionChanges.jsx';

function countChanges(before, after) {
  const previous = new Map(before.map((record) => [record.id, record]));
  let added = 0;
  let changed = 0;
  for (const record of after) {
    if (!previous.has(record.id)) added += 1;
    else if (JSON.stringify(previous.get(record.id)) !== JSON.stringify(record))
      changed += 1;
    previous.delete(record.id);
  }
  return { added, changed, removed: previous.size };
}

export default function RecoveryDraftDialog({
  workspace,
  snapshot,
  error,
  busy,
  onAction,
  batchPageSize,
  onBatchPageSizeChange,
  batchSortBy,
  onBatchSortChange,
  locale,
  t,
}) {
  const ref = useRef(null);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const recovered = snapshot?.workspace;
  const transactions = useMemo(
    () => recovered && compareDraftTransactions(workspace.transactions, recovered.transactions),
    [workspace, recovered],
  );
  const transactionIds = useMemo(
    () => transactions
      ? [
          ...transactions.added.map(({ id }) => id),
          ...transactions.changed.map(({ after }) => after.id),
          ...transactions.removed.map(({ id }) => id),
        ]
      : [],
    [transactions],
  );
  const transactionCount = transactionIds.length;
  const hasSettingsChanges = snapshot && (
    snapshot.campaignDraft || snapshot.rateDraft !== null ||
    (recovered && hasDraftSettingsChanges(workspace, recovered))
  );
  const selectTransactions = (ids, checked) => {
    setSelectedIds((previous) => {
      const next = new Set(previous);
      for (const id of ids) {
        if (checked) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  };
  const preview = useMemo(() => {
    if (!recovered) return [];
    return [
      ['交易记录', {
        added: transactions.added.length,
        changed: transactions.changed.length,
        removed: transactions.removed.length,
      }],
      ['结单', countChanges(workspace.statements, recovered.statements)],
      ['自定义活动', countChanges(workspace.campaigns, recovered.campaigns)],
    ];
  }, [workspace, recovered, transactions]);
  const rate = (value) => value ? String(value.rate) : t('未设置');
  const newRate = snapshot?.workspace?.exchangeRate;
  const rateChanged = recovered &&
    JSON.stringify(workspace.exchangeRate) !== JSON.stringify(newRate);
  return (
    <dialog
      ref={ref}
      className="modal-content vault-dialog recovery-draft"
      aria-labelledby="recovery-draft-title"
      aria-describedby="recovery-draft-help"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) void onAction('lock');
      }}
    >
      <div className="modal-header">
        <h2 id="recovery-draft-title">{t('预览恢复草稿')}</h2>
      </div>
      <div className="recovery-draft-body">
        <p id="recovery-draft-help">
          {t(snapshot
            ? '恢复只会把草稿带回工作区。核对并应用表单后，仍需手动保存到加密库。'
            : '无法读取恢复草稿。你可以丢弃它，或保留文件并打开已保存的账本。')}
        </p>
        {snapshot && (
          <>
            <p className="muted small">
              {t('草稿保存于 {time}', { time: new Date(snapshot.savedAt).toLocaleString(locale) })}
            </p>
            {preview.length > 0 && (
              <table className="recovery-draft-table">
                <thead>
                  <tr>
                    {['项目', '新增', '修改', '删除'].map((label) => (
                      <th key={label} scope="col">{t(label)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {preview.map(([label, counts]) => (
                    <tr key={label}>
                      <th scope="row">{t(label)}</th>
                      <td>{counts.added}</td>
                      <td>{counts.changed}</td>
                      <td>{counts.removed}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {['registeredOn', 'worldFrom'].map((field) =>
              workspace.pulse2027?.[field] !== recovered?.pulse2027?.[field] && (
                <p key={field}>
                  {t(field === 'registeredOn' ? '特别奖赏登记日' : '赏世界 5X 生效日')} · 2027 ·{' '}
                  {workspace.pulse2027?.[field] || t('未设置')} → {recovered?.pulse2027?.[field] || t('未设置')}
                </p>
              ),
            )}
            {rateChanged && (
              <p>{t('参考汇率 {before} → {after}', {
                before: rate(workspace.exchangeRate), after: rate(newRate),
              })}</p>
            )}
            {snapshot.rateDraft !== null && (
              <p>{t('未应用的汇率输入 {value}', { value: snapshot.rateDraft || t('空白') })}</p>
            )}
            {snapshot.campaignDraft && (
              <p>{t('未提交的活动表单 {name}', {
                name: snapshot.campaignDraft.name || t('未命名活动'),
              })}</p>
            )}
          </>
        )}
        {transactionCount > 0 && (
          <RecoveryTransactionChanges
            changes={transactions}
            savedStatements={workspace.statements}
            draftStatements={recovered.statements}
            selectedIds={selectedIds}
            allSelected={selectedIds.size === transactionCount}
            onSelect={selectTransactions}
            onToggleAll={() =>
              selectTransactions(transactionIds, selectedIds.size !== transactionCount)
            }
            batchPageSize={batchPageSize}
            onBatchPageSizeChange={onBatchPageSizeChange}
            batchSortBy={batchSortBy}
            onBatchSortChange={onBatchSortChange}
            busy={busy}
            locale={locale}
            t={t}
          />
        )}
        {transactionCount > 0 && hasSettingsChanges && (
          <p className="muted small">
            {t('活动、参考汇率和表单草稿也会随本次恢复带回工作区。')}
          </p>
        )}
        {error && <p className="error" role="alert">{t(error)}</p>}
      </div>
      <div className="form-actions">
        {transactionCount > 0 && (
          <p className="recovery-draft-count" role="status">
            {t('待恢复 {count} 笔交易', { count: selectedIds.size })}
          </p>
        )}
        <button type="button" className="btn btn-ghost" disabled={busy}
          onClick={() => onAction('lock')}>
          {t('返回锁定')}
        </button>
        <button type="button" className="btn btn-secondary" disabled={busy}
          onClick={() => onAction('discard')}>
          {t('丢弃草稿')}
        </button>
        <button type="button" className="btn btn-primary"
          disabled={busy || (transactionCount > 0 && !hasSettingsChanges && selectedIds.size === 0)}
          onClick={() => onAction(snapshot ? 'apply' : 'skip', selectedIds)}>
          {t(snapshot ? '恢复草稿' : '保留文件并继续')}
        </button>
      </div>
    </dialog>
  );
}
