# FINATS User Manual

**Product:** FINATS / Finance Tracker  
**Manual version:** 1.0  
**Baseline:** 25 December 2026

## 1. What FINATS does

FINATS brings account activity, statement imports, budgets, savings goals, and analytics into one browser application. Account activity is added by importing CSV/PDF statements or connecting a supported bank through Banklink. The application does not make payments or move money between your accounts.

## 2. Create an account and sign in

### Create an account

1. Open the FINATS home page and choose **Get started** or **Sign up**.
2. Enter your first name, last name, email address, password, and password confirmation.
3. Choose **Sign up**. After registration, the app takes you to the login page.

### Sign in

1. Open **Log in** and enter your email and password.
2. Choose **Login**.
3. If you sign in as an administrator, FINATS asks for an authenticator code. On first administrator sign-in, follow the setup prompt, scan the QR code (or enter the setup key) in an authenticator app, then enter the current code.

## 3. Add and manage an account

1. Open **Overview** from the signed-in navigation.
2. Choose **Add account**.
3. Enter an account name, bank, and the last four digits of the account number.
4. Choose a data source:
   - **Statement:** choose a CSV or PDF statement and import it. The current upload limit is 10 MiB. The statement must be readable and match the selected bank format.
   - **Banklink:** choose this option for the supported Banklink bank shown in the form (currently FNB in the interface), then continue to the provider consent page. FINATS waits for the signed provider sync event before showing imported activity.
5. Review the account card and import summary after the operation completes.

To edit an account name, bank, or last four digits, open its account actions and choose edit. For statement-backed accounts, the edit flow can upload a newer statement. Re-imported overlapping transactions are skipped by duplicate handling.

Deleting an account permanently removes its associated imported transactions and related account data. Review the confirmation dialog before proceeding.

## 4. Review the dashboard

The Overview page shows connected/account records, balances and recent activity when data is available. Use the account selector or account cards to switch the account being viewed. Imported transactions appear after a statement has processed or a Banklink sync has arrived.

If no account exists, use **Add account** to import a statement or start a supported Banklink connection.

## 5. View and filter transactions

1. Open **Transactions**.
2. Choose an account if you have more than one.
3. Search by description, merchant, reference, or category.
4. Filter by date range, income/expense type, and category. Choose **Reset filters** to clear the filters.
5. Select a transaction row to open its details; press **Escape** to close the detail view.

Transactions are sourced from account imports and provider sync. The current Transactions page provides search, filtering, and detail viewing; it does not provide manual transaction creation, editing, or deletion.

## 6. Plan a monthly budget

1. Open **Budgets**.
2. Select an account and month.
3. If there is no plan, choose **Build from statements** to create a starting allocation from earlier account history, or choose **Start from scratch**.
4. Choose **Edit plan** to change planned income and category envelopes. Each envelope can be fixed or flexible; add or remove categories and adjust limits.
5. Choose **Save plan**. The allocation cannot be saved when assigned envelope limits exceed planned income.
6. Review the forecast and envelope status. The **Simulator** lets you model changes; **Suggestions** can offer allocation changes to apply.

Budget calculations use the available account transaction history. A notice may appear when the latest statement data is stale or some transactions are not classified.

## 7. Create and track a savings goal

1. Open **Savings goals** and choose **New goal**.
2. Enter a goal name, category, target amount, and optional target date. Set a contribution frequency, optional planned contribution amount, priority, and optional linked account.
3. You can enable a contribution reminder when a contribution plan is set. If an account is linked, you can enable automatic goal allocation from eligible new income; this updates goal records and does not transfer money.
4. Choose **Create goal**.

Open a goal card to review contributions, milestones, and the plan. From the Contributions tab, record money already saved as a deposit, withdrawal, or adjustment. A deposit can be linked to an eligible account transaction for bank verification; unlinked entries are marked manual. You can edit contribution notes, verify eligible manual entries, unlink a bank transaction, or delete an eligible contribution.

Goal actions include pause/resume, mark completed/reopen, archive/restore, edit, and delete. Use the status tabs and sort control to find goals.

## 8. Use analytics and export a report

1. Open **Analytics**.
2. Select an account when account choices are available.
3. Choose a timeframe: 7 days, 30 days, 1 month, or 3 months.
4. Review cash flow, spending categories, summaries, and detected anomalies.
5. Use the AI insight panel to generate or refresh narrative insights when Gemini is configured and available.
6. Choose **Export Report** to download a PDF. The report includes an AI summary when it can be generated; analytics export remains separate from the optional AI panel.
7. Dismiss an anomaly from its action control when you have reviewed it.

AI insights can be unavailable if the provider key, model, quota, or provider service is unavailable.

## 9. Settings and help

### Settings

Open **Settings** to update your first and last name, choose system/light/dark appearance, and set local account-notification, savings-reminder, and balance-hiding preferences. Choose **Save changes** to save profile data and browser preferences. Notification/reminder toggles are preferences; they do not configure an email, SMS, or push delivery channel.

Under **Security**, choose **Send password reset email** to request a reset link, or choose **Log out** to end the session.

### Help

Open **Need a hand?** in the sidebar to see common account, budget, and savings-goal guidance. The Help page includes an email-support link.

## 10. Administrator console

Administrator access requires an administrator role and successful authenticator MFA. From the console, an administrator can search the user directory, view user audit records and support notes, add a support note, suspend or restore access, revoke sessions, initiate a password reset, and view operational status.

These actions affect account access. Review the selected user and confirmation details before applying an administrative change.

## 11. Troubleshooting

- **No transactions appear:** confirm that the selected account has a completed statement import or processed Banklink sync, then check the date/account filters.
- **Statement rejected:** confirm the file is CSV or PDF, readable, no larger than 10 MiB, and matches the selected bank. Password-protected or scanned PDFs may not be readable.
- **Banklink is unavailable:** use statement import if the Banklink option is not available for the selected bank, or retry after checking the provider connection status.
- **Budget has no history:** create an account and import a statement first; use the earliest month with available data or start a plan from scratch.
- **AI insights fail:** review the analytics page error. The optional Gemini provider may be unconfigured, unavailable, or rate-limited.
- **Administrator sign-in is rejected:** check the current authenticator code and the device time, then retry.

## 12. Data and financial information

FINATS displays imported/provider information and user-entered goal contributions. Budget forecasts and AI insights are estimates based on available records. Review source statements and account activity for financial decisions.
