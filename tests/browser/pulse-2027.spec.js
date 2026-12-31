import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { makeTextPdf } from './fixtures.js';
import { confirmStatementImport } from './import-preview.js';

test('2027 Pulse preview keeps registration in the vault and explains monthly rewards', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-12-23T04:00:00Z'));
  await page.goto('/');
  const button = (name) => page.getByRole('button', { name, exact: true });
  const field = (name) => page.getByLabel(name, { exact: true });
  const input = page.locator('input[accept=".pdf,.csv"]');
  await expect(input).toBeEnabled();
  await input.setInputFiles({
    name: 'monthly.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      [
        'day,transactionDay,description,amount,currency,direction,channel',
        '2026-12-10,,PREVIOUS,100,CNY,debit,applePay',
        '2027-01-22,,REACH,3100,CNY,debit,applePay',
        '2027-02-03,2027-01-31,AFTER,5000,CNY,debit,googlePay',
        '2027-02-06,,RESET,100,CNY,debit,unionpayQr',
      ].join('\n'),
    ),
  });
  await confirmStatementImport(page);
  const section = page.locator('.pulse-section');
  const total = section.locator('.primary-reward .reward-card-value');
  await expect(total).toContainText('4.40');
  await field('Pulse 估算年度').selectOption('2027');
  await expect(total).toContainText('32.80');
  await field('特别奖赏登记日').fill('2027-01-22');
  await expect(total).toContainText('132.80');
  await field('赏世界 5X 生效日').fill('2027-01-01');
  await expect(total).toContainText('296.80');
  const row = page
    .locator('.transactions-section tbody tr')
    .filter({ hasText: 'AFTER' });
  await expect(row).toContainText('5.0%');
  await expect(row).toContainText('每月 100.00');
  await section.getByText('Pulse 计算明细', { exact: true }).click();
  const months = section.locator('.pulse-months tbody tr');
  await expect(months.first().locator('td')).toHaveText([
    '8100.00',
    '0.00',
    '5000.00',
    '0.00',
    '100.00',
    '0.00',
  ]);
  await expect(months.nth(1).locator('td').nth(1)).toHaveText('2900.00');
  await section.getByText('Pulse 逐笔说明', { exact: true }).click();
  await expect(section.locator('.transaction-explanations')).toContainText(
    '已达标，适用每月特别奖赏',
  );
  await field('特别奖赏登记日').fill('2027-01-23');
  await expect(total).toContainText('196.80');
  await field('特别奖赏登记日').fill('2027-01-22');
  await button('保存到加密库').click();
  await field('主密码').fill('synthetic pulse vault password');
  await button('加密保存').click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await page.reload();
  await button('解锁本地库').click();
  await field('主密码').fill('synthetic pulse vault password');
  await button('解锁数据').click();
  await expect(total).toContainText('4.40');
  await field('Pulse 估算年度').selectOption('2027');
  await expect(field('特别奖赏登记日')).toHaveValue('2027-01-22');
  await expect(field('赏世界 5X 生效日')).toHaveValue('2027-01-01');
  await expect(total).toContainText('296.80');
});

test('Monthly reward details keep cumulative spend across pages and show capped refunds in a narrow Mac window', async ({
  page,
}, testInfo) => {
  await page.addInitScript(() => {
    window.cardpulseDesktop = {
      platform: 'darwin',
      readVault: async () => null,
    };
  });
  await page.clock.setFixedTime(new Date('2027-03-15T04:00:00Z'));
  await page.setViewportSize({ width: 680, height: 600 });
  await page.goto('/');
  const input = page.locator('input[accept=".pdf,.csv"]');
  await expect(input).toBeEnabled();
  await input.setInputFiles({
    name: 'monthly-review.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      [
        'day,transactionDay,description,amount,currency,direction,channel,last4',
        '2027-01-01,,BEFORE REGISTRATION,6000,CNY,debit,applePay,1234',
        '2027-01-02,,STANDARD,3000,CNY,debit,standard,1234',
        ...Array.from(
          { length: 25 },
          (_, i) => `2027-01-02,,SHOP ${i + 1},120,CNY,debit,applePay,1234`,
        ),
        '2027-01-03,,BONUS,1000,CNY,debit,googlePay,1234',
        '2027-01-04,,CAP,4000,CNY,debit,samsungPay,1234',
        '2027-01-05,,REFUND,1500,CNY,credit,applePay,1234',
        '2027-01-06,,DROP,3600,CNY,credit,applePay,1234',
        '2027-01-07,,AGAIN,100,CNY,debit,applePay,1234',
        '2027-02-02,2027-01-31,MACAU,100,HKD,debit,macauMop,5678',
        '2027-02-03,,NEW MONTH,100,CNY,debit,unionpayQr,1234',
      ].join('\n'),
    ),
  });
  await confirmStatementImport(page);
  await page.getByLabel('特别奖赏登记日').fill('2027-01-02');
  await page.getByText('Pulse 计算明细', { exact: true }).click();
  const months = page.locator('.pulse-months tbody tr');
  await expect(months.nth(2).getByRole('button')).toHaveCount(0);
  await months.first().locator('td').first().click();
  const dialog = page.getByRole('dialog', { name: '2027-01 · 合资格交易' });
  const rows = dialog.locator('tbody tr');
  await expect(dialog).toContainText('额外返现 102.60');
  await expect(dialog).toContainText('退款扣回 -100.00');
  await expect(dialog).toContainText('净奖赏 2.60');
  await expect(rows).toHaveCount(25);
  await expect(rows.first()).toContainText('120.00未达标');
  await expect(rows.last()).toContainText('3000.00本笔达标');
  await expect(rows.last().locator('td').nth(3)).toHaveText('0.00');
  const scroller = dialog.locator('.pulse-month-scroll');
  await scroller.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await expect(dialog.locator('thead th').first()).toBeInViewport();
  const next = dialog.getByRole('button', { name: '下一页' });
  await expect(next).toBeInViewport();
  await next.click();
  await expect(dialog).toContainText('第 26–31 笔，共 31 笔');
  await expect(rows).toHaveCount(6);
  await expect(rows.first()).toContainText('4000.00已达标');
  await expect(rows.first().locator('td').nth(3)).toHaveText('26.00');
  await expect(rows.nth(1)).toContainText('74.00已封顶');
  await expect(rows.nth(2).locator('td').last()).toHaveText('-9.00');
  await expect(rows.nth(3)).toContainText('2900.00退款后未达标');
  await expect(rows.nth(3).locator('td').last()).toHaveText('-91.00');
  await expect(rows.nth(4)).toContainText('本笔达标');
  await expect(rows.last()).toContainText('2027-01-31 · 记账日期 2027-02-02');
  await expect(rows.last()).toContainText('HKD 100.00');
  await expect(rows.last()).toContainText('3100.00已达标');
  await expect(rows.last().locator('td').nth(3)).toHaveText('2.60');
  expect(await scroller.evaluate((el) => el.scrollTop)).toBe(0);
  expect(
    await scroller.evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
  await dialog.screenshot({ path: testInfo.outputPath('pulse-month-mac.png') });
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await months.nth(1).getByRole('button').click();
  const feb = page.getByRole('dialog', { name: '2027-02 · 合资格交易' });
  await expect(feb.locator('tbody tr')).toHaveCount(1);
  await expect(feb).toContainText('100.00未达标');
  await feb.getByRole('button', { name: '关闭' }).click();
  await expect(months.nth(1).getByRole('button')).toBeFocused();
  await page.getByLabel('特别奖赏登记日').fill('2027-01-03');
  await page.getByLabel('语言', { exact: true }).selectOption('zh-TW');
  await page.setViewportSize({ width: 390, height: 720 });
  await page
    .getByRole('button', { name: '查看 2027-01 合資格交易，共 6 筆' })
    .press('Enter');
  const narrow = page.getByRole('dialog', { name: '2027-01 · 合資格交易' });
  await expect(narrow.locator('tbody tr').first()).toContainText(
    '1000.00未達標',
  );
  await expect(narrow).toContainText('本筆達標');
  expect(await narrow.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await narrow.screenshot({
    path: testInfo.outputPath('pulse-month-small.png'),
  });
});

test('A Pulse PDF dated February 2027 applies transaction months, posting cutoff and payment refunds', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2027-02-20T04:00:00Z'));
  await page.goto('/');
  const input = page.locator('input[accept=".pdf,.csv"]');
  await expect(input).toBeEnabled();
  const rows = [
    ['15 JAN', '15 JAN', 'APPLE PAY REACH', '3000.00'],
    ['02 FEB 2027', '29 JAN 2027', 'GOOGLE PAY SALE', '4000.00'],
    ['13 FEB', '30 JAN 2027', 'APPLE PAY PAYMENT REFUND', '1000.00 CR'],
    ['14 FEB', '30 JAN 2027', 'APPLE PAY LATE', '100.00'],
    ['15 FEB', '15 FEB', 'PAYMENT RECEIVED', '500.00 CR'],
    ['16 FEB', '16 FEB', 'UNIONPAY QR NEW MONTH', '100.00'],
  ];
  await input.setInputFiles({
    name: 'pulse-february.pdf',
    mimeType: 'application/pdf',
    buffer: makeTextPdf([
      [10, 780, 'HSBC PULSE STATEMENT DATE 20 FEB 2027 CNY'],
      [10, 750, 'POST DATE TRANS DATE DESCRIPTION AMOUNT'],
      [230, 730, 'PREVIOUS BALANCE 100.00'],
      ...rows.flatMap((row, i) =>
        row.map((text, j) => [[10, 168, 240, 850][j], 700 - 20 * i, text]),
      ),
      [230, 550, 'CLOSING BALANCE 5800.00'],
    ]),
  });
  await confirmStatementImport(page);
  await page.getByLabel('特别奖赏登记日').fill('2027-01-01');
  await page.getByText('Pulse 计算明细', { exact: true }).click();
  await page
    .getByRole('button', { name: '查看 2027-01 合资格交易，共 3 笔' })
    .click();
  const dialog = page.getByRole('dialog', { name: '2027-01 · 合资格交易' });
  await expect(dialog).toContainText('净奖赏 78.00');
  await expect(dialog).toContainText('2027-01-29 · 记账日期 2027-02-02');
  await expect(dialog).toContainText('退款扣回 -22.00');
  await expect(dialog).not.toContainText('LATE');
  await dialog.getByRole('button', { name: '未计入 1 笔' }).click();
  const late = page.getByRole('dialog', { name: '2027-01 · 未计入特别奖赏' });
  await expect(late.locator('tbody tr')).toHaveCount(1);
  await expect(late).toContainText('APPLE PAY LATE');
  await expect(late).toContainText('2027-01-30 · 记账日期 2027-02-14');
  await expect(late).toContainText('交易后第 15 天入账，超过 14 天期限');
  await late.getByRole('button', { name: '关闭' }).click();
  await page
    .getByRole('button', { name: '查看 2027-02 未计入特别奖赏的交易，共 1 笔' })
    .click();
  const payment = page.getByRole('dialog').locator('tbody tr');
  await expect(payment).toContainText('PAYMENT RECEIVED');
  await expect(payment).toContainText('CNY -500.00还款');
  await expect(payment).toContainText('还款不计入消费');
  await page.keyboard.press('Escape');
  await expect(
    page.getByRole('button', { name: '查看 2027-02 合资格交易，共 1 笔' }),
  ).toBeVisible();
});

test('Pulse monthly exclusions remain accessible without qualifying spend and keep independent pages', async ({
  page,
}, testInfo) => {
  await page.clock.setFixedTime(new Date('2027-03-01T04:00:00Z'));
  await page.setViewportSize({ width: 680, height: 600 });
  await page.goto('/');
  const input = page.locator('input[accept=".pdf,.csv"]');
  await expect(input).toBeEnabled();
  await input.setInputFiles({
    name: 'excluded.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      [
        'day,description,amount,currency,direction,channel,last4',
        '2027-01-01,PRIOR,100,CNY,debit,applePay,1111',
        ...Array.from(
          { length: 24 },
          (_, i) => `2027-01-02,OTHER ${i + 1},120,CNY,debit,standard,2222`,
        ),
        '2027-01-03,HK CREDIT,12.34,HKD,credit,baseOnly,3333',
        '2027-01-04,REACH,3000,CNY,debit,applePay,4444',
      ].join('\n'),
    ),
  });
  await confirmStatementImport(page);
  await page.getByText('Pulse 计算明细', { exact: true }).click();
  const month = page.locator('.pulse-months tbody tr').first();
  await expect(month.getByRole('button')).toHaveCount(1);
  await month.getByRole('button', { name: /未计入.*27 笔/ }).click();
  const dialog = page.getByRole('dialog');
  const rows = dialog.locator('tbody tr');
  const click = (name) =>
    dialog.getByRole('button', { name, exact: true }).click();
  await expect(rows.first()).toContainText('未填写特别奖赏登记日');
  await click('关闭');
  await page.getByLabel('特别奖赏登记日').fill('2027-01-02');
  await expect(month.locator('td').first()).toHaveText('3000.00');
  const open = month.getByRole('button', { name: /未计入.*26 笔/ });
  await open.click();
  await expect(rows).toHaveCount(25);
  await expect(rows.first()).toContainText('交易早于登记日 2027-01-02');
  await expect(rows.nth(1)).toContainText('支付渠道不符合特别奖赏条件');
  await dialog.screenshot({ path: testInfo.outputPath('pulse-excluded.png') });
  await click('下一页');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('HKD -12.34退款');
  await expect(rows).toContainText('港币交易未标记为合资格澳门币消费');
  await expect(rows).toContainText('•••• 3333');
  await dialog.getByRole('combobox', { name: '币种' }).selectOption('HKD');
  await dialog.getByLabel('最低金额').fill('12.34');
  await dialog.getByLabel('最高金额').fill('12.34');
  await expect(rows).toContainText('HKD -12.34退款');
  await click('清空币种和金额筛选');
  const sort = dialog.getByRole('combobox', { name: '排序' });
  await sort.selectOption('amountAsc');
  await expect(rows.first()).toContainText('HKD -12.34退款');
  await sort.selectOption('original');
  await expect(rows.first()).toContainText('PRIOR');
  await click('下一页');
  await click('合资格 1 笔');
  await expect(rows).toContainText('3000.00本笔达标');
  await click('未计入 26 笔');
  await expect(dialog).toContainText('第 26–26 笔，共 26 笔');
  await click('关闭');
  await expect(open).toBeFocused();
  await expect(month.locator('td').first()).toHaveText('3000.00');
  await page.getByLabel('语言', { exact: true }).selectOption('zh-TW');
  await page.setViewportSize({ width: 390, height: 720 });
  await month.getByRole('button', { name: /未計入.*26 筆/ }).press('Enter');
  await expect(rows.first()).toContainText('交易早於登記日 2027-01-02');
  await expect(dialog.getByRole('button', { name: '下一頁' })).toBeInViewport({ ratio: 1 });
  await expect(dialog.getByLabel('跳到頁碼')).toBeInViewport({ ratio: 1 });
  await expect(dialog.getByRole('region', { name: '所有符合條件的交易金額彙總' }))
    .toContainText('HKD消費 0.00退款 -12.34淨額 -12.34');
  expect(
    await dialog
      .locator('.pulse-month-scroll')
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
  await dialog.screenshot({
    path: testInfo.outputPath('pulse-excluded-tw.png'),
  });
  const reason = dialog.getByRole('combobox', { name: '未計入原因' });
  await reason.selectOption('beforeRegistration');
  await expect(rows).toHaveCount(1);
  await expect(reason.locator('option:checked')).toHaveText(
    '交易早於登記日 · 1 筆',
  );
  await dialog.getByRole('searchbox', { name: '商戶與描述' }).fill('other');
  await expect(dialog).toContainText('符合 0 筆，共 26 筆');
  await expect(dialog.getByRole('table')).toHaveCount(0);
  await dialog.getByLabel('交易起始日期').fill('2027-01-02');
  await dialog.getByLabel('交易截止日期').fill('2027-01-02');
  await expect(
    dialog.getByRole('button', { name: '清除日期篩選' }),
  ).toBeEnabled();
  await expect(reason.locator('option').first()).toHaveText('全部原因 · 24 筆');
  await dialog.getByRole('button', { name: '重設篩選' }).click();
  await expect(rows).toHaveCount(25);
});

async function openMonthlyFilterFixture(page, extraRows = [], categorized = []) {
  await page.clock.setFixedTime(new Date('2027-03-01T04:00:00Z'));
  await page.setViewportSize({ width: 680, height: 600 });
  await page.goto('/');
  const input = page.locator('input[accept=".pdf,.csv"]');
  await expect(input).toBeEnabled();
  await input.setInputFiles({
    name: 'month-filters.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      [
        'day,transactionDay,description,amount,currency,direction,channel,last4',
        ...Array.from(
          { length: 26 },
          (_, i) => `2027-01-02,,CAFE PAY ${i + 1},120,CNY,debit,applePay,0012`,
        ),
        ...Array.from(
          { length: 26 },
          (_, i) => `2027-01-03,,CAFE ${i + 1},50,CNY,debit,standard,0012`,
        ),
        '2027-01-05,,BAKERY,25,CNY,debit,standard,',
        '2027-02-15,2027-01-31,Cafe Late,12,CNY,debit,applePay,1234',
        '2027-02-16,2027-01-31,BAKERY LATE,12,CNY,debit,applePay,1234',
        '2027-02-01,,CAFE FEB,12,CNY,debit,exclude,',
        ...extraRows,
      ].map((line, i) => line + (i === 0 ? ',category' : ',')).concat(categorized).join('\n'),
    ),
  });
  await confirmStatementImport(page);
  await page.getByLabel('特别奖赏登记日').fill('2027-01-02');
  await page.getByText('Pulse 计算明细', { exact: true }).click();
  const months = page.locator('.pulse-months tbody tr');
  const rewardSnapshot = async () => ({
    totals: await page
      .locator('.pulse-section .reward-card-value')
      .allTextContents(),
    months: await months.locator('td').allTextContents(),
  });
  await months
    .first()
    .getByRole('button', { name: /合资格交易/ })
    .click();
  const dialog = page.getByRole('dialog');
  const click = (name) =>
    dialog.getByRole('button', { name, exact: true }).click();
  const rows = dialog.locator('tbody tr');
  const reason = dialog.getByRole('combobox', { name: '未计入原因' });
  const search = dialog.getByRole('searchbox', { name: '商户与描述' });
  const options = reason.locator('option');
  const download = async (button) => {
    const pending = page.waitForEvent('download');
    await button.click();
    const file = await pending;
    return (await readFile(await file.path(), 'utf8')).split('\r\n').slice(1);
  };
  return {
    download,
    months,
    rewardSnapshot,
    dialog,
    click,
    rows,
    reason,
    search,
    options,
  };
}

test('Monthly exclusion filters count merchant matches before reason, resetting only the excluded page', async ({
  page,
}) => {
  const {
    months,
    rewardSnapshot,
    dialog,
    click,
    rows,
    reason,
    search,
    options,
  } = await openMonthlyFilterFixture(page);
  const before = await rewardSnapshot();
  await click('下一页');
  await expect(rows).toContainText('CAFE PAY 26');
  await expect(dialog).toContainText('净奖赏 3.12');
  await click('未计入 29 笔');
  await expect(options).toHaveText([
    '全部原因 · 29 笔',
    '非合资格支付渠道 · 27 笔',
    '入账超期 · 2 笔',
  ]);
  await click('下一页');
  await reason.selectOption('channel');
  await expect(dialog).toContainText('第 1–25 笔，共 27 笔');
  await click('下一页');
  await search.fill('  cafe ');
  await expect(dialog).toContainText('第 1–25 笔，共 26 笔');
  await expect(options).toHaveText([
    '全部原因 · 27 笔',
    '非合资格支付渠道 · 26 笔',
    '入账超期 · 1 笔',
  ]);
  await expect(dialog).toContainText('匹配 26 笔，共 29 笔');
  await click('下一页');
  await click('合资格 26 笔');
  await expect(search).toHaveCount(0);
  await expect(dialog).toContainText('第 26–26 笔，共 26 笔');
  await expect(rows).toContainText('CAFE PAY 26');
  await click('未计入 29 笔');
  await expect(search).toHaveValue('  cafe ');
  await expect(reason).toHaveValue('channel');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('CAFE 26');
  await reason.selectOption('latePosting');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('Cafe Late');
  await expect(rows).toContainText('交易后第 15 天入账');
  await search.fill('Cafe 1');
  await expect(reason).toHaveValue('latePosting');
  await expect(options.last()).toHaveText('入账超期 · 0 笔');
  await expect(dialog).toContainText('此范围没有记录');
  await expect(rows).toHaveCount(0);
  await expect(dialog.getByRole('navigation')).toHaveCount(0);
  await search.clear();
  await expect(rows).toHaveCount(2);
  await reason.selectOption('channel');
  await search.fill('Cafe');
  await click('下一页');
  await click('重置筛选');
  await expect(reason).toHaveValue('all');
  await expect(search).toHaveValue('');
  await expect(dialog).toContainText('第 1–25 笔，共 29 笔');
  await click('合资格 26 笔');
  await expect(rows).toContainText('CAFE PAY 26');
  await expect(dialog).toContainText('净奖赏 3.12');
  await click('关闭');
  expect(await rewardSnapshot()).toEqual(before);
  await months.nth(1).getByRole('button').click();
  await expect(options).toHaveText([
    '全部原因 · 1 笔',
    '已设为不计奖赏 · 1 笔',
  ]);
});

test('Monthly exclusions combine inclusive transaction dates, reason and search without moving eligible rows', async ({
  page,
}, testInfo) => {
  const { rewardSnapshot, dialog, click, rows, reason, search, options } =
    await openMonthlyFilterFixture(page);
  const before = await rewardSnapshot();
  const from = dialog.getByLabel('交易起始日期');
  const to = dialog.getByLabel('交易截止日期');
  await click('下一页');
  await click('未计入 29 笔');
  await reason.selectOption('channel');
  await search.fill('cafe');
  await click('下一页');
  await from.fill('2027-01-03');
  await expect(dialog).toContainText('第 1–25 笔，共 26 笔');
  await click('下一页');
  await to.fill('2027-01-03');
  await expect(dialog).toContainText('第 1–25 笔，共 26 笔');
  await expect(rows.first()).toContainText('2027-01-03 · 按记账日期');
  await expect(options).toHaveText([
    '全部原因 · 26 笔',
    '非合资格支付渠道 · 26 笔',
    '入账超期 · 0 笔',
  ]);
  await click('下一页');
  await click('清空日期筛选');
  await expect(dialog).toContainText('第 1–25 笔，共 26 笔');
  await expect(from).toHaveValue('');
  await expect(to).toHaveValue('');
  await expect(reason).toHaveValue('channel');
  await expect(search).toHaveValue('cafe');
  await expect(options.last()).toHaveText('入账超期 · 1 笔');
  await from.fill('2027-01-04');
  await to.fill('2027-01-31');
  await expect(options).toHaveText([
    '全部原因 · 1 笔',
    '非合资格支付渠道 · 0 笔',
    '入账超期 · 1 笔',
  ]);
  await expect(rows).toHaveCount(0);
  await reason.selectOption('latePosting');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('2027-01-31 · 记账日期 2027-02-15');
  await search.clear();
  await expect(options.last()).toHaveText('入账超期 · 2 笔');
  await search.fill('cafe');
  await expect(from).toHaveValue('2027-01-04');
  await expect(to).toHaveValue('2027-01-31');
  await dialog.screenshot({
    path: testInfo.outputPath('pulse-date-range.png'),
  });
  await to.fill('2027-01-02');
  await expect(dialog.getByRole('alert')).toHaveText(
    '起始日期不能晚于结束日期',
  );
  await expect(options.first()).toHaveText('全部原因 · 0 笔');
  await expect(rows).toHaveCount(0);
  await from.fill('2027-01-01');
  await to.fill('2027-01-31');
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await reason.selectOption('channel');
  await click('下一页');
  await click('合资格 26 笔');
  await expect(dialog).toContainText('第 26–26 笔，共 26 笔');
  await expect(rows).toContainText('CAFE PAY 26');
  await click('未计入 29 笔');
  await expect(to).toHaveValue('2027-01-31');
  await expect(dialog).toContainText('第 26–26 笔，共 26 笔');
  await click('重置筛选');
  await expect(from).toHaveValue('');
  await expect(to).toHaveValue('');
  await expect(dialog).toContainText('第 1–25 笔，共 29 笔');
  await click('合资格 26 笔');
  await expect(rows).toContainText('CAFE PAY 26');
  await expect(dialog).toContainText('净奖赏 3.12');
  await click('关闭');
  expect(await rewardSnapshot()).toEqual(before);
});

test('Card suffix and reason counts follow the other monthly filters and preserve the qualifying page', async ({
  page,
}, testInfo) => {
  const { rewardSnapshot, dialog, click, rows, reason, search, options } =
    await openMonthlyFilterFixture(page);
  const before = await rewardSnapshot();
  await click('下一页');
  await click('未计入 29 笔');
  const card = dialog.getByRole('combobox', { name: '卡号末四位' });
  const cards = card.locator('option');
  await expect(cards).toHaveText([
    '全部卡片 · 29 笔',
    '0012 · 26 笔',
    '末四位未记录 · 1 笔',
    '1234 · 2 笔',
  ]);
  await click('下一页');
  await card.selectOption('0012');
  await expect(dialog).toContainText('第 1–25 笔，共 26 笔');
  await expect(options.last()).toHaveText('入账超期 · 0 笔');
  await click('下一页');
  await click('合资格 26 笔');
  await expect(rows).toContainText('CAFE PAY 26');
  await click('未计入 29 笔');
  await expect(card).toHaveValue('0012');
  await expect(rows).toContainText('CAFE 26');
  await card.selectOption('missing');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('末四位未记录');
  await search.fill('Cafe');
  await dialog.getByLabel('交易起始日期').fill('2027-01-03');
  await reason.selectOption('latePosting');
  await expect(rows).toHaveCount(0);
  await expect(cards).toHaveText([
    '全部卡片 · 1 笔',
    '0012 · 0 笔',
    '末四位未记录 · 0 笔',
    '1234 · 1 笔',
  ]);
  await card.selectOption('1234');
  await expect(rows).toContainText('Cafe Late');
  await expect(options.last()).toHaveText('入账超期 · 1 笔');
  await dialog.screenshot({
    path: testInfo.outputPath('pulse-card-filter.png'),
  });
  await click('重置筛选');
  await expect(card).toHaveValue('all');
  await expect(dialog).toContainText('第 1–25 笔，共 29 笔');
  await click('合资格 26 笔');
  await expect(rows).toContainText('CAFE PAY 26');
  await click('关闭');
  expect(await rewardSnapshot()).toEqual(before);
  await page
    .locator('.pulse-months tbody tr')
    .nth(1)
    .getByRole('button')
    .click();
  await expect(card).toHaveCount(0);
});

test('Pulse original currency bounds reset only the excluded page and combine with all monthly filters', async ({
  page,
}, testInfo) => {
  const { rewardSnapshot, dialog, click, rows, reason, search, options } =
    await openMonthlyFilterFixture(page);
  const before = await rewardSnapshot();
  await click('下一页');
  await click('未计入 29 笔');
  const card = dialog.getByRole('combobox', { name: '卡号末四位' });
  const currency = dialog.getByRole('combobox', { name: '币种' });
  const low = dialog.getByLabel('最低金额');
  const high = dialog.getByLabel('最高金额');
  const from = dialog.getByLabel('交易起始日期');
  const first = () => expect(dialog).toContainText('第 1–25 笔，共 26 笔');
  await from.fill('2027-01-03');
  await search.fill('cafe');
  await card.selectOption('0012');
  await reason.selectOption('channel');
  await click('下一页');
  await currency.selectOption('CNY');
  await first();
  await click('下一页');
  await low.fill('50.00');
  await first();
  await click('下一页');
  await high.fill('50');
  await first();
  await expect(options.last()).toHaveText('入账超期 · 0 笔');
  await expect(card.locator('option:checked')).toHaveText('0012 · 26 笔');
  await dialog.screenshot({ path: testInfo.outputPath('pulse-amounts.png') });
  await click('下一页');
  await click('清空币种和金额筛选');
  await first();
  await expect(currency).toHaveValue('');
  await expect(low).toHaveValue('');
  await expect(high).toHaveValue('');
  await expect(from).toHaveValue('2027-01-03');
  await expect(search).toHaveValue('cafe');
  await expect(card).toHaveValue('0012');
  await expect(reason).toHaveValue('channel');
  await low.fill('50.01');
  await high.fill('50');
  await expect(dialog.getByRole('alert')).toHaveText(
    '最低金额不能高于最高金额。',
  );
  await expect(rows).toHaveCount(0);
  await low.fill('12');
  await currency.selectOption('HKD');
  await expect(options.first()).toHaveText('全部原因 · 0 笔');
  await expect(card.locator('option').first()).toHaveText('全部卡片 · 0 笔');
  await click('重置筛选');
  await expect(currency).toHaveValue('');
  await expect(low).toHaveValue('');
  await expect(high).toHaveValue('');
  await expect(dialog).toContainText('第 1–25 笔，共 29 笔');
  await click('合资格 26 笔');
  await expect(rows).toContainText('CAFE PAY 26');
  await click('关闭');
  expect(await rewardSnapshot()).toEqual(before);
});

test('Pulse sorts all matching exclusions before paging and keeps eligible rewards independent', async ({
  page,
}, testInfo) => {
  const { rewardSnapshot, dialog, click, rows, reason, search } =
    await openMonthlyFilterFixture(page);
  const before = await rewardSnapshot();
  await click('下一页');
  await click('未计入 29 笔');
  const sort = dialog.getByRole('combobox', { name: '排序' });
  const card = dialog.getByRole('combobox', { name: '卡号末四位' });
  const currency = dialog.getByRole('combobox', { name: '币种' });
  const from = dialog.getByLabel('交易起始日期');
  const to = dialog.getByLabel('交易截止日期');
  const low = dialog.getByLabel('最低金额');
  const high = dialog.getByLabel('最高金额');
  await search.fill('cafe');
  await from.fill('2027-01-03');
  await to.fill('2027-01-31');
  await currency.selectOption('CNY');
  await low.fill('12');
  await high.fill('50');
  for (const [order, first, last] of [
    ['dateDesc', 'Cafe Late', 'CAFE 26'],
    ['dateAsc', 'CAFE 1', 'Cafe Late'],
    ['amountAsc', 'Cafe Late', 'CAFE 26'],
    ['amountDesc', 'CAFE 1', 'Cafe Late'],
  ]) {
    await click('下一页');
    await sort.selectOption(order);
    await expect(dialog).toContainText('第 1–25 笔，共 27 笔');
    await expect(rows.first().locator('strong')).toHaveText(first);
    await click('下一页');
    await expect(rows.last().locator('strong')).toHaveText(last);
    await click('上一页');
  }
  await card.selectOption('0012');
  await reason.selectOption('channel');
  await click('下一页');
  await sort.selectOption('dateDesc');
  await expect(dialog).toContainText('第 1–25 笔，共 26 笔');
  await expect(card).toHaveValue('0012');
  await expect(reason).toHaveValue('channel');
  await expect(search).toHaveValue('cafe');
  await expect(currency).toHaveValue('CNY');
  await expect(low).toHaveValue('12');
  await expect(high).toHaveValue('50');
  await expect(from).toHaveValue('2027-01-03');
  await expect(to).toHaveValue('2027-01-31');
  await dialog.screenshot({ path: testInfo.outputPath('pulse-sort.png') });
  await click('合资格 26 笔');
  await expect(sort).toHaveCount(0);
  await expect(rows).toContainText('CAFE PAY 26');
  await click('未计入 29 笔');
  await expect(sort).toHaveValue('dateDesc');
  await click('重置筛选');
  await expect(sort).toHaveValue('dateDesc');
  await expect(rows.first()).toContainText('2027-01-31');
  await click('关闭');
  expect(await rewardSnapshot()).toEqual(before);
});

test('Pulse remembers the last exclusion sort across dialogs and months but resets the page', async ({
  page,
}) => {
  const { months, rewardSnapshot, dialog, click, rows, search } =
    await openMonthlyFilterFixture(
      page,
      Array.from(
        { length: 25 },
        (_, i) => `2027-02-02,,SHOP ${i + 1},${i + 20},CNY,debit,standard,0012`,
      ),
    );
  const before = await rewardSnapshot();
  const sort = dialog.getByRole('combobox', { name: '排序' });
  const openExcluded = (index) =>
    months.nth(index).getByRole('button', { name: /未计入/ }).click();
  const checkFirst = async (order, total, merchant) => {
    await expect(sort).toHaveValue(order);
    await expect(dialog).toContainText(`第 1–25 笔，共 ${total} 笔`);
    await expect(rows.first().locator('strong')).toHaveText(merchant);
  };

  await click('下一页');
  await click('未计入 29 笔');
  await sort.selectOption('amountDesc');
  await search.fill('cafe');
  await checkFirst('amountDesc', 27, 'CAFE 1');
  await click('下一页');
  await click('重置筛选');
  await checkFirst('amountDesc', 29, 'CAFE 1');
  await click('合资格 26 笔');
  await expect(rows).toContainText('CAFE PAY 26');
  await click('未计入 29 笔');
  await click('下一页');
  await click('关闭');

  await openExcluded(0);
  await checkFirst('amountDesc', 29, 'CAFE 1');
  await click('下一页');
  await page.keyboard.press('Escape');
  await openExcluded(1);
  await checkFirst('amountDesc', 26, 'SHOP 25');
  await sort.selectOption('dateDesc');
  await click('下一页');
  await click('关闭');
  await openExcluded(0);
  await checkFirst('dateDesc', 29, 'Cafe Late');
  await sort.selectOption('original');
  await click('关闭');
  await openExcluded(1);
  await checkFirst('original', 26, 'CAFE FEB');
  await click('关闭');
  expect(await rewardSnapshot()).toEqual(before);
});

test('Pulse exclusion page sizes and direct jumps keep filters, sort and qualifying rewards', async ({
  page,
}, testInfo) => {
  const { dialog, click, rows, search, reason, rewardSnapshot } =
    await openMonthlyFilterFixture(
      page,
      Array.from(
        { length: 107 },
        (_, i) => `2027-01-06,,MARKET ${i + 1},${i + 1},CNY,debit,standard,0012`,
      ),
    );
  const before = await rewardSnapshot();
  await click('下一页');
  await click('未计入 136 笔');
  await search.fill('market');
  await reason.selectOption('channel');
  const sort = dialog.getByRole('combobox', { name: '排序' });
  await sort.selectOption('amountDesc');
  const pager = dialog.getByRole('navigation', { name: '每月未计入交易分页' });
  const size = pager.getByLabel('每页笔数');
  const jump = pager.getByLabel('跳到页码');
  const check = async (limit, current) => {
    const start = (current - 1) * limit + 1;
    const end = Math.min(current * limit, 107);
    await expect(size).toHaveValue(String(limit));
    await expect(jump).toHaveValue(String(current));
    await expect(pager).toContainText(`第 ${current} / ${Math.ceil(107 / limit)} 页`);
    await expect(pager).toContainText(`第 ${start}–${end} 笔，共 107 笔`);
    await expect(search).toHaveValue('market');
    await expect(reason).toHaveValue('channel');
    await expect(sort).toHaveValue('amountDesc');
    await expect(rows.locator('strong')).toHaveText(
      Array.from({ length: end - start + 1 }, (_, i) => `MARKET ${108 - start - i}`),
    );
  };
  await check(25, 1);
  await jump.fill('5');
  await click('跳转');
  await check(25, 5);
  await size.selectOption('50');
  await check(50, 1);
  await jump.fill('3');
  await jump.press('Enter');
  await check(50, 3);
  await size.selectOption('100');
  await check(100, 1);
  await jump.fill('3');
  await click('跳转');
  await expect(pager).toContainText('第 1–100 笔，共 107 笔');
  await jump.fill('2');
  await click('跳转');
  await check(100, 2);
  await expect(pager.getByRole('button', { name: '下一页' })).toBeDisabled();
  await dialog.screenshot({ path: testInfo.outputPath('pulse-exclusion-pages.png') });
  await click('合资格 26 笔');
  await expect(pager).toHaveCount(0);
  await expect(rows).toContainText('CAFE PAY 26');
  await expect(dialog).toContainText('第 26–26 笔，共 26 笔');
  await click('未计入 136 笔');
  await check(100, 2);
  await search.fill('market 1');
  await expect(pager).toContainText('第 1–19 笔，共 19 笔');
  await expect(jump).toHaveCount(0);
  await expect(size).toHaveValue('100');
  await search.fill('market');
  await check(100, 1);
  await click('下一页');
  await size.selectOption('25');
  await check(25, 1);
  await click('关闭');
  expect(await rewardSnapshot()).toEqual(before);
});

test('Pulse shares exclusion page size across months without carrying over pages or filters', async ({
  page,
}) => {
  const { months, dialog, click, rows, search, rewardSnapshot } =
    await openMonthlyFilterFixture(
      page,
      Array.from({ length: 107 }, (_, i) =>
        `2027-01-06,,MARKET ${i + 1},${i + 1},CNY,debit,standard,0012`,
      ),
    );
  const before = await rewardSnapshot();
  const open = (index) =>
    months.nth(index).getByRole('button', { name: /未计入/ }).click();
  const pager = dialog.getByRole('navigation', { name: '每月未计入交易分页' });
  const size = pager.getByLabel('每页笔数');
  const sort = dialog.getByRole('combobox', { name: '排序' });
  const first = async (limit, total) => {
    const end = Math.min(limit, total);
    await expect(size).toHaveValue(String(limit));
    await expect(sort).toHaveValue('amountDesc');
    await expect(pager).toContainText(`第 1 / ${Math.ceil(total / limit)} 页`);
    await expect(pager).toContainText(`第 1–${end} 笔，共 ${total} 笔`);
    await expect(rows).toHaveCount(end);
    if (total > limit) await expect(pager.getByLabel('跳到页码')).toHaveValue('1');
  };

  await click('下一页');
  await click('未计入 136 笔');
  await sort.selectOption('amountDesc');
  await size.selectOption('50');
  await click('下一页');
  await search.fill('market');
  await first(50, 107);
  await click('下一页');
  await click('重置筛选');
  await first(50, 136);
  await click('合资格 26 笔');
  await expect(rows).toContainText('CAFE PAY 26');
  await click('未计入 136 笔');
  await search.fill('market');
  await click('下一页');
  await click('关闭');
  await open(0);
  await first(50, 136);
  await expect(search).toHaveValue('');
  await size.selectOption('100');
  await click('下一页');
  await page.keyboard.press('Escape');
  await open(1);
  await first(100, 1);
  await size.selectOption('25');
  await click('关闭');
  await open(0);
  await first(25, 136);
  await click('关闭');
  expect(await rewardSnapshot()).toEqual(before);
});

test('Monthly exclusion CSV follows filtered sort across pages without moving either list', async ({
  page,
}) => {
  const { dialog, click, search, rows, rewardSnapshot } = await openMonthlyFilterFixture(page, [
    '2027-01-08,,CAFE RETURN,123.45,HKD,credit,baseOnly,3333',
  ]);
  const before = await rewardSnapshot();
  const exportCsv = dialog.getByRole('button', { name: '导出未计入交易 CSV' });
  await expect(exportCsv).toHaveCount(0);
  await click('下一页');
  await click('未计入 30 笔');
  await search.fill('cafe');
  await dialog.getByLabel('排序').selectOption('amountAsc');
  await click('下一页');
  const pending = page.waitForEvent('download');
  await exportCsv.click();
  const file = await pending;
  expect(file.suggestedFilename()).toBe('CardPulse_Pulse_2027-01_excluded.csv');
  const lines = (await readFile(await file.path(), 'utf8')).split('\r\n');
  expect(lines).toHaveLength(29);
  expect(lines[0]).toContain('"原币金额","收支方向","未计入原因"');
  expect(lines[1]).toContain('"2027-01-08","按记账日期","2027-01-08","3333","CAFE RETURN"');
  expect(lines[1]).toContain('"HKD","-123.45","退款","港币交易未标记为合资格澳门币消费"');
  expect(lines[2]).toContain('"2027-01-31","按交易日期","2027-02-15","1234","Cafe Late"');
  expect(lines[2]).toContain('交易后第 15 天入账，超过 14 天期限');
  for (let i = 1; i <= 26; i++) expect(lines[i + 2]).toContain(`"CAFE ${i}"`);
  await expect(dialog).toContainText('第 26–28 笔，共 28 笔');
  await expect(search).toHaveValue('cafe');
  await search.fill('no matches');
  await expect(exportCsv).toBeDisabled();
  await click('重置筛选');
  await dialog.getByLabel('最低金额').fill('20');
  await dialog.getByLabel('最高金额').fill('10');
  await expect(exportCsv).toBeDisabled();
  await click('合资格 26 笔');
  await expect(rows).toContainText('CAFE PAY 26');
  await click('关闭');
  expect(await rewardSnapshot()).toEqual(before);
});

test('Monthly exclusion totals use every filtered row per currency and preserve eligible rewards', async ({
  page,
}, testInfo) => {
  const { dialog, click, rows, search, reason, rewardSnapshot } =
    await openMonthlyFilterFixture(page, [
      '2027-01-07,,CAFE RETURN,10.01,CNY,credit,baseOnly,0012',
      '2027-01-08,,CAFE HK,20.00,HKD,debit,standard,3333',
      '2027-01-09,,CAFE HK RETURN,123.45,HKD,credit,baseOnly,3333',
    ]);
  const before = await rewardSnapshot();
  const summary = dialog.getByRole('region', { name: '全部匹配交易金额汇总' });
  const totals = summary.locator('div');
  const cny = 'CNY消费 1349.00退款 -10.01净额 1338.99';
  const hkd = 'HKD消费 20.00退款 -123.45净额 -103.45';
  await click('下一页');
  await click('未计入 32 笔');
  await expect(totals).toHaveText([cny, hkd]);
  await click('下一页');
  await expect(rows).toHaveCount(7);
  await expect(totals).toHaveText([cny, hkd]);
  await dialog.getByLabel('排序').selectOption('amountAsc');
  await expect(totals).toHaveText([cny, hkd]);
  await dialog.screenshot({ path: testInfo.outputPath('pulse-exclusion-totals.png') });
  await dialog.getByLabel('每页笔数').selectOption('100');
  await expect(totals).toHaveText([cny, hkd]);
  await search.fill('cafe');
  await expect(totals).toHaveText(['CNY消费 1312.00退款 -10.01净额 1301.99', hkd]);
  await reason.selectOption('channel');
  await expect(totals).toHaveText(['CNY消费 1300.00退款 -10.01净额 1289.99']);
  await reason.selectOption('all');
  await dialog.getByRole('combobox', { name: '币种' }).selectOption('HKD');
  await expect(totals).toHaveText([hkd]);
  await dialog.getByLabel('最低金额').fill('123.45');
  await expect(totals).toHaveText(['HKD消费 0.00退款 -123.45净额 -123.45']);
  await dialog.getByLabel('最高金额').fill('10');
  await expect(summary).toHaveCount(0);
  await click('重置筛选');
  await expect(totals).toHaveText([cny, hkd]);
  await click('合资格 26 笔');
  await expect(summary).toHaveCount(0);
  await expect(rows).toContainText('CAFE PAY 26');
  await expect(dialog).toContainText('净奖赏 3.12');
  await click('关闭');
  expect(await rewardSnapshot()).toEqual(before);
});

test('Pulse summary CSV matches all filtered pages without changing either view', async ({ page }) => {
  const { dialog, click, rows, search, rewardSnapshot } = await openMonthlyFilterFixture(page, [
    '2027-01-08,,CAFE RETURN,123.45,HKD,credit,baseOnly,3333',
  ]);
  const before = await rewardSnapshot();
  const summary = dialog.getByRole('button', { name: '导出未计入交易汇总 CSV' });
  const downloadSummary = async () => {
    const pending = page.waitForEvent('download');
    await summary.click();
    const file = await pending;
    expect(file.suggestedFilename()).toBe('CardPulse_Pulse_2027-01_excluded_summary.csv');
    return (await readFile(await file.path(), 'utf8')).split('\r\n');
  };
  await expect(summary).toHaveCount(0);
  await click('下一页');
  await click('未计入 30 笔');
  await search.fill('cafe');
  await dialog.getByLabel('排序').selectOption('amountAsc');
  await click('下一页');
  const lines = await downloadSummary();
  expect(lines.slice(1)).toEqual([
    '"2027-01","CNY","27","27","0","0","0","1312.00","0.00","1312.00"',
    '"2027-01","HKD","1","0","1","0","0","0.00","-123.45","-123.45"',
  ]);
  await expect(dialog).toContainText('第 26–28 笔，共 28 笔');
  await expect(search).toHaveValue('cafe');
  await expect(dialog.getByLabel('排序')).toHaveValue('amountAsc');
  await dialog.getByLabel('每页笔数').selectOption('50');
  await dialog.getByLabel('排序').selectOption('dateDesc');
  expect(await downloadSummary()).toEqual(lines);
  await search.fill('no matches');
  await expect(summary).toBeDisabled();
  await click('重置筛选');
  expect((await downloadSummary())[1]).toContain('"1349.00"');
  await click('合资格 26 笔');
  await expect(rows).toContainText('CAFE PAY 26');
  await click('关闭');
  expect(await rewardSnapshot()).toEqual(before);
});

test('Pulse reason summaries follow filters across pages and export the same groups', async ({ page }) => {
  const { dialog, click, search, reason, rows, rewardSnapshot } = await openMonthlyFilterFixture(page, [
    '2027-01-08,,CAFE RETURN,123.45,HKD,credit,baseOnly,3333',
  ]);
  const before = await rewardSnapshot();
  await click('下一页');
  await click('未计入 30 笔');
  await search.fill('cafe');
  await click('下一页');
  await dialog.getByText('按未计入原因汇总').click();
  const groups = dialog.locator('.pulse-reason-totals li');
  const button = dialog.getByRole('button', { name: '导出原因汇总 CSV' });
  const csv = async () => {
    const pending = page.waitForEvent('download');
    await button.click();
    const file = await pending;
    expect(file.suggestedFilename()).toBe('CardPulse_Pulse_2027-01_excluded_by_reason.csv');
    return (await readFile(await file.path(), 'utf8')).split('\r\n');
  };
  await expect(groups).toHaveText([
    '非合资格支付渠道 · CNY26 笔消费 1300.00退款 0.00净额 1300.00',
    '未标记澳门币消费 · HKD1 笔消费 0.00退款 -123.45净额 -123.45',
    '入账超期 · CNY1 笔消费 12.00退款 0.00净额 12.00',
  ]);
  const exported = await csv();
  expect(exported.slice(1)).toEqual([
    '"2027-01","非合资格支付渠道","CNY","26","26","0","0","0","1300.00","0.00","1300.00"',
    '"2027-01","未标记澳门币消费","HKD","1","0","1","0","0","0.00","-123.45","-123.45"',
    '"2027-01","入账超期","CNY","1","1","0","0","0","12.00","0.00","12.00"',
  ]);
  await expect(dialog).toContainText('第 26–28 笔，共 28 笔');
  await expect(search).toHaveValue('cafe');
  await dialog.getByLabel('排序').selectOption('amountDesc');
  expect(await csv()).toEqual(exported);
  await reason.selectOption('channel');
  await expect(groups).toHaveCount(1);
  expect(await csv()).toEqual([exported[0], exported[1]]);
  await search.fill('no matches');
  await expect(groups).toHaveCount(0);
  await expect(button).toBeDisabled();
  await click('重置筛选');
  await expect(groups.first()).toContainText('27 笔消费 1325.00');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await dialog.locator('.pulse-month-scroll').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await click('合资格 26 笔');
  await expect(rows).toContainText('CAFE PAY 26');
  await click('关闭');
  expect(await rewardSnapshot()).toEqual(before);
});

test('Pulse group drill-down isolates reason and currency and restores both pagers', async ({ page }) => {
  const { dialog, click, rows, search, rewardSnapshot } = await openMonthlyFilterFixture(page, [
    '2027-01-08,,CAFE RMB,18,CNY,debit,exclude,0012',
    '2027-01-09,,CAFE HK,28,HKD,debit,exclude,0012',
    '2027-01-09,,CAFE OTHER CARD,29,HKD,debit,exclude,2222',
    '2027-01-09,,CAFE SMALL,2,HKD,debit,exclude,0012',
  ]);
  const before = await rewardSnapshot();
  await click('下一页');
  await click('未计入 33 笔');
  await search.fill('cafe');
  await dialog.getByLabel('交易截止日期').fill('2027-01-10');
  await dialog.getByLabel('最低金额').fill('10');
  await dialog.getByLabel('卡号末四位').selectOption('0012');
  const sort = dialog.getByLabel('排序');
  const size = dialog.getByLabel('每页笔数');
  await sort.selectOption('amountAsc');
  await click('下一页');
  await dialog.getByText('按未计入原因汇总').click();
  const snapshot = async () => ({
    values: await dialog.locator('input, select').evaluateAll(items => items.map(el => el.value)),
    range: await dialog.locator('.transaction-page-range').innerText(),
    rows: await rows.allTextContents(),
  });
  const original = await snapshot();
  expect(original.range).toBe('第 26–28 笔，共 28 笔');
  const group = name => dialog.locator('.pulse-reason-totals li button').filter({ hasText: name });
  await group('非合资格支付渠道 · CNY').click();
  await expect(dialog).toContainText('第 1–25 笔，共 26 笔');
  await expect(sort).toHaveValue('amountAsc');
  await click('下一页');
  await expect(rows).toContainText('CAFE 26');
  await click('合资格 26 笔');
  await expect(rows).toContainText('CAFE PAY 26');
  await click('未计入 33 笔');
  await expect(dialog).toContainText('第 26–26 笔，共 26 笔');
  const pending = page.waitForEvent('download');
  await click('导出未计入交易汇总 CSV');
  const csv = await readFile(await (await pending).path(), 'utf8');
  expect(csv.split('\r\n').slice(1)).toEqual([
    '"2027-01","CNY","26","26","0","0","0","1300.00","0.00","1300.00"',
  ]);
  await sort.selectOption('dateDesc');
  await size.selectOption('50');
  await expect(rows).toHaveCount(26);
  await click('返回原因汇总');
  expect(await snapshot()).toEqual(original);
  await expect(group('非合资格支付渠道 · CNY')).toBeFocused();
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [currency, merchant] of [['CNY', 'CAFE RMB'], ['HKD', 'CAFE HK']]) {
    await group('已设为不计奖赏 · ' + currency).click();
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText(merchant);
    await expect(rows).toContainText(currency);
    await expect(rows).toContainText('已设为不计奖赏');
    await page.keyboard.press('Escape');
    expect(await snapshot()).toEqual(original);
  }
  // Exercise repeated Escape navigation without consuming the dialog's native close requests.
  for (let i = 0; i < 3; i++) {
    await group('非合资格支付渠道 · CNY').click();
    if (i === 0) {
      await expect(size).toHaveValue('50');
      await size.selectOption('25');
    }
    await click('下一页');
    await page.keyboard.press('Escape');
    await expect(group('非合资格支付渠道 · CNY')).toBeFocused();
    expect(await snapshot()).toEqual(original);
  }
  await search.fill('cafe hk');
  await expect(group('已设为不计奖赏 · HKD')).toBeVisible();
  await expect(search).toBeFocused();
  await click('合资格 26 笔');
  await expect(rows).toContainText('CAFE PAY 26');
  await click('关闭');
  expect(await rewardSnapshot()).toEqual(before);
});

test('Pulse group search narrows monthly matches and both CSVs across pages', async ({ page }) => {
  const { dialog, click, rows, search, rewardSnapshot, download } = await openMonthlyFilterFixture(page, [
    ...Array.from({ length: 26 }, (_, i) =>
      `2027-01-08,,CAFE EAST ${i + 1},10,CNY,debit,exclude,0012`),
    '2027-01-09,,CAFE EAST RETURN,3.25,CNY,credit,exclude,0012',
    '2027-01-09,,CAFE WEST,8,CNY,debit,exclude,0012',
    '2027-01-09,,BAKERY EAST,99,CNY,debit,exclude,0012',
    '2027-01-09,,CAFE EAST HK,99,HKD,debit,exclude,0012',
  ]);
  const before = await rewardSnapshot();
  await click('下一页');
  await click('未计入 59 笔');
  await search.fill('cafe');
  const sort = dialog.getByLabel('排序');
  await sort.selectOption('amountAsc');
  await click('下一页');
  await dialog.getByText('按未计入原因汇总').click();
  const original = await rows.allTextContents();
  const group = dialog.locator('.pulse-reason-totals li button').filter({ hasText: '已设为不计奖赏 · CNY' });
  await group.click();
  const query = dialog.getByRole('searchbox', { name: '在组内搜索商户或交易描述' });
  const totals = dialog.getByRole('region', { name: '全部匹配交易金额汇总' });
  const details = dialog.getByRole('button', { name: '导出未计入交易 CSV', exact: true });
  const summary = dialog.getByRole('button', { name: '导出未计入交易汇总 CSV' });
  await click('下一页');
  await query.fill(' eAsT ');
  await expect(dialog).toContainText('组内匹配 27 笔，共 28 笔');
  await expect(dialog).toContainText('第 1–25 笔，共 27 笔');
  await expect(totals).toHaveText('CNY消费 260.00退款 -3.25净额 256.75');
  await expect(rows.first()).toContainText('CAFE EAST RETURN');
  await click('下一页');
  const lines = await download(details);
  expect(lines).toHaveLength(27);
  expect(lines[0]).toContain('"CAFE EAST RETURN"');
  for (let i = 1; i <= 26; i++) expect(lines[i]).toContain(`"CAFE EAST ${i}"`);
  expect(await download(summary)).toEqual([
    '"2027-01","CNY","27","26","1","0","0","260.00","-3.25","256.75"',
  ]);
  await expect(dialog).toContainText('第 26–27 笔，共 27 笔');
  await click('合资格 26 笔');
  await expect(rows).toContainText('CAFE PAY 26');
  await click('未计入 59 笔');
  await expect(query).toHaveValue(' eAsT ');
  await expect(dialog).toContainText('第 26–27 笔，共 27 笔');
  await click('清空搜索');
  await expect(dialog).toContainText('第 1–25 笔，共 28 笔');
  await expect(totals).toHaveText('CNY消费 268.00退款 -3.25净额 264.75');
  await query.fill('bakery');
  await expect(dialog).toContainText('组内匹配 0 笔，共 28 笔');
  await expect(totals).toHaveCount(0);
  await expect(details).toBeDisabled();
  await expect(summary).toBeDisabled();
  await query.fill('return');
  await expect(totals).toHaveText('CNY消费 0.00退款 -3.25净额 -3.25');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(query).toBeInViewport();
  await click('返回原因汇总');
  await expect(group).toBeFocused();
  await expect(search).toHaveValue('cafe');
  await expect(sort).toHaveValue('amountAsc');
  expect(await rows.allTextContents()).toEqual(original);
  await group.click();
  await expect(query).toHaveValue('');
  await click('关闭');
  expect(await rewardSnapshot()).toEqual(before);
});

test('Group dates intersect monthly filters and search before paging, totals and both CSVs', async ({ page }) => {
  const { dialog, click, rows, search, rewardSnapshot, download } = await openMonthlyFilterFixture(page, [
    ...Array.from({ length: 26 }, (_, i) =>
      `2027-01-08,,CAFE EAST ${i + 1},10,CNY,debit,exclude,0012`),
    '2027-01-11,2027-01-09,CAFE EAST RETURN,3.25,CNY,credit,exclude,0012',
    '2027-01-06,,CAFE EAST OUTSIDE,99,CNY,debit,exclude,0012',
    '2027-01-07,,CAFE EAST EARLY,5,CNY,debit,exclude,0012',
    '2027-01-10,,CAFE EAST LATE,7,CNY,debit,exclude,0012',
    '2027-01-09,,CAFE WEST,8,CNY,debit,exclude,0012',
  ]);
  const before = await rewardSnapshot();
  await click('下一页');
  await click('未计入 60 笔');
  const from = dialog.getByLabel('交易起始日期');
  const to = dialog.getByLabel('交易截止日期');
  const sort = dialog.getByLabel('排序');
  await search.fill('cafe');
  await from.fill('2027-01-07');
  await to.fill('2027-01-10');
  await sort.selectOption('amountAsc');
  await click('下一页');
  await dialog.getByText('按未计入原因汇总').click();
  const original = await rows.allTextContents();
  const group = dialog.locator('.pulse-reason-totals li button').filter({ hasText: '已设为不计奖赏 · CNY' });
  await group.click();
  const query = dialog.getByRole('searchbox', { name: '在组内搜索商户或交易描述' });
  const totals = dialog.getByRole('region', { name: '全部匹配交易金额汇总' });
  const details = dialog.getByRole('button', { name: '导出未计入交易 CSV', exact: true });
  const summary = dialog.getByRole('button', { name: '导出未计入交易汇总 CSV' });
  await query.fill('east');
  await click('下一页');
  await from.fill('2027-01-08');
  await expect(dialog).toContainText('第 1–25 笔，共 28 笔');
  await click('下一页');
  await to.fill('2027-01-09');
  await expect(dialog).toContainText('组内匹配 27 笔，共 30 笔');
  await expect(dialog).toContainText('第 1–25 笔，共 27 笔');
  await expect(totals).toHaveText('CNY消费 260.00退款 -3.25净额 256.75');
  await click('下一页');
  const lines = await download(details);
  expect(lines).toHaveLength(27);
  expect(lines[0]).toContain('"2027-01-09","按交易日期","2027-01-11","0012","CAFE EAST RETURN"');
  for (let i = 1; i <= 26; i++) {
    expect(lines[i]).toContain(`"2027-01-08","按记账日期","2027-01-08","0012","CAFE EAST ${i}"`);
  }
  expect(await download(summary)).toEqual([
    '"2027-01","CNY","27","26","1","0","0","260.00","-3.25","256.75"',
  ]);
  await click('合资格 26 笔');
  await expect(rows).toContainText('CAFE PAY 26');
  await click('未计入 60 笔');
  await expect(dialog).toContainText('第 26–27 笔，共 27 笔');
  await click('清空日期筛选');
  await expect(query).toHaveValue('east');
  await expect(dialog).toContainText('第 1–25 笔，共 29 笔');
  await expect(totals).toHaveText('CNY消费 272.00退款 -3.25净额 268.75');
  await from.fill('2027-01-09');
  await to.fill('2027-01-08');
  await expect(dialog.getByRole('alert')).toContainText('起始日期不能晚于结束日期');
  await expect(details).toBeDisabled();
  await expect(summary).toBeDisabled();
  await expect(totals).toHaveCount(0);
  await to.fill('2027-01-09');
  await expect(totals).toHaveText('CNY消费 0.00退款 -3.25净额 -3.25');
  await click('清空搜索');
  await expect(totals).toHaveText('CNY消费 8.00退款 -3.25净额 4.75');
  await click('返回原因汇总');
  await expect(group).toBeFocused();
  await expect(search).toHaveValue('cafe');
  await expect(from).toHaveValue('2027-01-07');
  await expect(to).toHaveValue('2027-01-10');
  await expect(sort).toHaveValue('amountAsc');
  await expect(dialog).toContainText('第 26–30 笔，共 30 笔');
  expect(await rows.allTextContents()).toEqual(original);
  await click('关闭');
  expect(await rewardSnapshot()).toEqual(before);
});

test('Group card counts follow search and dates while both exports include every matching page', async ({ page }) => {
  const { dialog, click, rows, search, rewardSnapshot, download } = await openMonthlyFilterFixture(page, [
    ...Array.from({ length: 26 }, (_, i) =>
      `2027-01-08,,CAFE EAST ${i + 1},10,CNY,debit,exclude,0012`),
    '2027-01-09,,CAFE EAST RETURN,3.25,CNY,credit,exclude,0012',
    '2027-01-09,,CAFE EAST OTHER,7,CNY,debit,exclude,2222',
    '2027-01-09,,CAFE EAST UNKNOWN,4,CNY,debit,exclude,',
    '2027-01-09,,CAFE WEST,9,CNY,debit,exclude,2222',
    '2027-01-07,,CAFE EAST EARLY,5,CNY,debit,exclude,0012',
  ]);
  const before = await rewardSnapshot();
  await click('下一页');
  await click('未计入 60 笔');
  await search.fill('cafe');
  const sort = dialog.getByLabel('排序');
  await sort.selectOption('amountAsc');
  await click('下一页');
  await dialog.getByText('按未计入原因汇总').click();
  const original = await rows.allTextContents();
  const group = dialog.locator('.pulse-reason-totals li button').filter({ hasText: '已设为不计奖赏 · CNY' });
  await group.click();
  const card = dialog.getByRole('combobox', { name: '卡号末四位' });
  const query = dialog.getByRole('searchbox', { name: '在组内搜索商户或交易描述' });
  const totals = dialog.getByRole('region', { name: '全部匹配交易金额汇总' });
  const counts = async (first, other, missing) => {
    const options = card.locator('option');
    await expect(options).toHaveCount(4);
    for (const label of [
      `全部卡片 · ${first + other + missing} 笔`, `0012 · ${first} 笔`,
      `2222 · ${other} 笔`, `末四位未记录 · ${missing} 笔`,
    ]) await expect(card.getByRole('option', { name: label, exact: true })).toHaveCount(1);
  };
  await counts(28, 2, 1);
  await query.fill('east');
  await counts(28, 1, 1);
  await dialog.getByLabel('交易起始日期').fill('2027-01-08');
  await dialog.getByLabel('交易截止日期').fill('2027-01-09');
  await counts(27, 1, 1);
  await click('下一页');
  await card.selectOption('0012');
  await counts(27, 1, 1);
  await expect(dialog).toContainText('第 1–25 笔，共 27 笔');
  await expect(totals).toHaveText('CNY消费 260.00退款 -3.25净额 256.75');
  await click('下一页');
  const lines = await download(dialog.getByRole('button', { name: '导出未计入交易 CSV' }));
  expect(lines).toHaveLength(27);
  expect(lines[0]).toContain('"0012","CAFE EAST RETURN"');
  for (let i = 1; i <= 26; i++) expect(lines[i]).toContain(`"0012","CAFE EAST ${i}"`);
  expect(await download(dialog.getByRole('button', { name: '导出未计入交易汇总 CSV' }))).toEqual([
    '"2027-01","CNY","27","26","1","0","0","260.00","-3.25","256.75"',
  ]);
  await click('合资格 26 笔');
  await expect(rows).toContainText('CAFE PAY 26');
  await click('未计入 60 笔');
  await expect(card).toHaveValue('0012');
  await expect(dialog).toContainText('第 26–27 笔，共 27 笔');
  await card.selectOption('all');
  await expect(dialog).toContainText('第 1–25 笔，共 29 笔');
  await expect(totals).toHaveText('CNY消费 271.00退款 -3.25净额 267.75');
  await expect(query).toHaveValue('east');
  await expect(sort).toHaveValue('amountAsc');
  await card.selectOption('missing');
  await expect(rows).toContainText('CAFE EAST UNKNOWN');
  await query.fill('west');
  await counts(0, 1, 0);
  await expect(rows).toHaveCount(0);
  await card.selectOption('2222');
  await expect(rows).toContainText('CAFE WEST');
  await click('返回原因汇总');
  await expect(group).toBeFocused();
  await expect(card).toHaveValue('all');
  await expect(search).toHaveValue('cafe');
  await expect(sort).toHaveValue('amountAsc');
  expect(await rows.allTextContents()).toEqual(original);
  await card.selectOption('2222');
  await group.click();
  await expect(card.locator('option')).toHaveText(['全部卡片 · 2 笔', '2222 · 2 笔']);
  await expect(query).toHaveValue('');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(card).toBeInViewport();
  await expect(query).toBeInViewport();
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await click('返回原因汇总');
  await expect(card).toHaveValue('2222');
  await click('关闭');
  expect(await rewardSnapshot()).toEqual(before);
});

test('Group original amount bounds narrow card counts, totals and exports without changing the monthly view', async ({ page }) => {
  const { dialog, click, rows, search, rewardSnapshot, download } = await openMonthlyFilterFixture(page, [
    ...Array.from({ length: 26 }, (_, i) =>
      `2027-01-08,,CAFE EAST ${i + 1},10,HKD,debit,exclude,0012`),
    '2027-01-09,,CAFE EAST RETURN,3.25,HKD,credit,exclude,0012',
    '2027-01-09,,CAFE EAST LOW,3.24,HKD,credit,exclude,0012',
    '2027-01-09,,CAFE EAST HIGH,10.01,HKD,debit,exclude,0012',
    '2027-01-09,,CAFE EAST OTHER,7,HKD,debit,exclude,2222',
    '2027-01-09,,CAFE WEST,9,HKD,debit,exclude,0012',
    '2027-01-07,,CAFE EAST EARLY,5,HKD,debit,exclude,0012',
    '2027-01-09,,CAFE EAST UNKNOWN,11,HKD,debit,exclude,',
  ]);
  const before = await rewardSnapshot();
  await click('下一页');
  await click('未计入 62 笔');
  await search.fill('cafe');
  const sort = dialog.getByLabel('排序');
  const min = dialog.getByLabel('最低金额');
  const max = dialog.getByLabel('最高金额');
  await min.fill('3');
  await sort.selectOption('amountAsc');
  await click('下一页');
  await dialog.getByText('按未计入原因汇总').click();
  const original = await rows.allTextContents();
  const group = dialog.locator('.pulse-reason-totals li button').filter({ hasText: '已设为不计奖赏 · HKD' });
  await group.click();
  const card = dialog.getByRole('combobox', { name: '卡号末四位' });
  const query = dialog.getByRole('searchbox', { name: '在组内搜索商户或交易描述' });
  const totals = dialog.getByRole('region', { name: '全部匹配交易金额汇总' });
  const details = dialog.getByRole('button', { name: '导出未计入交易 CSV' });
  const summary = dialog.getByRole('button', { name: '导出未计入交易汇总 CSV' });
  await query.fill('east');
  await dialog.getByLabel('交易起始日期').fill('2027-01-08');
  await dialog.getByLabel('交易截止日期').fill('2027-01-09');
  await card.selectOption('0012');
  await click('下一页');
  await min.fill('3.25');
  await expect(dialog).toContainText('第 1–25 笔，共 28 笔');
  await expect(totals).toHaveText('HKD消费 270.01退款 -3.25净额 266.76');
  await click('下一页');
  await max.fill('10');
  await expect(dialog).toContainText('第 1–25 笔，共 27 笔');
  await expect(card.locator('option')).toHaveText([
    '全部卡片 · 28 笔', '0012 · 27 笔', '2222 · 1 笔', '末四位未记录 · 0 笔',
  ]);
  await expect(totals).toHaveText('HKD消费 260.00退款 -3.25净额 256.75');
  await click('下一页');
  const lines = await download(details);
  expect(lines).toHaveLength(27);
  expect(lines[0]).toContain('"HKD","-3.25","退款"');
  for (let i = 1; i <= 26; i++) expect(lines[i]).toContain(`"0012","CAFE EAST ${i}"`);
  expect(await download(summary)).toEqual([
    '"2027-01","HKD","27","26","1","0","0","260.00","-3.25","256.75"',
  ]);
  await click('合资格 26 笔');
  await expect(rows).toContainText('CAFE PAY 26');
  await click('未计入 62 笔');
  await expect(dialog).toContainText('第 26–27 笔，共 27 笔');
  await click('清空金额筛选');
  await expect(dialog).toContainText('第 1–25 笔，共 29 笔');
  await expect(totals).toHaveText('HKD消费 270.01退款 -6.49净额 263.52');
  await expect(card.locator('option')).toHaveText([
    '全部卡片 · 31 笔', '0012 · 29 笔', '2222 · 1 笔', '末四位未记录 · 1 笔',
  ]);
  await expect(card).toHaveValue('0012');
  await expect(query).toHaveValue('east');
  await expect(sort).toHaveValue('amountAsc');
  await min.fill('3.25');
  await max.fill('3.24');
  await expect(dialog.getByRole('alert')).toContainText('最低金额不能高于最高金额');
  await expect(details).toBeDisabled();
  await expect(summary).toBeDisabled();
  await expect(totals).toHaveCount(0);
  await max.fill('3.25');
  await expect(totals).toHaveText('HKD消费 0.00退款 -3.25净额 -3.25');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(min).toBeInViewport();
  await expect(max).toBeInViewport();
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await click('返回原因汇总');
  await expect(group).toBeFocused();
  await expect(min).toHaveValue('3');
  await expect(max).toHaveValue('');
  await expect(search).toHaveValue('cafe');
  await expect(sort).toHaveValue('amountAsc');
  expect(await rows.allTextContents()).toEqual(original);
  await click('关闭');
  expect(await rewardSnapshot()).toEqual(before);
});

test('Clear all group filters restores only the parent scope and retains independent view settings', async ({ page }) => {
  const { dialog, click, rows, search, rewardSnapshot, download } = await openMonthlyFilterFixture(page, [
    ...Array.from({ length: 51 }, (_, i) =>
      `2027-01-08,,CAFE EAST ${i + 1},10,HKD,debit,exclude,0012`),
    '2027-01-09,,CAFE EAST RETURN,5,HKD,credit,exclude,0012',
    '2027-01-09,,CAFE EAST OTHER,7,HKD,debit,exclude,2222',
    '2027-01-07,,CAFE WEST,8,HKD,debit,exclude,0012',
    '2027-01-09,,CAFE EAST UNKNOWN,15,HKD,debit,exclude,',
    '2027-01-09,,CAFE OUTSIDE,1,HKD,debit,exclude,3333',
  ]);
  const before = await rewardSnapshot();
  await click('下一页');
  await click('未计入 85 笔');
  const reset = dialog.getByRole('button', { name: '清空全部筛选', exact: true });
  await expect(reset).toHaveCount(0);
  const min = dialog.getByLabel('最低金额');
  const max = dialog.getByLabel('最高金额');
  const sort = dialog.getByLabel('排序');
  const size = dialog.getByLabel('每页笔数');
  await search.fill('cafe');
  await min.fill('2');
  await sort.selectOption('amountDesc');
  await click('下一页');
  await dialog.getByText('按未计入原因汇总').click();
  const original = await rows.allTextContents();
  const group = dialog.locator('.pulse-reason-totals li button').filter({ hasText: '已设为不计奖赏 · HKD' });
  await group.click();
  await expect(reset).toBeDisabled();
  const query = dialog.getByRole('searchbox', { name: '在组内搜索商户或交易描述' });
  const card = dialog.getByLabel('卡号末四位');
  const from = dialog.getByLabel('交易起始日期');
  const to = dialog.getByLabel('交易截止日期');
  const totals = dialog.getByRole('region', { name: '全部匹配交易金额汇总' });
  await size.selectOption('50');
  await sort.selectOption('amountAsc');
  await query.fill('east');
  await from.fill('2027-01-08');
  await to.fill('2027-01-09');
  await card.selectOption('0012');
  await min.fill('5');
  await max.fill('10');
  await click('下一页');
  await expect(dialog).toContainText('第 51–52 笔，共 52 笔');
  await expect(totals).toHaveText('HKD消费 510.00退款 -5.00净额 505.00');
  const type = dialog.getByLabel('交易类型');
  await expect(type.locator('option')).toHaveText([
    '全部类型 · 52 笔', '消费 · 51 笔', '退款 · 1 笔', '还款 · 0 笔', '费用 · 0 笔',
  ]);
  await type.selectOption('spend');
  await expect(dialog).toContainText('第 1–50 笔，共 51 笔');
  await expect(totals).toHaveText('HKD消费 510.00退款 0.00净额 510.00');
  await expect(card.locator('option').first()).toHaveText('全部卡片 · 52 笔');
  await click('下一页');
  const lines = await download(dialog.getByRole('button', { name: '导出未计入交易 CSV' }));
  expect(lines).toHaveLength(51);
  for (let i = 0; i < 51; i++) expect(lines[i]).toContain(`"0012","CAFE EAST ${i + 1}"`);
  expect(await download(dialog.getByRole('button', { name: '导出未计入交易汇总 CSV' }))).toEqual([
    '"2027-01","HKD","51","51","0","0","0","510.00","0.00","510.00"',
  ]);
  await expect(dialog).toContainText('第 51–51 笔，共 51 笔');
  await type.selectOption('credit');
  await expect(rows).toContainText('CAFE EAST RETURN');
  await expect(totals).toHaveText('HKD消费 0.00退款 -5.00净额 -5.00');
  await expect(sort).toHaveValue('amountAsc');
  await expect(size).toHaveValue('50');
  await reset.click();
  await expect(type).toHaveValue('all');
  await expect(reset).toBeDisabled();
  for (const field of [query, from, to, min, max]) await expect(field).toHaveValue('');
  await expect(card).toHaveValue('all');
  await expect(card.locator('option')).toHaveText([
    '全部卡片 · 55 笔', '0012 · 53 笔', '2222 · 1 笔', '末四位未记录 · 1 笔',
  ]);
  await expect(sort).toHaveValue('amountAsc');
  await expect(size).toHaveValue('50');
  await expect(dialog).toContainText('第 1–50 笔，共 55 笔');
  await expect(rows.first()).toContainText('CAFE EAST RETURN');
  await expect(totals).toHaveText('HKD消费 540.00退款 -5.00净额 535.00');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(reset).toBeInViewport();
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await min.fill('15');
  await max.fill('5');
  await expect(dialog.getByRole('alert')).toBeVisible();
  await reset.click();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await expect(dialog).toContainText('第 1–50 笔，共 55 笔');
  await click('返回原因汇总');
  await expect(group).toBeFocused();
  await expect(search).toHaveValue('cafe');
  await expect(min).toHaveValue('2');
  await expect(sort).toHaveValue('amountDesc');
  await expect(size).toHaveValue('25');
  await expect(dialog).toContainText('第 26–50 笔，共 82 笔');
  expect(await rows.allTextContents()).toEqual(original);
  await click('合资格 26 笔');
  await expect(rows).toContainText('CAFE PAY 26');
  await click('关闭');
  expect(await rewardSnapshot()).toEqual(before);
});

test('Pulse remembers group sort and page size across visits without restoring group filters or pages', async ({ page }) => {
  const { dialog, months, click, rows, search, rewardSnapshot } = await openMonthlyFilterFixture(page, [
    ...Array.from({ length: 107 }, (_, i) =>
      `2027-01-06,,MARKET SHOP ${i + 1},${i + 1},CNY,debit,standard,0012`),
    ...Array.from({ length: 55 }, (_, i) =>
      `2027-01-07,,MARKET OTHER ${i + 1},${i + 1},HKD,debit,exclude,2222`),
  ]);
  const before = await rewardSnapshot();
  await click('下一页');
  await click('未计入 191 笔');
  const sort = dialog.getByLabel('排序');
  const size = dialog.getByLabel('每页笔数');
  const query = dialog.getByRole('searchbox', { name: '在组内搜索商户或交易描述' });
  const group = currency => dialog.locator('.pulse-reason-totals li button').filter({ hasText: currency });
  const first = async (limit, order, total) => {
    await expect(size).toHaveValue(String(limit));
    await expect(sort).toHaveValue(order);
    await expect(dialog).toContainText(`第 1–${Math.min(limit, total)} 笔，共 ${total} 笔`);
    await expect(rows).toHaveCount(Math.min(limit, total));
  };
  await search.fill('market');
  await sort.selectOption('dateAsc');
  await click('下一页');
  await dialog.getByText('按未计入原因汇总').click();
  const original = await rows.allTextContents();
  const checkParent = async () => {
    await expect(search).toHaveValue('market');
    await expect(sort).toHaveValue('dateAsc');
    await expect(size).toHaveValue('25');
    await expect(dialog).toContainText('第 26–50 笔，共 162 笔');
    expect(await rows.allTextContents()).toEqual(original);
  };

  await group('CNY').click();
  await first(25, 'dateAsc', 107);
  await sort.selectOption('amountDesc');
  await size.selectOption('50');
  await query.fill('shop');
  await click('下一页');
  await click('返回原因汇总');
  await checkParent();
  await expect(group('CNY')).toBeFocused();
  await group('CNY').click();
  await first(50, 'amountDesc', 107);
  await expect(query).toHaveValue('');
  await expect(rows.first()).toContainText('MARKET SHOP 107');
  await click('下一页');
  await dialog.getByLabel('最低金额').fill('8');
  await first(50, 'amountDesc', 100);
  await click('下一页');
  await click('清空全部筛选');
  await first(50, 'amountDesc', 107);
  await click('下一页');
  await page.keyboard.press('Escape');
  await checkParent();

  await group('HKD').click();
  await first(50, 'amountDesc', 55);
  await expect(rows.first()).toContainText('MARKET OTHER 55');
  await sort.selectOption('amountAsc');
  await size.selectOption('100');
  await click('返回原因汇总');
  await checkParent();
  await group('CNY').click();
  await first(100, 'amountAsc', 107);
  await click('下一页');
  await click('合资格 26 笔');
  await expect(rows).toContainText('CAFE PAY 26');
  await click('未计入 191 笔');
  await expect(dialog).toContainText('第 101–107 笔，共 107 笔');
  await click('关闭');
  await months.first().getByRole('button', { name: /未计入/ }).click();
  await first(25, 'dateAsc', 191);
  await dialog.getByText('按未计入原因汇总').click();
  await group('非合资格支付渠道 · CNY').click();
  // Reopening the month also includes the fixture's bakery transaction without a card suffix.
  await first(100, 'amountAsc', 134);
  await click('关闭');
  await months.nth(1).getByRole('button', { name: /未计入/ }).click();
  await dialog.getByText('按未计入原因汇总').click();
  await group('CNY').click();
  await first(100, 'amountAsc', 1);
  await click('关闭');
  expect(await rewardSnapshot()).toEqual(before);
});

test('Group repayment and fee filters count rows without adding to spend or refunds', async ({ page }) => {
  const { dialog, click, rows, download, rewardSnapshot } = await openMonthlyFilterFixture(page, [], [
    '2027-01-07,,PAYMENT,500,CNY,credit,standard,1234,repayment',
    '2027-01-08,,CHARGE,10,CNY,debit,standard,1234,fee',
  ]);
  const before = await rewardSnapshot();
  await click('未计入 31 笔');
  await dialog.getByText('按未计入原因汇总').click();
  const type = dialog.getByLabel('交易类型');
  const summary = dialog.getByRole('button', { name: '导出未计入交易汇总 CSV' });
  for (const [reason, category, merchant, counts] of [
    ['还款', 'repayment', 'PAYMENT', '"1","0"'],
    ['费用 / 利息', 'fee', 'CHARGE', '"0","1"'],
  ]) {
    await dialog.locator('.pulse-reason-totals li button').filter({ hasText: reason + ' · CNY' }).click();
    await expect(type).toHaveValue('all');
    await expect(type.locator('option[value="' + category + '"]')).toContainText('1 笔');
    await type.selectOption('spend');
    await expect(summary).toBeDisabled();
    await expect(dialog).toContainText('组内匹配 0 笔');
    await type.selectOption(category);
    await expect(rows).toContainText(merchant);
    expect(await download(summary)).toEqual([
      `"2027-01","CNY","1","0","0",${counts},"0.00","0.00","0.00"`,
    ]);
    await click('返回原因汇总');
    await expect(dialog.locator('.pulse-reason-totals')).toHaveJSProperty('open', true);
  }
  await click('关闭');
  expect(await rewardSnapshot()).toEqual(before);
});

test('Group payment channels combine with type, card, dates, amount and search across both CSVs', async ({ page }) => {
  const { dialog, click, rows, search, rewardSnapshot, download } = await openMonthlyFilterFixture(page, [
    ...Array.from({ length: 51 }, (_, i) =>
      `2027-01-08,,CAFE EAST ${i + 1},10,HKD,debit,applePay,0012`),
    '2027-01-09,,CAFE EAST RETURN,5,HKD,credit,applePay,0012',
    '2027-01-09,,CAFE EAST WEB,7,HKD,debit,online,0012',
    '2027-01-09,,CAFE EAST UNKNOWN,6,HKD,debit,,0012',
    '2027-01-09,,CAFE EAST OTHER,5,HKD,credit,online,2222',
    '2027-01-09,,CAFE WEST,8,HKD,debit,standard,0012',
    '2027-01-07,,CAFE EAST EARLY,8,HKD,debit,standard,0012',
    '2027-01-09,,CAFE EAST HIGH,11,HKD,debit,standard,0012',
  ]);
  const before = await rewardSnapshot();
  await click('下一页');
  await click('未计入 87 笔');
  await search.fill('cafe');
  const sort = dialog.getByLabel('排序');
  const size = dialog.getByLabel('每页笔数');
  await sort.selectOption('amountDesc');
  await click('下一页');
  const original = await rows.allTextContents();
  await dialog.getByText('按未计入原因汇总').click();
  const group = dialog.locator('.pulse-reason-totals li button').filter({ hasText: '未标记澳门币消费 · HKD' });
  await group.click();
  const channel = dialog.getByLabel('支付渠道', { exact: true });
  const type = dialog.getByLabel('交易类型');
  const card = dialog.getByLabel('卡号末四位');
  const totals = dialog.getByRole('region', { name: '全部匹配交易金额汇总' });
  const detail = dialog.getByRole('button', { name: '导出未计入交易 CSV' });
  const summary = dialog.getByRole('button', { name: '导出未计入交易汇总 CSV' });
  await size.selectOption('50');
  await sort.selectOption('amountAsc');
  await dialog.getByRole('searchbox').fill('east');
  await dialog.getByLabel('交易起始日期').fill('2027-01-08');
  await dialog.getByLabel('交易截止日期').fill('2027-01-09');
  await dialog.getByLabel('最低金额').fill('5');
  await dialog.getByLabel('最高金额').fill('10');
  await card.selectOption('0012');
  const count = key => channel.locator(`option[value="${key}"]`);
  await expect(count('all')).toHaveText('全部渠道 · 54 笔');
  await expect(count('applePay')).toHaveText('Apple Pay · 52 笔');
  await expect(count('online')).toHaveText('网上签账 · 1 笔');
  await expect(count('unknown')).toHaveText('待确认渠道 · 1 笔');
  await expect(count('standard')).toHaveText('普通支付 · 0 笔');
  await click('下一页');
  await channel.selectOption('applePay');
  await expect(dialog).toContainText('第 1–50 笔，共 52 笔');
  await expect(type.locator('option')).toHaveText([
    '全部类型 · 52 笔', '消费 · 51 笔', '退款 · 1 笔', '还款 · 0 笔', '费用 · 0 笔',
  ]);
  await expect(totals).toHaveText('HKD消费 510.00退款 -5.00净额 505.00');
  await type.selectOption('spend');
  await expect(count('applePay')).toHaveText('Apple Pay · 51 笔');
  await expect(count('all')).toHaveText('全部渠道 · 53 笔');
  await click('下一页');
  const lines = await download(detail);
  expect(lines).toHaveLength(51);
  for (let i = 0; i < 51; i++) expect(lines[i]).toContain(`"CAFE EAST ${i + 1}","Apple Pay"`);
  expect(await download(summary)).toEqual([
    '"2027-01","HKD","51","51","0","0","0","510.00","0.00","510.00"',
  ]);
  await expect(dialog).toContainText('第 51–51 笔，共 51 笔');
  await channel.selectOption('online');
  await expect(type).toHaveValue('spend');
  await expect(type.locator('option[value="credit"]')).toHaveText('退款 · 0 笔');
  await expect(totals).toHaveText('HKD消费 7.00退款 0.00净额 7.00');
  await channel.selectOption('standard');
  await expect(detail).toBeDisabled();
  await expect(summary).toBeDisabled();
  await channel.selectOption('unknown');
  await expect(rows).toContainText('CAFE EAST UNKNOWN');
  expect((await download(detail))[0]).toContain('"待确认渠道"');
  await expect(sort).toHaveValue('amountAsc');
  await expect(size).toHaveValue('50');
  await click('返回原因汇总');
  await expect(group).toBeFocused();
  await expect(search).toHaveValue('cafe');
  await expect(sort).toHaveValue('amountDesc');
  await expect(size).toHaveValue('25');
  expect(await rows.allTextContents()).toEqual(original);
  await group.click();
  await channel.selectOption('online');
  await click('清空全部筛选');
  await expect(channel).toHaveValue('all');
  await expect(dialog).toContainText('第 1–50 笔，共 58 笔');
  await click('合资格 26 笔');
  await expect(rows).toContainText('CAFE PAY 26');
  await click('关闭');
  expect(await rewardSnapshot()).toEqual(before);
});

test('Channel totals cover every filtered group page and export without changing the monthly view', async ({ page }) => {
  const { dialog, click, rows, search, rewardSnapshot, download } = await openMonthlyFilterFixture(page, [
    ...Array.from({ length: 26 }, (_, i) =>
      `2027-01-08,,CAFE EAST ${i + 1},10,HKD,debit,applePay,0012`),
    '2027-01-09,,CAFE EAST RETURN,5,HKD,credit,applePay,0012',
    '2027-01-09,,CAFE EAST WEB,7,HKD,debit,online,0012',
    '2027-01-09,,CAFE EAST UNKNOWN,6,HKD,credit,,0012',
    '2027-01-09,,CAFE EAST OTHER,5,HKD,credit,online,2222',
    '2027-01-09,,CAFE WEST,8,HKD,debit,standard,0012',
    '2027-01-07,,CAFE EAST EARLY,8,HKD,debit,standard,0012',
    '2027-01-09,,CAFE EAST HIGH,11,HKD,debit,standard,0012',
    '2027-01-09,,BAKERY EAST,9,HKD,debit,standard,0012',
  ]);
  const before = await rewardSnapshot();
  await click('下一页');
  await click('未计入 63 笔');
  await search.fill('cafe');
  const sort = dialog.getByLabel('排序');
  await sort.selectOption('amountDesc');
  await click('下一页');
  const original = await rows.allTextContents();
  await dialog.getByText('按未计入原因汇总').click();
  const group = dialog.locator('.pulse-reason-totals li button').filter({ hasText: '未标记澳门币消费 · HKD' });
  await group.click();
  await dialog.getByText('按支付渠道汇总', { exact: true }).click();
  const channels = dialog.locator('.pulse-channel-totals li');
  const csv = dialog.getByRole('button', { name: '导出渠道汇总 CSV' });
  await expect(channels).toHaveCount(4);
  await dialog.getByRole('searchbox').fill('east');
  await dialog.getByLabel('交易起始日期').fill('2027-01-08');
  await dialog.getByLabel('交易截止日期').fill('2027-01-09');
  await dialog.getByLabel('最低金额').fill('5');
  await dialog.getByLabel('最高金额').fill('10');
  await dialog.getByLabel('卡号末四位').selectOption('0012');
  await expect(channels).toHaveText([
    'Apple Pay · HKD27 笔消费 260.00退款 -5.00净额 255.00消费 26 笔退款 1 笔还款 0 笔费用 0 笔',
    '网上签账 · HKD1 笔消费 7.00退款 0.00净额 7.00消费 1 笔退款 0 笔还款 0 笔费用 0 笔',
    '待确认渠道 · HKD1 笔消费 0.00退款 -6.00净额 -6.00消费 0 笔退款 1 笔还款 0 笔费用 0 笔',
  ]);
  const expected = [
    '"2027-01","未标记澳门币消费","Apple Pay","HKD","27","26","1","0","0","260.00","-5.00","255.00"',
    '"2027-01","未标记澳门币消费","网上签账","HKD","1","1","0","0","0","7.00","0.00","7.00"',
    '"2027-01","未标记澳门币消费","待确认渠道","HKD","1","0","1","0","0","0.00","-6.00","-6.00"',
  ];
  expect(await download(csv)).toEqual(expected);
  await sort.selectOption('amountAsc');
  await click('下一页');
  const lastPage = await rows.allTextContents();
  expect(await download(csv)).toEqual(expected);
  await expect(dialog).toContainText('第 26–29 笔，共 29 笔');
  expect(await rows.allTextContents()).toEqual(lastPage);
  await dialog.getByLabel('交易类型').selectOption('credit');
  await expect(channels).toHaveCount(2);
  await expect(channels.first()).toContainText('净额 -5.00');
  await dialog.getByLabel('支付渠道', { exact: true }).selectOption('unknown');
  await expect(channels).toHaveCount(1);
  expect(await download(csv)).toEqual([expected[2]]);
  await dialog.getByLabel('交易类型').selectOption('spend');
  await expect(channels).toHaveCount(0);
  await expect(csv).toBeDisabled();
  await click('清空全部筛选');
  await expect(channels).toHaveCount(4);
  await expect(csv).toBeEnabled();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await dialog.locator('.pulse-month-scroll').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await click('返回原因汇总');
  await expect(group).toBeFocused();
  await expect(search).toHaveValue('cafe');
  await expect(sort).toHaveValue('amountDesc');
  await expect(dialog).toContainText('第 26–50 笔，共 60 笔');
  expect(await rows.allTextContents()).toEqual(original);
  await click('合资格 26 笔');
  await expect(rows).toContainText('CAFE PAY 26');
  await click('关闭');
  expect(await rewardSnapshot()).toEqual(before);
});
