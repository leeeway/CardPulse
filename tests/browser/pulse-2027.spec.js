import { test, expect } from '@playwright/test';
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
