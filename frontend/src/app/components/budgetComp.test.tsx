import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AllocationPlanner, ForecastChart, Suggestions } from './budgetComp';
import { budgetApi } from '../services/budgetServices';

jest.mock('../services/budgetServices', () => ({
  budgetApi: {
    autoAllocate: jest.fn(),
    save: jest.fn(),
    simulate: jest.fn(),
    moveFunds: jest.fn(),
  },
}));

const budget = {
  month: '2026-03',
  income: 20000,
  assigned: 15000,
  unassigned: 5000,
  totalSpent: 9000,
  safeToSpendToday: 250,
  day: 20,
  daysInMonth: 31,
  startDay: 1,
  txCount: 10,
  unclassifiedCount: 0,
  dataFrom: '2026-03-01',
  dataAsOf: '2026-03-20',
  isStale: false,
  envelopes: [
    { id: 'rent', category: 'Rent', kind: 'fixed' as const, limit: 8000, spent: 8000, remaining: 0, expectedByNow: 8000, projected: 8000, dailySafe: 0, status: 'on_track' as const },
    { id: 'food', category: 'Groceries', kind: 'flexible' as const, limit: 7000, spent: 3000, remaining: 4000, expectedByNow: 4516, projected: 4650, dailySafe: 364, status: 'on_track' as const },
  ],
};

describe('budget components', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('allows editing envelope kind, removing an envelope, and saving the remaining plan', async () => {
    jest.mocked(budgetApi.save).mockResolvedValue(budget);
    const onSaved = jest.fn();
    render(<AllocationPlanner accountId="acc-1" month="2026-03" budget={budget} onSaved={onSaved} />);

    fireEvent.click(screen.getByRole('button', { name: 'Edit plan' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Rent envelope type' }), { target: { value: 'flexible' } });
    fireEvent.click(screen.getByRole('button', { name: 'Remove Groceries envelope' }));

    await waitFor(() => expect(screen.queryByText('Groceries')).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Save plan' }));

    await waitFor(() => expect(budgetApi.save).toHaveBeenCalledWith(
      'acc-1',
      '2026-03',
      20000,
      [{ category: 'Rent', kind: 'flexible', limit: 8000 }],
    ));
    expect(onSaved).toHaveBeenCalled();
  });

  it('starts a guided setup and supports adding a new envelope', () => {
    const emptyBudget = { ...budget, income: 0, assigned: 0, unassigned: 0, envelopes: [], txCount: 0 };
    render(<AllocationPlanner accountId="acc-1" month="2026-03" budget={emptyBudget} onSaved={jest.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Start from scratch' }));
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Planned income' }), { target: { value: '12000' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'New envelope name' }), { target: { value: 'Food' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add envelope' }));

    expect(screen.getByText('Food')).toBeInTheDocument();
  });

  it('shows forecast calculation details', () => {
    const forecast = {
      series: [{ day: 20, actual: 9000 }, { day: 31, projected: 12000, low: 11000, high: 13000 }],
      projectedTotal: 12000,
      totalLimit: 15000,
      overBy: -3000,
    };
    render(<ForecastChart forecast={forecast} budget={budget} />);
    fireEvent.click(screen.getByText('How this forecast is calculated'));
    expect(screen.getByText(/previous month.s daily average/i)).toBeInTheDocument();
  });

  it('applies move-fund suggestions and shows adjustment errors', async () => {
    jest.mocked(budgetApi.moveFunds).mockRejectedValueOnce(new Error('Insufficient funds'));
    render(<Suggestions accountId="acc-1" month="2026-03" items={[
      { id: 'mv-food-rent', type: 'move_funds', message: 'Move R500', from: 'Groceries', to: 'Rent', amount: 500 },
    ]} onApplied={jest.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Apply this move' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Insufficient funds');
  });

  it('offers the what-if tool for trim suggestions', () => {
    const { container } = render(<Suggestions accountId="acc-1" month="2026-03" items={[
      { id: 'trim-food', type: 'trim', message: 'Trim Groceries', category: 'Groceries', amount: 500 },
    ]} onApplied={jest.fn()} />);
    const button = screen.getByRole('button', { name: 'Review in what-if' });
    fireEvent.click(button);
    expect(container).toBeInTheDocument();
  });
});
