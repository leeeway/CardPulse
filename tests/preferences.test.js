import { it } from 'node:test';
import assert from 'node:assert/strict';
import { readPreferences, savePreferences } from '../src/core/preferences.js';
import { translate } from '../src/core/i18n.js';
it('语言及配色可恢复，无效或禁用存储使用安全默认值', () => {
  const storage = {
    getItem: () => JSON.stringify({ locale: 'zh-TW', theme: 'light' }),
  };
  assert.deepEqual(readPreferences(storage, 'zh-CN'), {
    locale: 'zh-TW',
    theme: 'light',
    backupReminderDays: 7,
    idleLockMinutes: 0,
    pulseExclusionPageSize: 25,
    macPulsePageSize: 25,
    recoveryBatchPageSize: 25,
    pulseExclusionSort: 'original',
    recoveryBatchSort: 'original',
  });
  assert.equal(
    readPreferences({ getItem: () => '{invalid' }, 'zh-HK').locale,
    'zh-TW',
  );
  assert.equal(
    readPreferences(
      { getItem: () => JSON.stringify({ theme: 'bad', locale: 'bad' }) },
      'en',
    ).theme,
    'navy',
  );
  assert.doesNotThrow(() =>
    savePreferences(
      { locale: 'zh-TW', theme: 'jade' },
      {
        setItem: () => {
          throw new Error('blocked');
        },
      },
    ),
  );
  let saved;
  savePreferences(
    { locale: 'zh-TW', theme: 'jade', transactions: ['private'] },
    { setItem: (key, value) => (saved = JSON.parse(value)) },
  );
  assert.deepEqual(saved, {
    locale: 'zh-TW',
    theme: 'jade',
    backupReminderDays: 7,
    idleLockMinutes: 0,
    pulseExclusionPageSize: 25,
    macPulsePageSize: 25,
    recoveryBatchPageSize: 25,
    pulseExclusionSort: 'original',
    recoveryBatchSort: 'original',
  });
});
it('自动锁定默认关闭，仅恢复明确支持的本地时限', () => {
  assert.equal(readPreferences({ getItem: () => '{}' }).idleLockMinutes, 0);
  for (const value of [0, 5, 15, 30, -1, 1, '5', null]) {
    const expected = [0, 5, 15, 30].includes(value) ? value : 0;
    let saved;
    const storage = {
      getItem: () => saved,
      setItem: (_key, raw) => (saved = raw),
    };
    savePreferences(
      { locale: 'zh-CN', theme: 'navy', idleLockMinutes: value },
      storage,
    );
    assert.equal(readPreferences(storage).idleLockMinutes, expected);
    saved = JSON.stringify({ idleLockMinutes: value });
    assert.equal(readPreferences(storage).idleLockMinutes, expected);
  }
});
it('Mac Pulse 仅保存支持的每页笔数，兼容旧偏好且不保存页码', () => {
  let saved;
  const storage = {
    getItem: () => saved,
    setItem: (_key, raw) => (saved = raw),
  };
  for (const value of [25, 50, 100, 0, -1, 75, '50', null]) {
    const expected = [25, 50, 100].includes(value) ? value : 25;
    saved = JSON.stringify({ macPulsePageSize: value, page: 4 });
    assert.equal(readPreferences(storage).macPulsePageSize, expected);
    savePreferences(
      { locale: 'zh-CN', theme: 'navy', macPulsePageSize: value, page: 4 },
      storage,
    );
    assert.equal(JSON.parse(saved).macPulsePageSize, expected);
    assert.equal(Object.hasOwn(JSON.parse(saved), 'page'), false);
  }
});
it('批次排序偏好仅保存有效排序，旧偏好沿用批次原顺序', () => {
  let saved;
  const storage = {
    getItem: () => saved,
    setItem: (_key, raw) => (saved = raw),
  };
  const validSorts = ['original', 'dateAsc', 'dateDesc', 'amountAsc', 'amountDesc'];
  for (const sort of [...validSorts, undefined, null, 'unknown', '__proto__']) {
    const expected = validSorts.includes(sort) ? sort : 'original';
    saved = JSON.stringify({ recoveryBatchSort: sort });
    assert.equal(readPreferences(storage).recoveryBatchSort, expected);
    savePreferences({
      ...readPreferences(storage),
      recoveryBatchSort: sort,
      batchPage: 2,
      batchFilters: { search: 'private' },
    }, storage);
    const preferences = JSON.parse(saved);
    assert.equal(preferences.recoveryBatchSort, expected);
    assert.equal(Object.hasOwn(preferences, 'batchPage'), false);
    assert.equal(Object.hasOwn(preferences, 'batchFilters'), false);
  }
});
it('批次每页笔数独立于 Mac Pulse 保存，旧偏好沿用 25 笔', () => {
  let saved;
  const storage = {
    getItem: () => saved,
    setItem: (_key, value) => (saved = value),
  };
  const validSizes = [25, 50, 100];
  for (const size of [...validSizes, undefined, null, 0, 75, '50']) {
    const expected = validSizes.includes(size) ? size : 25;
    saved = JSON.stringify({ macPulsePageSize: 100, recoveryBatchPageSize: size });
    const previous = readPreferences(storage);
    assert.equal(previous.recoveryBatchPageSize, expected);
    savePreferences({ ...previous, recoveryBatchPageSize: size, batchPage: 2 }, storage);
    const restored = readPreferences(storage);
    assert.equal(restored.recoveryBatchPageSize, expected);
    assert.equal(restored.macPulsePageSize, 100);
    assert.equal(Object.hasOwn(JSON.parse(saved), 'batchPage'), false);
  }
});
it('翻译动态文案和诊断信息，不更改商户原始文本', () => {
  assert.equal(
    translate('zh-TW', '已导入 {count} 笔交易', { count: 2 }),
    '已匯入 2 筆交易',
  );
  assert.equal(
    translate('zh-TW', 'CSV 第 3 行：交易分类无效'),
    'CSV 第 3 行：交易分類無效',
  );
  assert.equal(translate('zh-TW', 'SHOP 商户原文'), 'SHOP 商户原文');
  assert.equal(translate('zh-CN', '活动名称'), '活动名称');
});
it('Pulse 未计入交易只记住有效排序，独立于批次排序，不保存筛选和页码', () => {
  let saved;
  const storage = {
    getItem: () => saved,
    setItem: (_key, raw) => (saved = raw),
  };
  const valid = ['original', 'dateAsc', 'dateDesc', 'amountAsc', 'amountDesc'];
  for (const sort of [...valid, undefined, null, 'unknown', '__proto__', ['dateAsc']]) {
    const expected = valid.includes(sort) ? sort : 'original';
    saved = JSON.stringify({ pulseExclusionSort: sort, recoveryBatchSort: 'amountAsc' });
    const current = readPreferences(storage);
    assert.equal(current.pulseExclusionSort, expected);
    savePreferences({
      ...current, pulseExclusionSort: sort, page: 3, filters: { query: 'private' },
    }, storage);
    assert.deepEqual(JSON.parse(saved), current);
    assert.equal(readPreferences(storage).recoveryBatchSort, 'amountAsc');
  }
});
it('Pulse 未计入交易每页笔数独立保存，旧配置和无效值回退到 25 笔', () => {
  let saved;
  const storage = {
    getItem: () => saved,
    setItem: (_key, raw) => (saved = raw),
  };
  for (const size of [25, 50, 100, undefined, null, 0, 75, '50', [100]]) {
    const expected = [25, 50, 100].includes(size) ? size : 25;
    saved = JSON.stringify({
      pulseExclusionPageSize: size,
      pulseExclusionSort: 'amountDesc',
      macPulsePageSize: 50,
      recoveryBatchPageSize: 100,
    });
    const previous = readPreferences(storage);
    assert.equal(previous.pulseExclusionPageSize, expected);
    savePreferences({
      ...previous, pulseExclusionPageSize: size, page: 2, query: 'private',
    }, storage);
    assert.deepEqual(JSON.parse(saved), previous);
    const restored = readPreferences(storage);
    assert.equal(restored.pulseExclusionPageSize, expected);
    assert.equal(restored.pulseExclusionSort, 'amountDesc');
    assert.equal(restored.macPulsePageSize, 50);
    assert.equal(restored.recoveryBatchPageSize, 100);
  }
});

it('Pulse 分组只在本机保存有效排序和每页笔数，旧配置和无效配置沿用外层设置', () => {
  let saved;
  const storage = {
    getItem: () => saved,
    setItem: (_key, raw) => (saved = raw),
  };
  const outer = { pulseExclusionPageSize: 50, pulseExclusionSort: 'dateDesc' };
  for (const sort of ['original', 'dateAsc', 'dateDesc', 'amountAsc', 'amountDesc']) {
    for (const pageSize of [25, 50, 100]) {
      const view = { sort, pageSize };
      const input = {
        ...outer,
        pulseExclusionGroupView: { ...view, page: 3, query: 'private', last4: '0012' },
      };
      saved = JSON.stringify(input);
      assert.deepEqual(readPreferences(storage).pulseExclusionGroupView, view);
      savePreferences(input, storage);
      assert.deepEqual(JSON.parse(saved).pulseExclusionGroupView, view);
      const restored = readPreferences(storage);
      assert.deepEqual(restored.pulseExclusionGroupView, view);
      assert.equal(restored.pulseExclusionPageSize, 50);
      assert.equal(restored.pulseExclusionSort, 'dateDesc');
    }
  }
  for (const view of [
    undefined, null, {}, { sort: 'dateAsc', pageSize: '50' },
    { sort: 'unknown', pageSize: 100 }, { sort: 'amountDesc', pageSize: 75 },
  ]) {
    const input = { ...outer, pulseExclusionGroupView: view };
    saved = JSON.stringify(input);
    assert.equal(readPreferences(storage).pulseExclusionGroupView, undefined);
    savePreferences(input, storage);
    assert.equal(Object.hasOwn(JSON.parse(saved), 'pulseExclusionGroupView'), false);
  }
});
