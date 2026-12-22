import assert from 'node:assert/strict';

async function runTests() {
  process.env.SUPABASE_URL ??= 'http://127.0.0.1:54321';
  process.env.SUPABASE_ANON_KEY ??= 'budget-test-service-key';
  const { autoAllocate, buildForecast, buildSuggestions, computePacing, monthInfo, simulate } =
    await import('./budgetServices.js');

  assert.deepStrictEqual(
    autoAllocate([
      { category: 'Housing', kind: 'fixed', avg: 5000 },
      { category: 'Groceries', kind: 'flexible', avg: 4000 },
    ], 10000),
    [
      { category: 'Housing', kind: 'fixed', limit: 5000 },
      { category: 'Groceries', kind: 'flexible', limit: 4000 },
    ],
  );

  const pacing = computePacing(
    { category: 'Groceries', kind: 'flexible', limit: 3000, spent: 2000 },
    monthInfo('2026-03', new Date('2026-03-20T12:00:00')),
  );
  assert.equal(pacing.status, 'watch');
  assert.equal(pacing.remaining, 1000);

  const forecast = buildForecast({
    dailyActual: Array.from({ length: 20 }, (_, i) => i < 19 ? 100 : 100),
    trailingDailyAvg: 90,
    fixedRemaining: 500,
    totalLimit: 5000,
    info: monthInfo('2026-03', new Date('2026-03-20T12:00:00')),
  });
  assert.ok(forecast.projectedTotal > 0);

  const suggestions = buildSuggestions([
    { category: 'Groceries', kind: 'flexible', limit: 3000, projected: 3500, status: 'at_risk' },
  ]);
  assert.equal(suggestions[0].type, 'trim');
  assert.equal(suggestions[0].category, 'Groceries');
  assert.equal(suggestions[0].amount, 500);

  const result = simulate([
    { category: 'Groceries', kind: 'flexible', limit: 3000, spent: 1500 },
  ], [{ category: 'Groceries', cutPct: 20 }], monthInfo('2026-03', new Date('2026-03-20T12:00:00')));
  assert.equal(result.mode, 'forward');
  assert.ok(result.saved > 0);
}

runTests()
  .then(() => { console.log('Budget services tests passed'); })
  .catch((error) => { console.error(error); process.exit(1); });
