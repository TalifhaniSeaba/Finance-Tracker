import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import AnalyticsPage from './page';

jest.mock('next/navigation', () => ({
  usePathname: () => '/analytics',
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
}));

jest.mock('recharts', () => ({
  ResponsiveContainer: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="recharts-responsive">{children}</div>
  ),
  ComposedChart: ({ children }: { children: React.ReactNode }) => <svg>{children}</svg>,
  PieChart: ({ children }: { children: React.ReactNode }) => <svg>{children}</svg>,
  LineChart: ({ children }: { children: React.ReactNode }) => <svg>{children}</svg>,
  Pie: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Cell: () => null,
  Area: () => null,
  Line: () => null,
  XAxis: () => null,
  YAxis: () => null,
  CartesianGrid: () => null,
  Tooltip: () => null,
}));

const acc1 = {
  id: 'acc-1',
  name: 'Main Cheque',
  bank_name: 'FNB',
  account_type: 'bank_account',
  account_last4: '1234',
  currency: 'ZAR',
  balance: 18500,
  status: 'connected',
  connection_method: 'statement',
  last_synced_at: null,
  balance_as_of: '2026-03-27',
};

const acc2 = {
  id: 'acc-2',
  name: 'Savings Pocket',
  bank_name: 'Capitec',
  account_type: 'bank_account',
  account_last4: '5678',
  currency: 'ZAR',
  balance: 30000,
  status: 'connected',
  connection_method: 'banklink',
  last_synced_at: null,
  balance_as_of: '2026-03-27',
};

const sampleAnalytics = {
  period: { start: '2026-02-26', end: '2026-03-27', range: '30d', months: 1, anchoredToLatestTx: true },
  selectedAccount: acc1,
  selectedSummary: {
    totalIncome: 12500,
    totalSpending: 4200,
    netCashFlow: 8300,
    savingsRatePct: 66.4,
    transactionCount: 12,
  },
  spendingOverview: {
    totalSpend: 4200,
    categoryBreakdown: [
      { category: 'Food', amount: 2500, sharePct: 59.5, momChangePct: 12.5 },
      { category: 'Transport', amount: 1700, sharePct: 40.5, momChangePct: -5.0 },
    ],
    needsWantsSavings: [
      { name: 'Needs', value: 1700, targetPct: 50 },
      { name: 'Wants', value: 2500, targetPct: 30 },
      { name: 'Savings', value: 800, targetPct: 20 },
    ],
  },
  incomeSpendingTrend: [
    { month: '2026-03-15', income: 12000, spending: 3900, netSavings: 8100 },
    { month: '2026-03-27', income: 500, spending: 300, netSavings: 200 },
  ],
  accountInsights: {
    balanceTrends: [{ month: '2026-03-27', 'acc-1': 18500 }],
    accountNames: [{ id: 'acc-1', name: 'Main Cheque' }],
    largestInflows: [
      { id: 'in-1', transaction_date: '2026-03-26', description: 'Salary', counterparty: 'Employer', absAmt: 12500 },
    ],
    largestOutflows: [
      { id: 'out-1', transaction_date: '2026-03-25', description: 'Checkers', counterparty: 'Checkers', absAmt: 2500 },
    ],
    accounts: [acc1, acc2],
  },
  anomalies: [
    {
      id: 'anom-1',
      anomaly_type: 'large_expense',
      severity: 0.85,
      explanation: 'R2500.00 in Food is 4.2x your typical spend.',
      transactions: {
        id: 'tx-99',
        transaction_date: '2026-03-25',
        description: 'Checkers',
        counterparty: 'Checkers',
        amount: 2500,
        category: 'Food',
      },
    },
  ],
  allAccountsSummary: {
    period: { start: '2026-02-26', end: '2026-03-27', range: '30d' },
    totalBalance: 48500,
    totalIncome: 15500,
    totalSpending: 5200,
    netCashFlow: 10300,
    savingsRatePct: 66.5,
    accountCount: 2,
    totalAnomalies: 1,
    balanceTrends: [{ month: '2026-03-27', 'acc-1': 18500, 'acc-2': 30000 }],
    accountNames: [
      { id: 'acc-1', name: 'FNB · Main Cheque' },
      { id: 'acc-2', name: 'Capitec · Savings Pocket' },
    ],
    accounts: [
      {
        ...acc1,
        balanceSharePct: 38.1,
        periodIncome: 12500,
        periodSpending: 4200,
        periodNet: 8300,
        transactionCount: 12,
        topCategory: 'Food',
        latestTransactionDate: '2026-03-27',
      },
      {
        ...acc2,
        balanceSharePct: 61.9,
        periodIncome: 3000,
        periodSpending: 1000,
        periodNet: 2000,
        transactionCount: 4,
        topCategory: 'Transfer',
        latestTransactionDate: '2026-03-27',
      },
    ],
  },
};

const sampleAiReport = {
  healthScore: 84,
  executiveSummary: 'FNB Main Cheque maintains strong liquidity with R18,500 balance.',
  insights: [
    { title: 'Healthy Surplus', detail: 'You saved 66.4% of income on Main Cheque.', sentiment: 'positive' },
  ],
  recommendations: [
    { action: 'Move surplus to Capitec Savings Pocket', estimatedMonthlySavingsZar: 450, priority: 'medium' },
  ],
};

const mockResponse = (body: unknown, status = 200) =>
  ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  }) as Response;

describe('AnalyticsPage', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    window.localStorage.setItem('access_token', 'test-token');
    window.localStorage.setItem('finats:selected-account-id', 'acc-1');
  });

  afterEach(() => {
    global.fetch = originalFetch;
    window.localStorage.clear();
    jest.restoreAllMocks();
  });

  it('loads selected account analytics, filters, AI insights, and all-accounts summary', async () => {
    const fetchMock = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/analytics/ai-insights')) {
        return mockResponse(sampleAiReport, 200);
      }
      if (url.includes('/api/analytics?')) {
        return mockResponse(sampleAnalytics, 200);
      }
      return mockResponse({ error: 'Not found' }, 404);
    });
    global.fetch = fetchMock as typeof fetch;

    render(<AnalyticsPage />);

    expect(await screen.findByText('Income, Spending & Net Savings')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Dashboard navigation' })).toBeInTheDocument();
    expect(screen.getByText('All Bank Accounts Summary')).toBeInTheDocument();
    expect(screen.getByText('Capitec · Savings Pocket')).toBeInTheDocument();
    expect(screen.getByText(/FNB Main Cheque maintains strong liquidity/)).toBeInTheDocument();

    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:5000/api/analytics?range=30d&accountId=acc-1',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer test-token' }),
      })
    );

    // Switch filter to 7 Days and 3 Months
    fireEvent.click(screen.getByRole('button', { name: '7 Days' }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        'http://localhost:5000/api/analytics?range=7d&accountId=acc-1',
        expect.any(Object)
      );
    });

    fireEvent.click(screen.getByRole('button', { name: '3 Months' }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        'http://localhost:5000/api/analytics?range=3m&accountId=acc-1',
        expect.any(Object)
      );
    });

    // Switch account via selector
    fireEvent.change(screen.getByLabelText('Selected bank account'), { target: { value: 'acc-2' } });
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        'http://localhost:5000/api/analytics?range=3m&accountId=acc-2',
        expect.any(Object)
      );
    });
  });

  it('shows sign-in link when API responds with 401', async () => {
    global.fetch = jest.fn(async () =>
      mockResponse({ error: 'Authentication required.' }, 401)
    ) as typeof fetch;

    render(<AnalyticsPage />);

    expect(await screen.findByText('Authentication required.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
  });

  it('shows an actionable message when AI insights are not configured', async () => {
    global.fetch = jest.fn(async (input: RequestInfo | URL) =>
      String(input).includes('/api/analytics/ai-insights')
        ? mockResponse({ error: 'AI insights are unavailable because GEMINI_API_KEY is not configured on the server.' }, 503)
        : mockResponse(sampleAnalytics, 200)
    ) as typeof fetch;

    render(<AnalyticsPage />);

    expect(
      await screen.findByText(/GEMINI_API_KEY is not configured on the server/)
    ).toBeInTheDocument();
    expect(await screen.findByText('Income, Spending & Net Savings')).toBeInTheDocument();
  });

  it('dismisses an anomaly using the /api/analytics endpoint', async () => {
    const fetchMock = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/analytics/anomalies/tx-99/dismiss')) {
        return mockResponse({ success: true }, 200);
      }
      if (url.includes('/api/analytics/ai-insights')) {
        return mockResponse(sampleAiReport, 200);
      }
      return mockResponse(sampleAnalytics, 200);
    });
    global.fetch = fetchMock as typeof fetch;

    render(<AnalyticsPage />);
    const dismissButton = await screen.findByRole('button', { name: 'Dismiss anomaly' });
    fireEvent.click(dismissButton);

    await waitFor(() => {
      expect(screen.getByText('0 Flagged')).toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:5000/api/analytics/anomalies/tx-99/dismiss',
      expect.objectContaining({ method: 'POST' })
    );
  });
});
