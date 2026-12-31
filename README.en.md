# CardPulse

**Organize credit card statements, reconcile transactions, and estimate cashback in your browser.**

[简体中文](README.md) · [繁體中文](README.zh-TW.md) · **English**

CardPulse processes credit card PDF statements locally. Import a supported statement to filter transactions by merchant, currency, or direction, check whether statement balances reconcile, and estimate cashback using the built-in rules. To keep your records, encrypt and save them in a local vault with a master password.

It is designed for people who want to organize several months of statements while keeping transaction details on their own device. Workspaces cover HSBC, BOCHK, CNCBI, Hang Seng, Standard Chartered, Citi, DBS, and other banks. HSBC has a parser for specific PDF layouts; every bank supports standard CSV transactions and custom campaigns.

[Desktop downloads](#desktop-downloads-and-installation) · [Quick start](#quick-start) · [Using CardPulse](#using-cardpulse) · [Supported features and formats](#supported-features-and-formats) · [Privacy and data](#privacy-and-data) · [Development and contributions](#development-and-contributions)

## What it does

- **Organize transactions**: Import PDFs / standard CSVs in batches and view transaction dates, merchants, currencies, amounts, and detected payment channels. Search, filter, and export to CSV.
- **Check statement balances**: Reconcile each currency using “opening balance + debits − credits = closing balance,” with a status and any difference shown.
- **Estimate cashback** by year and inspect rewards, refund deductions and remaining allowances for each Pulse transaction.
- **Save encrypted records**: Store encrypted transactions, statement summaries, and campaign configurations in the current browser or desktop app data directory. Restore them with your master password after reloading, or manually lock or clear the vault.
- **Reduce import mistakes**: Detect repeated PDF content and flag parsing issues and unsaved changes.

## Desktop downloads and installation

Download the `v0.2.0` desktop release from [GitHub Releases](https://github.com/leeeway/CardPulse/releases). End users do not need Node.js, a development server, an account, or a business backend.

| System | Download | Installation |
| --- | --- | --- |
| macOS 13+ · Apple silicon | `CardPulse-0.2.0-mac-arm64.dmg` | Open the DMG and drag CardPulse to Applications |
| macOS 13+ · Intel | `CardPulse-0.2.0-mac-x64.dmg` | Open the DMG and drag CardPulse to Applications |
| Windows 10 / 11 · x64 | `CardPulse-0.2.0-win-x64.exe` | Run the per-user installation wizard and choose a destination |

ZIP archives are also provided for Mac. Mac packages use ad-hoc signing without Apple Developer ID signing or notarization; Windows packages have no Authenticode publisher signature. Your OS may block the first launch. After checking the source and SHA-256, decide whether to use macOS System Settings → Privacy & Security → Open Anyway, or the Windows SmartScreen prompts. Do not disable system-wide security protections.

The release includes `SHA256SUMS.txt`. Place it alongside downloaded packages. On macOS, run `shasum -a 256 -c SHA256SUMS.txt`; entries for packages you did not download report missing files and can be ignored. On Windows PowerShell, compare `Get-FileHash .\CardPulse-0.2.0-win-x64.exe -Algorithm SHA256` with the manifest.

Packaged Mac apps undergo startup, parsing, and persistence tests. The Windows installer is cross-built on macOS and has not undergone native Windows runtime acceptance testing. Report issues through Issues. Export an encrypted backup before uninstalling.

Desktop records are stored in the current OS user profile: `~/Library/Application Support/CardPulse/vault.cardpulse` on macOS, or `%APPDATA%/CardPulse/vault.cardpulse` on Windows. Updates reuse this directory; installers contain no personal statements. The Windows uninstaller does not actively delete application data, but manual system cleanup may remove it.

### Offline operation and migration

- Startup no longer requests exchange rates automatically. Enter a rate manually, or explicitly select the online reference-rate button. The desktop renderer blocks remote network resources; bank reference links open in your system browser.
- The web app uses IndexedDB; the desktop app uses a local encrypted file. They do not sync automatically.
- Unlock your existing web vault and export an encrypted backup. Restore that backup in the desktop app with its password. After confirmation, restore replaces the destination’s transactions, campaigns, and rate settings. Back up existing records first.
- `.cardpulse` backups contain AES-GCM ciphertext, not CSV. Forgotten passwords cannot be recovered. A backup includes the current workspace but does not replace saving the local vault.
- The desktop app on the main branch requires you to save a copy of the existing vault to a new file before restoring a backup. Canceling, choosing an existing filename, or failing to save the copy leaves the original vault in place. You can also use this flow to restore a compatible backup when the local vault file is damaged. The copy retains its original password, and the restored vault uses the backup password.
- If a save fails, you can retry or export the current workspace as an encrypted backup. After you set a master password, the desktop app on the main branch writes a separate encrypted recovery draft for applied changes to transactions, statements, campaigns, and rates, plus pending campaign and rate form inputs. The recovery status tells you when that draft has reached disk.
- **Select transactions**  After reopening and unlocking the desktop app, browse and select added, edited, and deleted transactions by page. Select or clear the current group or page while keeping selections outside it. Combine bank, card, currency, amount range, transaction date range, merchant or description search, and Show selected only. The amount range includes both limits and compares each transaction in its original currency. If the transaction date is missing, filtering uses the posting date. Filter results and pending recovery counts are shown separately. Changing filters or pages keeps your selections. You can select or clear every matching transaction across all groups and pages.
- **Review hidden selections**  Select the hidden count to review hidden checked transactions by page and clear them individually, by page, or all at once. Selections within the filtered results stay checked. Returning keeps the original filters and page.
- **Undo and redo**  Undo and redo bulk clears one batch at a time, even after returning to the filtered results or changing filters. Expand Bulk clear history to see the number of undo and redo batches and the scope and transaction count of each batch. Both lists show the next batch first. A new bulk clear after an undo discards the previous redo history.
- **Filter a batch**  Select a batch to combine bank, card, transaction date, currency, and amount filters with a merchant or description search. The amount range includes both limits and compares each transaction in its original currency. Date ranges include both endpoints and use the posting date when the transaction date is missing. Each row identifies whether the transaction was added, edited, or deleted. Filter by change type to focus on one group. The count beside each type updates with merchant search and the other filters, so you can see how many results each type has before switching. Clear all filters resets the batch to page 1 and updates the result count immediately.
- **Inspect transactions**  Select a merchant name or description to expand or collapse an individual row. Additions show the draft record and deletions show the saved record. To compare edits side by side, filter by edited transactions and choose **Expand all on this page**. Only changed fields appear. **Collapse all on this page** hides the details again. Both actions affect only the current page and preserve filters, sort order, page, and recovery selections. Expanded transactions stay open when you return to a page, change the page size, change or clear filters, or switch the sort order. Closing the batch resets the expanded rows.
- **Sort and page through results**  Sort by date or signed original-currency amount in either direction. Choose 25, 50, or 100 transactions per page or jump to a specific page. Changing the sort or page size keeps the filters. Changing or clearing filters keeps both preferences. Each change returns to page 1. The app stores both preferences locally and starts on page 1 when you reopen a batch, switch batches, or restart and unlock the app. Returning to the recovery preview preserves its filters, page, and selections.
- **Confirm recovery**  Reset preview filters shows all changes and keeps your selections. Edits show values side by side, and clearing a checkbox updates the recovery count immediately. Unselected transactions keep their saved state, and statement counts follow the retained records. Campaigns, rates, and pending forms also return to the workspace. Use Save to encrypted vault to update the main vault. Unsaved changes in the browser stay in the current session.
- There is no cloud sync, telemetry, or automatic updater. Download a new installer to upgrade.

## Quick start

Install Node.js and npm; **Node.js 22.20 or later** is recommended. Your browser must support Web Crypto, Web Workers, and IndexedDB. Access the app through its local development address or HTTPS.

```bash
git clone https://github.com/leeeway/CardPulse.git
cd CardPulse
npm ci
npm run dev
```

Open the local address printed in your terminal, usually `http://localhost:5173`. To try the app without a real statement, select **“查看示例数据”** (View sample data).

## Using CardPulse

1. **Preview and import statements**. Choose the bank and card, then add PDFs or standard CSVs. The import preview (available on the main branch) shows file sources and transaction counts. In **Transaction details**, filter by statement or search by merchant, amount, last four digits, or notes to review each parsed record. All transactions are kept by default. Unchecking a record in the details or possible duplicates view updates the import counts. Choose **Confirm import** to add the retained transactions or **Cancel** to discard the batch. Encrypted PDFs prompt for the file password first. Canceling that prompt skips that file only.
2. **Check the results**: Review transactions, detected payment channels, warnings, and each statement’s reconciliation status. Compare uncertain records with the original PDF.
3. **Review cashback estimates**: The dashboard summarizes eligible records from the start of the current year through today. HKD rewards are converted using a public reference exchange rate. If the rate is unavailable, affected CNY totals are shown as unknown.
4. **Save your records**: Select **“保存到加密库”** (Save to encrypted vault). Set a master password on the first save, then use the existing password for updates. **Importing does not automatically save your records.**
5. **Restore or export**: Unlock the local vault when you return. CSV exports contain only the currently filtered transactions.

Filter by inclusive **posting-date ranges**, or reset all transaction filters. Date filters affect only the table and CSV export, without changing reward calculations. A reversed range shows an error and disables export. This feature is included starting with `v0.2.0-beta.3`.

Bank views containing HSBC Pulse transactions show 25 rows per page (main branch). Selections carry across pages. CSV exports include every filtered row. Pulse rows show the applicable cashback rate and before-cap estimate in the original currency. Purchases also show the capped estimate, and refunds show the allocated deduction as a negative amount.

CSV exports from these views include the applicable cashback rate, before-cap and after-cap estimates, and the refund deduction. Estimated amounts are numeric and use the currency in each row’s currency column. Non-Pulse rows and inapplicable fields are blank.

**2026 rules** — The annual and each half-year allowance are allocated independently in posting-date order, with workspace order breaking same-day ties. Refunds draw from earned year-to-date rewards in posting-date order, using the combined capped half-year bonus for that component. Spending allowances stay used after refunds. Allocations use all matched year-to-date records across pages and filters. Rounding to cents can cause display differences. Open Pulse calculation details for the summary.

### HSBC Pulse in 2027 (main branch)

Select **2027** in the Pulse panel for a preview. The default follows the Hong Kong date. Enter your Reward+ registration date and the confirmed effective date for the full 5X allocation to overseas spending. Blank dates disable the respective bonuses. Save manually to keep these dates in the encrypted vault.

- **Monthly bonus.** Combine the same holder’s primary and supplementary Pulse cards. Eligible purchases after the monthly threshold earn an extra 2.6%. If eligible purchases of CNY 2,800 and 500 take you past CNY 3,000, the second purchase earns no special bonus. The next eligible CNY 1,000 earns 26 extra RewardCash. The monthly cap is 100 with no carryover. [HSBC special reward terms](https://www.hsbc.com.hk/content/dam/hsbc/hk/docs/credit-cards/diamond/special-reward-terms-and-conditions.pdf)
- **Eligibility.** Eligible mainland China or Macau purchases from registration day must post within 14 days. Use Apple Pay, Google Pay, Samsung Pay or UnionPay QR via Reward+ or the UnionPay app. Alipay and WeChat Pay do not earn this bonus. Verify merchant location and eligibility. Mark qualifying MOP purchases posted in HKD as `macauMop`. They count 1:1 and the CSV shows the CNY special bonus separately.
- **Annual bonus.** The estimate uses a 0.4% base plus an optional 2% for the full 5X allocation on up to HKD 100,000 of eligible spending, capped at 2,000 RewardCash. Annual usage uses the reference FX rate, with a 1:1 assumption if missing. Register by October 31 and enter the confirmed effective date. [HSBC Rewards of Your Choice terms](https://www.hsbc.com.hk/content/dam/hsbc/hk/docs/credit-cards/rewards/2027-red-hot-rewards-of-your-choice-terms-and-conditions.pdf)
- **Review.** Expand Pulse calculation details and choose a month with transactions. Each row shows the original amount, running net spend, threshold status, extra reward and any refund deduction. Running totals carry across pages of 25 records. Transaction date determines the month, with posting date as fallback and workspace order for ties. Refunds reduce qualifying and rewardable spending in their own month before the cap is reapplied. Estimates cannot match refunds to original purchases or include annual usage on other card products. Verify against HSBC records.
- **Check exclusions.** Select the excluded count under a month to see each original amount and why the transaction was left out, such as registration timing, an unconfirmed payment channel or late posting. This view is available even in months with no eligible spending. The purchase that reaches the threshold and qualifying purchases after the cap stay in the eligible list. Each list keeps its own page while the dialog is open. Viewing details leaves the ledger unchanged.
- **Filter exclusions.** Combine transaction dates, merchant or description search and an exclusion reason. Either date can be left blank. Both endpoints are inclusive, and the posting date is used when the transaction date is missing. Reason counts update with the dates and search text. Clear just the dates to keep the keyword and reason, or reset all filters. Each change returns only the excluded list to page one and preserves the qualifying page and reward estimates.
- **Check card numbers.** When monthly exclusions include multiple groups of last four digits, select a group or view records with missing digits separately. Counts for each reason reflect the selected digits, and counts for each group reflect the selected reason. Both respect date and merchant filters. Cards with identical last four digits appear together.
- **Check original amounts.** Choose a currency or leave it open. Either amount limit is optional and both are inclusive. No exchange rate is applied. Refunds and repayments match by absolute value. To find HKD −15.55, select HKD and enter 15.55 for both limits. Clearing currency and amount preserves the dates, card digits, reason and merchant search.
- **Sort excluded transactions.** Sort by transaction date or original amount in either direction. Missing transaction dates use the posting date. Refunds and repayments sort as negative amounts. Sorting keeps your filters and returns to page 1 without changing the eligible page or rewards. Your sort order is stored locally. Reopening details, switching months or restarting and unlocking the app starts on page 1 with that order. Changing or clearing filters keeps that order.
- **Totals by currency.** Monthly exclusions show spending, signed refunds and net amounts for all matching transactions in each original currency. Refunds reduce the net amount, which can be negative. Repayments, fees and interest remain visible but do not contribute to these totals. Filters update the totals immediately. Paging and sorting leave totals and rewards unchanged.
- **Page through exclusions.** Choose 25, 50 or 100 transactions per page. Enter a page number and press Enter or click Jump. Changing the page size returns to page 1, updates the displayed range and keeps your filters and sort order. The page size is saved locally. Reopening details, switching months or restarting and unlocking the app starts on page 1 with your last page size and sort order. Changing or clearing filters keeps the page size and sort order.
- **Export monthly exclusions.** Use the detail CSV button to export every matching transaction across all pages in the current order. The CSV includes the date basis, last four card digits, merchant, payment channel, signed original amount and reason for exclusion. Refunds and repayments are negative. Store this unencrypted file securely.
- **Export a monthly summary.** The summary CSV includes one row per matching currency with spending, signed refunds and net amounts across all pages. Repayments and fees contribute to counts only. The unencrypted summary omits merchants and card numbers.
- **Review totals by exclusion reason.** Expand the breakdown above the excluded transactions to see counts, spending, signed refunds and net amounts for each reason and currency. Export this breakdown as a separate CSV with counts by transaction type. All filtered pages are included regardless of sort order.
- **Inspect a group.** Select a reason and currency within the monthly results. Filter by payment channel, type (purchase, refund, repayment or fee), last four card digits, date, original amount, and merchant or description.
- **Check counts.** Each channel, type and card suffix shows its count under the other filters. For example, choosing Apple Pay updates the purchase and refund counts for that channel. Missing or uncertain channels appear together. Missing card suffixes have a separate option.
- **Review totals by payment channel.** Expand the channel summary above the group transactions to see purchases, refunds and net amounts, plus separate counts for purchases, refunds, repayments and fees. Totals update across all matching pages as you filter. The channel CSV also includes the month, exclusion reason and currency.
- **Check totals and export.** Date and amount bounds are inclusive. Missing transaction dates fall back to posting dates. Refunds match by absolute value and stay negative in totals and exports. Repayments and fees contribute to counts only. All CSV exports include every matching page.
- **Clear filters and return.** Changing filters updates totals and returns to page 1. All channels clears only the channel filter. Clear all filters resets the group filters. Use the back button or Esc to restore the monthly filters, sort order, page and expanded summary.
- **Group display settings.** Groups initially use the monthly sort order and page size. Once you change either setting, the app remembers both on this device, even after you restart and unlock it. Each group opens on page 1 without previous group filters. Changing or clearing filters keeps both settings.

### Transaction review and statement management

**Undo and restore (main branch).** Undo the most recent batch review from the transaction list while the workspace is still open. This restores every affected record to its state before the batch. A later edit or deletion of any affected record stops the entire undo. For one transaction, open its review history and choose Restore imported state to recover the category and channel before the first manual edit, including any unconfirmed channel. This option remains available after reopening a vault with saved history. Both actions recalculate rewards, append a history entry per changed row, and require saving to the encrypted vault.

**Batch review (main branch).** Choose Select transactions and mark up to 100 rows, then open batch review. Change the category, payment channel, or both. A shared category requires transactions of the same direction. Preview shows each source, the before and after classification, and reward changes for Pulse and each affected campaign in the original currency. Apply the preview to record a separate history entry for each changed transaction. Changing banks or filters clears the selection. Save to the encrypted vault to keep the changes.

**View transactions by statement (main branch):** Open a statement from the reconciliation list or a cross-statement overlap warning to show its transactions and clear other filters. The statement source filter can be combined with merchant, date, currency, and other transaction filters. Statement numbers distinguish files with identical names. CSV export follows the filtered list, while rewards use the selected bank scope. Changing banks or deleting the selected statement clears the statement filter.

Transaction corrections and statement deletion are included starting with `v0.2.0-beta.2`.

- Click **Review transaction** (核对交易 / 核對交易) on a transaction row to correct its category or payment channel. Debits can be spending or fees; credits can be refunds or repayments. Rewards recalculate immediately. The review dialog shows change history while retaining the original amount, dates, and source evidence.
- Choose **Exclude from rewards** (不计奖赏 / 不計獎賞) to exclude a transaction from built-in and custom campaign estimates. Selecting a channel does not confirm campaign registration. The reading-oriented CSV export includes the current channel; full change history is retained in the encrypted vault and backups.
- Expand the statement and reconciliation section to delete a selected statement and its linked transactions. Other statements, campaigns, and exchange rates remain. The original file can be imported again after deletion; manual corrections belonging to the deleted transactions are removed too.
- Corrections and deletions persist only after **Save to encrypted vault**. Source files remain untouched. Reconciliation still describes the imported balance check and does not confirm payment channels or campaign eligibility.

Maintenance improvements in `v0.2.0-beta.3`:

- Clearing data or successfully restoring a backup discards unsaved campaign editor drafts; canceled or failed restores keep the current draft. A workspace containing only a manual exchange rate can also be exported as an encrypted backup.

**Pulse explanations** show eligible transactions, exclusions and uncertain channels. Filters and pagination leave the reward calculation unchanged.

Reconciliation statuses:

| Status | Meaning | Suggested action |
| --- | --- | --- |
| Matched / 对账一致 | Extracted opening and closing balances agree with the net transactions | Still spot-check categories and payment channels |
| Mismatch / 对账不符 | The calculated closing balance differs from the statement balance | Check for missing transactions or incorrectly extracted amounts and balances |
| Unverified / 未验证 | An identifiable opening or closing balance is missing | Check against the original PDF manually |

A matched balance confirms arithmetic consistency. It does not confirm transaction categories, payment channels, or bank reward eligibility.

## Supported features and formats

| Item | Current support |
| --- | --- |
| HSBC Pulse | Parses CNY / HKD transactions in supported statement layouts and estimates cashback using the built-in rules |
| HSBC Red | Card and channel detection in supported PDF layouts; custom campaigns can estimate rewards without applying Pulse rates |
| Text PDFs | English `POST DATE` / `TRANS DATE` headers, English month names, and fixed relative column positions; the currency must be unambiguous above the table header |
| Scanned / image PDFs | Not supported yet; OCR is not implemented |
| Encrypted PDFs | Local password entry and retries after an incorrect password |
| Import limits | PDF: up to 25 MB and 200 pages per file; standard CSV: up to 5 MB and 10,000 transactions per file |
| Documentation and interface languages | Documentation is available in Simplified Chinese, Traditional Chinese, and English; the application interface supports instant switching between Simplified and Traditional Chinese |

**Reward rules are an estimation model.** The app does not automatically verify current bank terms, promotion registration, merchant eligibility, or individual account conditions. See the [Pulse configuration](src/core/rules/hsbc_pulse.js) and [calculation engine](src/core/rewards.js) for the implemented rules. Actual rewards are determined by the bank.

Identical files are skipped even if renamed. Standard CSVs are checked separately for each bank and card. The preview flags possible overlaps among pending files and with transactions already imported. Check the original statements to decide which pending entries to skip. Partially imported statements keep their file fingerprint and show the number skipped. Reconciliation still uses all transactions parsed from the original file. You can select a fully skipped file again. Older records without file fingerprints or statement links require manual review.

For a partially imported statement, open the statement and reconciliation list and choose **Import skipped transactions** (available on the main branch). Select the original PDF or standard CSV. A renamed copy works if its contents match. Only missing records appear in the transaction details, and all start unchecked. Review possible overlaps and select the rows to add. Existing transactions and review history are preserved. Save to the encrypted vault to keep the additions. If the new parse cannot be matched to the saved records, the import stops.

Parser compatibility has been checked with synthetic data. More redacted real statement samples are needed to cover layout variations. Review extracted results when using an unsupported format.

## Banks, appearance, and custom campaigns

Use the header to switch between Simplified and Traditional Chinese, and choose Midnight Blue, Light, Ruby, or Jade. Local preferences store language, theme, backup reminder frequency, and the idle-lock timeout. Separate reminder metadata stores a confirmed backup date, password-change/restore reminder state, and a random change marker, without passwords, file paths, transactions, or campaigns. Bank tiles filter the workspace. The import bank is selected separately in the upload section.

### Importing other banks

BOCHK, CNCBI, Hang Seng, Standard Chartered, Citi, DBS, and other banks currently support **standard CSV**, rather than native bank PDFs or bank-specific CSV exports. Select the CSV template download button and normalize your records into this format. CSV imports do not verify opening or closing balances. The viewing/export CSV uses a different format from the import template.

```csv
day,transactionDay,description,amount,currency,direction,category,last4,channel
2026-10-01,2026-10-01,EXAMPLE SHOP,100.00,HKD,debit,spend,1234,online
```

Required columns are `day`, `description`, `amount`, `currency`, and `direction`. Dates use `YYYY-MM-DD`; currencies are `HKD` / `CNY`; amounts are positive, with direction set to `debit` / `credit`. Optional categories are `spend`, `credit`, `repayment`, and `fee`. Channels are `standard`, `applePay`, `googlePay`, `samsungPay`, `macauMop`, `unionpayQr`, `online`, `supermarket`, `other`, `baseOnly`, and `exclude`. Store only the last four card digits. Standard CSV deduplication is scoped to the selected bank and card, so identical records from different banks remain separate. An invalid row rejects the entire file with a row number.

### Configuring reward estimates

Select Add campaign and configure the bank, card or last four digits, currency, dates, cash reward percentage, channel, and merchant keyword. Choose the entire campaign, calendar month, half-year, or calendar year as the period. Optionally set spending caps, reward caps, and minimum net spending per period. Estimates are calculated only after you confirm eligibility and registration requirements. Campaign additions, edits, and deletions require a manual vault save.

- Spending and reward caps apply per period. Blank means unlimited; `0` means zero allowance.
- Thresholds use net spending from matching records in that period. You verify eligibility; the app does not infer MCC, location, or bank registration from merchant names.
- Choose posting or transaction date. Records without a transaction date are excluded when using that date basis.
- Refunds reduce rewards in the period selected by that date basis, without restoring spending allowances. The reward cap is applied before refund clawbacks, so refunds do not refill capped rewards. Cross-period original transaction matching is not implemented.
- Each campaign calculates one currency. Percentage rates accept up to two decimal places. Calculations use fixed-point integers, with displayed rewards rounded to cents.
- Campaign estimates are independent. The app does not add them together or decide whether they stack with other campaigns or Pulse rewards. Search filters only affect the transaction table and CSV export, not campaign matching.

**Custom campaign explanations:** Expand the period estimate to inspect gross spending, refunds, net spending, thresholds, spending caps, remaining allowances, rewards before/after capping, and applied refund clawbacks. Expand transaction explanations to see inclusion or the first exclusion reason, filter included/excluded records, and page through 25 records at a time. Explanations share the calculation's matching logic. Caps remain period aggregates rather than per-transaction rewards. Uncertain channels retain a warning; displayed rounding can cause small component differences. Explanations are derived in memory without changing the encrypted workspace schema. These features are included starting with `v0.2.0-beta.3`.

**Extension assessment:** Flat rates, caps, calendar periods, and thresholds fit a shared configuration model and are implemented. The refreshed installers now support progressive marginal rates and custom cycles with a fixed closing day (see below). Points/miles conversion, whole-spend rate upgrades after reaching a threshold, actual closing-date adjustments, cross-period refund matching, shared principal/supplementary allowances, and stacking need dedicated models. Native bank PDFs also need layout fixtures and reconciliation checks. For example, the [official Standard Chartered Smart page](https://www.sc.com/hk/credit-cards/smart/) describes statement-cycle spending, which cannot be replaced with calendar months. Bank links provide official references for manual checking, not verified reward presets.

## Privacy and data

- **Statements are processed locally**: The application has no business backend that receives statements. PDF parsing and cashback calculation run in your browser.
- **Saved data is encrypted**: Web Crypto derives a key with PBKDF2 (SHA-256, 100,000 iterations), then encrypts the data with AES-256-GCM. The web app stores ciphertext in IndexedDB; desktop builds use a local encrypted file. The master password is neither uploaded nor persisted.
- **Unlocked records are readable in memory**: Transactions remain in application memory while unlocked. Locking clears the current transaction and statement state; the next unlock restores the last saved version.
- **Public exchange rates require a network request**: Only when you explicitly request an online update, the app fetches an HKD/CNY reference rate from [Frankfurter](https://api.frankfurter.dev/v2/rate/HKD/CNY), without sending statement content, using `credentials: 'omit'` and `referrerPolicy: 'no-referrer'`. Local statement processing does not mean the entire app makes no network requests.
- **The web vault belongs to the current browser and site address**: Changing devices, browsers, or site addresses does not sync records automatically. A forgotten master password cannot be recovered, and clearing site data may delete the vault.
- **CSV files are plaintext**: Export escapes cells that could trigger spreadsheet formulas, but transaction details remain directly readable. Store exported files appropriately.

“清空数据” (Clear data) deletes current transactions, campaigns, and the local vault after confirmation. “锁定保险库” (Lock vault) prompts before discarding unsaved changes; saved records remain.

## Development and contributions

The project uses React, Vite, and PDF.js, with no business backend.

```bash
npm test          # Run the native Node.js test suite
npm run build     # Build static assets into dist/
npm run preview   # Preview the production build locally

# Optional: install the browser and run end-to-end regression tests
npx playwright install chromium
npm run test:browser
```

Deploy the static assets to a host that supports HTTPS. For deployment under a subpath, configure Vite’s `base`. For example, a GitHub project site can use `npm run build -- --base=/CardPulse/`.

A [GitHub Actions CI template](docs/ci.yml) covers tests and builds on Node.js 22/24. It is not enabled yet. With the required repository and workflow permissions, place it at `.github/workflows/ci.yml` to enable it.

Main modules:

| Path | Responsibility |
| --- | --- |
| [`src/App.jsx`](src/App.jsx) | Import, filtering, dashboard, and vault interactions |
| [`src/core/pdf.js`](src/core/pdf.js), [`statement.js`](src/core/statement.js) | PDF text extraction, coordinate parsing, and statement summaries |
| [`src/core/reconciliation.js`](src/core/reconciliation.js) | Amount conversion and balance verification |
| [`src/core/rewards.js`](src/core/rewards.js), [`rules/`](src/core/rules/) | Cashback estimation and card rules |
| [`src/core/crypto.js`](src/core/crypto.js), [`storage.js`](src/core/storage.js) | Encryption and IndexedDB persistence |
| [`tests/`](tests/) | Regression tests for parsing, precision, rewards, storage, and export |

Report issues or propose improvements through [Issues](https://github.com/leeeway/CardPulse/issues). For parsing problems, include the bank and card type, expected result, and a redacted layout example. Do not publish real card numbers, names, transaction details, or PDF passwords.

When changing features, support coverage, or usage steps, update all three language editions and keep their section order and feature status aligned. Include redacted or synthetic regression cases when adding a card type or parsing rule.

### Desktop development and packaging

```bash
npm run desktop:dev    # Build and launch Electron
npm run test:desktop   # Test local storage and backups in an isolated profile
npm run desktop:mac    # macOS: Apple silicon + Intel, DMG / ZIP
npm run desktop:win    # Windows x64: NSIS installer
```

Node.js 24.12+ is recommended. Build tools need a network connection to download Electron; installed apps do not depend on those tools. Mac packages must be built on macOS. Output is written to `release/`. An inactive [desktop release workflow template](docs/desktop-release.yml) is included; GitHub `workflow` permission is required to enable native builds and Release publishing.

## Refreshed v0.2.0: progressive rates, statement cycles, and campaign management

### Cross-statement overlap checks

Expand the duplicate transaction check after importing records. It follows the bank workspace, independently of transaction search or date filters. Records are flagged only when bank, card, last four digits, posting date, currency, direction, amount, and merchant description match across known statements. Amounts use integer cents; descriptions normalize only case and whitespace, without fuzzy merchant matching.

- Each record shows its source file, current statement number matching the reconciliation list, and transaction date, with a direct review action. Identical entries within one statement alone do not trigger a cross-statement warning. If another statement overlaps, all matching entries are shown without assuming which are extra. Views paginate at five groups and ten records per group.
- Warnings never automatically delete, merge, or reduce rewards. Matching evidence may describe separate purchases; missing last-four digits cannot prove the same physical card. Unlinked records and insufficient fields are counted as skipped. An empty result does not prove that all duplicates have been ruled out.
- Manually excluding a record from rewards recalculates estimates but leaves the record and overlap warning intact. If an entire statement is confirmed redundant, remove it through statement reconciliation and save manually. Checking alone does not mark unsaved changes or add vault fields; locking clears the plaintext candidates.

### Version and build identity

Expand the build information at the bottom of the page to see the application version, source revision, UTC build time, source modification status at build time, build type, and runtime. These distinguish refreshed installers sharing `v0.2.0`; downloaded files still need the release SHA-256 check. Build identity is a label, not a signature or notarization.

Copying includes only public metadata and browser/desktop platform and architecture, excluding transactions, card numbers, passwords, device names, and local paths. Nothing is sent automatically. If browser clipboard access fails, select the read-only text and copy manually; unlocking the vault is unnecessary. Development and production builds are identified separately. Source archives or machines without Git explicitly report unknown revision/status rather than assuming clean sources.

### Filtering transaction explanations

Pulse and custom campaign explanations combine inclusion status, a specific reason, and merchant-description search. Reason options show total counts; filtered results use 25 rows per page and offer a reset button. Corrections update results immediately. A selected reason remains selected even if its count drops to zero. These filters affect only the explanation table, leaving rewards, the transaction table, and exports unchanged.

### Campaign spending scenarios

Expand a campaign's spending simulator and enter a positive amount and a date within its range. Compare the target period's original reward, simulated reward, change, net-spending threshold gap, and remaining spending allowance. Flat and progressive rates, statement cycles, caps, and refunds use the existing calculation engine. For example, with 900 in spending, a 1,000 minimum, and a 5% rate, adding 100 unlocks the period's reward from zero to 50.

- Confirm eligibility first. The hypothetical debit is assumed to match the configured bank, card, last four digits, channel, and merchant. Actual eligibility is not verified, and other campaigns are not combined.
- The date follows the campaign's posting or transaction basis. Both comparisons use the later of the current Hong Kong date and the scenario date. Future dates therefore include already imported records through that cutoff, which is displayed explicitly; those records are not attributed to the hypothetical purchase. The main campaign card retains today's cutoff.
- Each calculation adds one hypothetical purchase to an in-memory copy of the ledger; repeated runs replace rather than accumulate scenarios. Editing inputs clears the previous result. Submitted results update when transactions, applied rules, or today's date change. Thresholds can unlock an entire period's rewards, while progressive refund clawbacks and reward caps can produce zero or negative changes. Check the period details.
- Scenarios remain in memory, do not mark the workspace as unsaved, and never enter transactions, vaults, rule files, or reports. Locking, reloading, or filtering the campaign out clears them. A scenario alone does not pause idle locking. This is a comparison under current settings, not a bank promise or a multi-card optimization strategy.

### Progressive marginal rates

Choose progressive rates under the reward calculation method and configure 2–8 bands. The first starts at zero, subsequent starting amounts must increase strictly, and the final band is unlimited. Amounts and percentage rates accept two decimal places. Rates may range from 0% to 100%, with at least one positive band. Switching methods clears rate settings and eligibility confirmation for rechecking.

For example, 1% on the first 1,000 and 3% on the remainder produces `1,000 × 1% + 500 × 3% = 25` on spending of 1,500. Bands reset with the chosen calendar or statement cycle. Period details show spending and rewards per band; the CSV report includes the full configuration. Copying, rule sharing, encrypted saving, and restoring preserve bands; copies and imports require fresh eligibility confirmation.

**Caps and refunds:** Apply the spending cap, calculate marginal rewards, then apply the reward cap. Same-period refunds remove the highest occupied bands from capped eligible spending, without tracing original purchases or replenishing allowances. With gross spending of 2,000, a spending cap of 1,500, a reward cap of 20, and refunds of 600, band rewards are 25; the clawback is `25 − 900 × 1% = 16`; the estimate is `20 − 16 = 4`. Minimum net spending still uses uncapped gross spending minus refunds; failure makes the entire period reward zero.

This is a **marginal-band** model. It does not implement whole-spend rate upgrades, per-transaction bands, points, or campaign stacking. Rules are user-configured from applicable terms, not official bank presets. Calculations use fixed-point integers; displayed band rounding can differ slightly from the total.

Workspaces and encrypted backups containing progressive campaigns use internal data version 3, which older apps reject. Flat-rate-only workspaces retain version 2. Encryption, passwords, and file extensions are unchanged. Keep a pre-upgrade backup and open new data with an app supporting this model.

### Reward reconciliation reports

Each campaign card exports a CSV with the estimate cutoff, date basis, eligibility, per-period spending, refunds, thresholds, caps, clawbacks, and a reward total. It uses applied workspace settings, excluding editor drafts. Amounts display to cents; component rounding can produce small differences. Unconfirmed or unmatched campaigns retain their status and a zero total without fabricated periods.

Reports are plaintext and contain campaign names and aggregate amounts, excluding individual transactions, merchant descriptions, card digits, and source files. Store them appropriately. They are neither encrypted backups nor bank postings. Estimates remain independent and do not automatically combine campaigns.

### Campaign management

Search campaign names or merchant keywords and filter active, upcoming, ended, or unconfirmed campaigns. Date status follows the Hong Kong date, includes both boundary dates, and is independent of eligibility. Search combines with status and bank filters; an empty result offers a reset button.

These filters affect campaign cards only. Calculations and rule exports retain their scope: export includes every campaign in the selected bank scope. Filtering neither deletes campaigns nor discards editor drafts. Locking or reloading resets list filters. Transaction searches and theme changes no longer repeatedly trigger campaign aggregate calculations.

### Custom statement cycles

Choose the custom statement cycle period and enter a monthly closing day from 1 to 31. With day 25, January 26 through February 25 is one cycle; the next starts February 26. Spending caps, reward caps, and minimum net spending reset per cycle.

- The closing day belongs to the ending cycle. Short months close on their last day, including leap years. With day 31, a non-leap February closes on February 28 and the next cycle starts March 1.
- Period breakdowns and transaction explanations show full cycle boundaries, but only include transactions within campaign dates and the current estimate cutoff. First and last cycles may be incomplete; thresholds and caps retain their configured amounts without prorating.
- Posting or transaction dates determine the cycle. Refunds reduce rewards in their own cycle, without linking to the original purchase or replenishing capped allowances.
- This is a user-configured fixed-date estimate. It does not extract actual statement periods or adjust for holidays, closing-date changes, or bank-specific arrangements. Check the applicable terms; configure separate campaigns for cards with different closing days.
- The closing day survives copying, rule sharing, encrypted saving, and backups. Vaults or backups containing the new period require an app with this feature; older installers reject them. Keep a pre-upgrade backup.

### Reusable campaign rules

- **Copy campaigns**: Create an independent draft from an existing card. Bank, calculation settings, and last-four filtering are retained, but eligibility confirmation is cleared. Check the name, dates, and terms before saving. Existing drafts require confirmation before another add, edit, or copy replaces them.
- **Export rules**: Export campaigns in the current bank filter, or export one rule from its card. Unapplied editor drafts are excluded.
- **Preview imports**: Select a rules JSON file, inspect its banks, cards, dates, channels, thresholds, and caps, then confirm additions. Same-name campaigns are flagged and retained; imported campaigns always receive new IDs and the view switches to all banks. Save the vault to persist the additions.
- **Check eligibility again**: Rule files omit last-four filters and eligibility confirmation; imports reset both. Removing a last-four filter broadens matching, so edit and verify each imported campaign before confirming eligibility. Local copies retain last-four filters but also require fresh confirmation.
- **Review before sharing**: Files are plaintext and contain names, merchant keywords, and calculation settings. They exclude transactions, source files, passwords, and card numbers. They are not `.cardpulse` encrypted backups; inspect names and keywords before sharing.
- Each batch supports 1–50 campaigns and a maximum of 256 KB, using `CardPulseCampaigns` versions 1–3. Flat-rate calendar rules still use version 1, flat-rate statement cycles use version 2, and batches containing progressive rules use version 3. Older apps reject unsupported versions. Unknown fields, damaged data, or invalid rules reject the entire batch. Reading and previewing pause idle locking; cancelling the preview leaves the workspace unchanged.

These features are included in the refreshed `v0.2.0` installers. Version numbers and download URLs are unchanged. Download again and verify the current `SHA256SUMS.txt`.

## Features in the refreshed v0.2.0 installers

**Vault password changes**: Save and unlock a vault, then use the password change button in Vault security. Enter the current password, a new password, and its confirmation. Only committed data is re-encrypted locally; use the new password for subsequent unlocks and saves.

- Unsaved transactions, campaigns, exchange-rate changes, and campaign editor drafts remain in memory. They are not automatically saved by a password change; save them separately with the new password.
- Wrong passwords, failed writes, and conflicting tabs leave the original vault intact. After a conflict, export the current workspace as an encrypted backup before unlocking the latest data.
- Existing backups keep their original passwords. Restoring an older backup replaces the local vault with that backup’s contents and password.
- Cancelling or closing the dialog clears its password inputs. Passwords are not written to preferences, logs, or plaintext files. Forgotten passwords cannot be recovered.

**Local backup reminders**: Vault security offers reminders every 7, 14, or 30 days, or off. Reminders use Hong Kong calendar dates and appear only while the app is open and the workspace is unlocked. No background tasks or OS notifications are created.

- Desktop exports record a date after the file write succeeds. Cancelled save dialogs and failed exports do not update it.
- Browser downloads are not automatically counted as completed backups. Check that the file was saved, then confirm it in Vault security; dismiss the confirmation if the download was cancelled.
- Password changes and restored backups prompt another export. Reminder changes in another tab dismiss pending confirmations for older downloads. Changes during export or before confirmation also prevent older exports from clearing newer reminders. Clearing the vault resets reminder records.
- A confirmed date records one export, not coverage of current edits. Saving the vault does not update the backup date. Exporting a backup does not save the vault or include unapplied campaign drafts.
- Reminder records belong to the current browser or desktop profile and are not included in `.cardpulse` backups. If local reminder storage is unavailable, exports still work and reminder records last only for the current page.

**Idle locking**: Off by default. Vault security can lock the workspace after 5, 15, or 30 minutes of inactivity in this window. The setting belongs to the current browser or desktop profile and is not included in `.cardpulse` backups. Only a saved, unlocked real vault starts the timer; demo data and workspaces without a vault do not.

- Unsaved edits, campaign drafts, unapplied exchange-rate input, open dialogs, and active import/export or exchange-rate tasks pause locking with a visible explanation. Data remains visible while locking is paused. Saving or cancelling edits, closing dialogs, or finishing tasks starts a new full timeout.
- Automatic locking clears the workspace, input drafts, and search state from the page while keeping the encrypted local vault and exported backups. It does not autosave, discard unsaved content, or cache passwords. Unlocking requires the password again.
- Returning to the window or making the page visible checks whether the timeout has elapsed. Sleep and background throttling can delay timer execution; the app checks again on return. This measures inactivity in the app window, not OS-wide idle time, and does not lock the operating system.

These features are included in the v0.2.0 installers refreshed on 2026-11-13. The version number and download URLs are unchanged; download again and check the updated SHA-256 manifest.

## Planned work

`v0.2.0` refreshes the calculation cutoff while the app stays open: it checks the Hong Kong date every 30 seconds and on window focus or page visibility changes. Pulse, custom campaigns, and transaction explanations share this date. This fix is included in the release installers.

`v0.2.0` also protects against conflicting browser tabs: saving, restoring, and clearing compare the stored ciphertext within the same transaction as the write. Conflicts preserve the current page’s edits so you can export an encrypted backup before reloading or locking and unlocking the latest data. Changes are not merged automatically. Reload all older tabs after upgrading to enable this protection. This fix is included in the release installers.

These features are not implemented and are outside the current support scope. Suggested order:

1. **Desktop release quality**: verify installation, upgrades, and data retention after uninstall on Windows hardware, and add release signing.
2. **Campaign models**: add whole-spend rate upgrades, points, and actual closing-date adjustments; define stacking and exclusions, and link refunds across periods.
3. **More native bank PDFs**: collect redacted fixtures and reconciliation tests before adding each adapter; retain standard CSV as the common import route.
4. **Further extensions**: local OCR, Beancount / Ledger export, and multi-card strategy simulation with stacking.

Local vaults and encrypted backups validate data versions, record IDs, and key nested fields. Unsupported versions and damaged content are rejected before they can cause errors after restoration.

## License and disclaimer

This project is released under the [MIT License](LICENSE). CardPulse is an independent community tool and is not officially affiliated with HSBC or any other card issuer. Parsing and cashback results are provided for checking and reference. The bank’s official statements, promotion terms, and final postings take precedence.
