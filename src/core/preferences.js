import { REMINDER_INTERVALS } from './backup-reminder.js';
import { IDLE_LOCK_MINUTES } from './idle-lock.js';
export const LOCALES = ['zh-CN', 'zh-TW'];
export const THEMES = ['navy', 'light', 'ruby', 'jade'];
export const TRANSACTION_PAGE_SIZES = [25, 50, 100];
export const TRANSACTION_SORT = {
  ORIGINAL: 'original',
  DATE_ASC: 'dateAsc',
  DATE_DESC: 'dateDesc',
  AMOUNT_ASC: 'amountAsc',
  AMOUNT_DESC: 'amountDesc',
};
const normalizeTransactionPageSize = (size) =>
  TRANSACTION_PAGE_SIZES.includes(size) ? size : TRANSACTION_PAGE_SIZES[0];
const normalizeTransactionSort = (sort) =>
  Object.values(TRANSACTION_SORT).includes(sort) ? sort : TRANSACTION_SORT.ORIGINAL;

// Missing or invalid group settings inherit the monthly view until the first explicit choice.
function groupPreferences(view) {
  if (!TRANSACTION_PAGE_SIZES.includes(view?.pageSize) ||
      !Object.values(TRANSACTION_SORT).includes(view?.sort)) return {};
  return { pulseExclusionGroupView: { sort: view.sort, pageSize: view.pageSize } };
}

export function readPreferences(
  storage,
  language = globalThis.navigator?.language || '',
) {
  const defaults = {
    locale: /(?:TW|HK|MO|Hant)/i.test(language) ? 'zh-TW' : 'zh-CN',
    theme: 'navy',
    backupReminderDays: 7,
    idleLockMinutes: 0,
    pulseExclusionPageSize: TRANSACTION_PAGE_SIZES[0],
    macPulsePageSize: TRANSACTION_PAGE_SIZES[0],
    recoveryBatchPageSize: TRANSACTION_PAGE_SIZES[0],
    pulseExclusionSort: TRANSACTION_SORT.ORIGINAL,
    recoveryBatchSort: TRANSACTION_SORT.ORIGINAL,
  };
  try {
    if (storage === undefined) storage = globalThis.localStorage;
    const value = JSON.parse(storage?.getItem('cardpulse.preferences') || '{}');
    return {
      locale: LOCALES.includes(value?.locale) ? value.locale : defaults.locale,
      theme: THEMES.includes(value?.theme) ? value.theme : defaults.theme,
      backupReminderDays: REMINDER_INTERVALS.includes(value?.backupReminderDays)
        ? value.backupReminderDays
        : defaults.backupReminderDays,
      idleLockMinutes: IDLE_LOCK_MINUTES.includes(value?.idleLockMinutes)
        ? value.idleLockMinutes
        : defaults.idleLockMinutes,
      ...groupPreferences(value?.pulseExclusionGroupView),
      pulseExclusionPageSize: normalizeTransactionPageSize(value?.pulseExclusionPageSize),
      macPulsePageSize: normalizeTransactionPageSize(value?.macPulsePageSize),
      recoveryBatchPageSize: normalizeTransactionPageSize(value?.recoveryBatchPageSize),
      pulseExclusionSort: normalizeTransactionSort(value?.pulseExclusionSort),
      recoveryBatchSort: normalizeTransactionSort(value?.recoveryBatchSort),
    };
  } catch {
    return defaults;
  }
}
export function savePreferences(preferences, storage) {
  try {
    if (storage === undefined) storage = globalThis.localStorage;
    storage?.setItem(
      'cardpulse.preferences',
      JSON.stringify({
        locale: preferences.locale,
        theme: preferences.theme,
        backupReminderDays: REMINDER_INTERVALS.includes(
          preferences.backupReminderDays,
        )
          ? preferences.backupReminderDays
          : 7,
        idleLockMinutes: IDLE_LOCK_MINUTES.includes(preferences.idleLockMinutes)
          ? preferences.idleLockMinutes
          : 0,
        ...groupPreferences(preferences.pulseExclusionGroupView),
        pulseExclusionPageSize: normalizeTransactionPageSize(preferences.pulseExclusionPageSize),
        macPulsePageSize: normalizeTransactionPageSize(preferences.macPulsePageSize),
        recoveryBatchPageSize: normalizeTransactionPageSize(preferences.recoveryBatchPageSize),
        pulseExclusionSort: normalizeTransactionSort(preferences.pulseExclusionSort),
        recoveryBatchSort: normalizeTransactionSort(preferences.recoveryBatchSort),
      }),
    );
  } catch {
    /* UI preferences remain usable when browser storage is unavailable. */
  }
}
