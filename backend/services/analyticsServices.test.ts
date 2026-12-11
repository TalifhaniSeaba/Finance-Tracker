import assert from 'node:assert';

function createQueryChain(result: { data: unknown; error: null | { message: string } }) {
  const chain: Record<string, unknown> = {
    select: () => chain,
    eq: () => chain,
    gte: () => chain,
    lte: () => chain,
    order: () => chain,
    limit: () => chain,
    maybeSingle: async () => result,
    then: (resolve: (val: unknown) => void) => Promise.resolve(result).then(resolve),
  };
  return chain;
}

async function runTests() {
  process.env.SUPABASE_URL ??= 'http://127.0.0.1:54321';
  process.env.SUPABASE_SECRET_KEY ??= 'analytics-test-service-key';
  const { getAnalyticsPayload, selectGeminiModelCandidates } = await import('./analyticsServices.js');
  const { supabase } = await import('../src/config/supabase.js');

  assert.deepStrictEqual(
    selectGeminiModelCandidates(['models/gemini-2.5-flash', 'models/gemini-3.8-flash']),
    ['gemini-3.8-flash', 'gemini-2.5-flash']
  );
  assert.deepStrictEqual(
    selectGeminiModelCandidates([]),
    ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-2.5-flash', 'gemini-2.0-flash']
  );

  const mockAccounts = [
    {
      id: 'acc-fnb',
      connection_id: null,
      name: 'Cheque',
      account_type: 'bank_account',
      account_last4: '1111',
      currency: 'ZAR',
      balance: 15000,
      status: 'connected',
      last_synced_at: null,
      metadata: { bank: 'FNB', source: 'statement', balance_as_of: '2026-03-27' },
    },
    {
      id: 'acc-cap',
      connection_id: null,
      name: 'Cheque',
      account_type: 'bank_account',
      account_last4: '2222',
      currency: 'ZAR',
      balance: 25000,
      status: 'connected',
      last_synced_at: null,
      metadata: { bank: 'Capitec', source: 'statement', balance_as_of: '2026-03-27' },
    },
  ];

  
  const mockTransactions = [
    {
      id: 'tx-4',
      account_id: 'acc-cap',
      transaction_date: '2024-01-15',
      description: 'Historical balance',
      counterparty: null,
      amount: 100,
      balance_after: 22000,
      transaction_type: 'expense',
      category: 'Other',
      currency: 'ZAR',
    },
    {
      id: 'tx-1',
      account_id: 'acc-fnb',
      transaction_date: '2026-03-10',
      description: 'Checkers',
      counterparty: 'Checkers',
      amount: 1200,
      balance_after: 13800,
      transaction_type: 'expense',
      category: 'Food',
      currency: 'ZAR',
    },
    {
      id: 'tx-2',
      account_id: 'acc-fnb',
      transaction_date: '2026-03-25',
      description: 'Salary',
      counterparty: 'Employer',
      amount: 18000,
      balance_after: 15000,
      transaction_type: 'income',
      category: 'Income',
      currency: 'ZAR',
    },
    {
      id: 'tx-3',
      account_id: 'acc-cap',
      transaction_date: '2026-03-26',
      description: 'Interest',
      counterparty: 'Capitec',
      amount: 500,
      balance_after: 25000,
      transaction_type: 'income',
      category: 'Income',
      currency: 'ZAR',
    },
  ];

  const origFrom = supabase.from.bind(supabase);
  (supabase as unknown as { from: (table: string) => unknown }).from = (table: string) => {
    if (table === 'bank_accounts') return createQueryChain({ data: mockAccounts, error: null });
    if (table === 'bank_connections') return createQueryChain({ data: [], error: null });
    if (table === 'transactions') return createQueryChain({ data: mockTransactions, error: null });
    if (table === 'dismissed_anomalies') return createQueryChain({ data: [], error: null });
    if (table === 'anomalies') return createQueryChain({ data: null, error: { message: 'missing' } });
    return createQueryChain({ data: [], error: null });
  };

  try {
    const payload30d = await getAnalyticsPayload('user-1', { range: '30d', accountId: 'acc-fnb' });
    assert.strictEqual(payload30d.period.anchoredToLatestTx, true);
    assert.strictEqual(payload30d.selectedAccount?.id, 'acc-fnb');
    assert.strictEqual(payload30d.selectedSummary.totalIncome, 18000);
    assert.strictEqual(payload30d.selectedSummary.totalSpending, 1200);
    assert.strictEqual(payload30d.spendingOverview.totalSpend, 1200);
    assert.strictEqual(payload30d.allAccountsSummary.totalBalance, 40000);
    assert.strictEqual(payload30d.allAccountsSummary.totalIncome, 18500);
    assert.strictEqual(payload30d.allAccountsSummary.accounts.length, 2);
    assert.deepStrictEqual(payload30d.allAccountsSummary.accountNames, [
      { id: 'acc-fnb', name: 'FNB · Cheque (•••• 1111)' },
      { id: 'acc-cap', name: 'Capitec · Cheque (•••• 2222)' },
    ]);
    const portfolioTrend =
      payload30d.allAccountsSummary.balanceTrends[
        payload30d.allAccountsSummary.balanceTrends.length - 1
      ];
    assert.strictEqual(portfolioTrend?.['acc-fnb'], 15000);
    assert.strictEqual(portfolioTrend?.['acc-cap'], 25000);
    const historicalPoint = payload30d.allAccountsSummary.balanceTrends.find(
      (point) => point.month === '2024-01'
    );
    assert.strictEqual(historicalPoint?.['acc-cap'], 22000);
    assert.strictEqual('acc-fnb' in (historicalPoint ?? {}), false);
    const emptyMonth = payload30d.allAccountsSummary.balanceTrends.find(
      (point) => point.month === '2024-02'
    );
    assert.strictEqual('acc-cap' in (emptyMonth ?? {}), false);

    const payload7d = await getAnalyticsPayload('user-1', { range: '7d', accountId: 'acc-fnb' });
    assert.strictEqual(payload7d.selectedSummary.totalIncome, 18000);
    assert.strictEqual(payload7d.selectedSummary.totalSpending, 0);
    assert.strictEqual(
      payload7d.allAccountsSummary.balanceTrends.find((point) => point.month === '2024-01')?.['acc-cap'],
      22000,
      'Portfolio balance history should retain statement observations outside the selected period.'
    );

    console.log('All analyticsServices tests passed.');
  } finally {
    (supabase as unknown as { from: typeof origFrom }).from = origFrom;
  }
}

void runTests();
