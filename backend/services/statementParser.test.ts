import assert from "node:assert/strict";
import {
  extractCounterparty,
  parseCsvStatement,
  parsePdfStatement,
  parsePdfStatementDetailed,
  parseStatementText,
} from "./statementParser";

function createTestPdf(pages: string[] | string[][]): Buffer {
  const pageLines: string[][] = Array.isArray(pages[0]) ? (pages as string[][]) : [pages as string[]];
  const escape = (text: string) => text.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");

  const objects: string[] = [];
  const pageIds = pageLines.map((_, index) => 4 + index * 2);
  objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageLines.length} >>`;
  objects[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";

  pageLines.forEach((lines, index) => {
    const pageId = pageIds[index];
    const stream = `BT /F1 10 Tf\n${lines.map((line, row) => `1 0 0 1 40 ${760 - row * 14} Tm (${escape(line)}) Tj`).join("\n")}\nET`;
    objects[pageId] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${pageId + 1} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`;
    objects[pageId + 1] = `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`;
  });

  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (let id = 1; id < objects.length; id += 1) {
    offsets[id] = Buffer.byteLength(body);
    body += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xrefStart = Buffer.byteLength(body);
  body += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id += 1) body += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
  body += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;
  return Buffer.from(body);
}

type Expected = { date: string; amount: number; direction: "debit" | "credit"; balance?: number | null };

function assertRows(actual: Array<{ date: string; amount: number; direction: string; balance: number | null }>, expected: Expected[]) {
  assert.deepStrictEqual(
    actual.map((tx) => ({ date: tx.date, amount: tx.amount, direction: tx.direction, ...(expected[0]?.balance !== undefined ? { balance: tx.balance } : {}) })),
    expected,
  );
}

const tests: Array<{ name: string; run: () => Promise<void> | void }> = [];
function test(name: string, run: () => Promise<void> | void) {
  tests.push({ name, run });
}


test("FNB: Cr suffix, debit default, accrued-charge column, counterparty and reference", async () => {
  const pdf = createTestPdf([
    "First National Bank - Cheque Account Statement",
    "Statement Period : 01 March 2026 to 31 March 2026",
    "Account Number : 62812345678",
    "Date Description Amount Balance Accrued Bank Charges",
    "Opening Balance 5,000.00 Cr",
    "25 Mar CHECKERS HYPER 150.00 4,850.00 Cr 0.00",
    "26 Mar SALARY DEPOSIT 25,000.00 Cr 29,850.00 Cr",
    "27 Mar FNB OB PMT John Doe Ref: Rent 8,000.00 21,850.00 Cr 2.50",
    "Closing Balance 21,850.00 Cr",
  ]);
  const result = await parsePdfStatementDetailed(pdf, "FNB");
  assertRows(result.transactions, [
    { date: "2026-03-25", amount: 150, direction: "debit", balance: 4850 },
    { date: "2026-03-26", amount: 25000, direction: "credit", balance: 29850 },
    { date: "2026-03-27", amount: 8000, direction: "debit", balance: 21850 },
  ]);
  assert.equal(result.transactions[0].description, "CHECKERS HYPER");
  assert.equal(result.transactions[0].counterparty, "Checkers");
  assert.equal(result.transactions[2].counterparty, "John Doe");
  assert.equal(result.transactions[2].reference, "Rent");
  assert.deepEqual(result.warnings, []); // opening + movements = closing, every row follows the running balance
});

test("FNB: overdrawn account with Dr balances", () => {
  const result = parseStatementText(
    [
      "Statement Period : 19 May 2025 to 18 June 2025",
      "Date Description Amount Balance Accrued Bank Charges",
      "Opening Balance 349.43 Cr",
      "19 May Airtime Topup Airtime 0608145809 9.00 340.43 Cr",
      "25 May FNB App Payment To Rent 400.00 59.57 Dr",
      "18 Jun #Service Fees 38.00 97.57 Dr",
      "Closing Balance 97.57 Dr",
    ].join("\n"),
    "FNB",
  );
  assertRows(result.transactions, [
    { date: "2025-05-19", amount: 9, direction: "debit", balance: 340.43 },
    { date: "2025-05-25", amount: 400, direction: "debit", balance: -59.57 },
    { date: "2025-06-18", amount: 38, direction: "debit", balance: -97.57 },
  ]);
  assert.deepEqual(result.warnings, []);
});

test("FNB: statement running over New Year dates December in the earlier year", () => {
  const result = parseStatementText(
    [
      "Statement Period : 30 December 2025 to 31 January 2026",
      "Opening Balance 1,000.00 Cr",
      "31 Dec POS Purchase Checkers 100.00 900.00 Cr",
      "02 Jan POS Purchase Checkers 100.00 800.00 Cr",
    ].join("\n"),
    "FNB",
  );
  assert.deepEqual(result.transactions.map((tx) => tx.date), ["2025-12-31", "2026-01-02"]);
});

test("FNB: amounts printed on the line below the description", () => {
  const result = parseStatementText(
    [
      "Statement Period : 01 January 2026 to 31 January 2026",
      "Opening Balance 500.00 Cr",
      "05 Jan POS Purchase Chq Card PnP Cradlestone Mat",
      "131.00 369.00 Cr",
      "06 Jan FNB App Payment From Mama 1,000.00 Cr 1,369.00 Cr",
    ].join("\n"),
    "FNB",
  );
  assertRows(result.transactions, [
    { date: "2026-01-05", amount: 131, direction: "debit", balance: 369 },
    { date: "2026-01-06", amount: 1000, direction: "credit", balance: 1369 },
  ]);
});

test("FNB: rows with no readable description become bank charges", () => {
  const result = parseStatementText(
    [
      "Statement Period : 27 March 2026 to 27 June 2026",
      "Opening Balance 100.00 Cr",
      "31 Mar 8.00 92.00Cr",
      "31 Mar 8.00Cr 100.00Cr",
    ].join("\n"),
    "FNB",
  );
  assert.deepEqual(result.transactions.map((tx) => [tx.description, tx.direction]), [
    ["Bank charge", "debit"],
    ["Bank charge reversal", "credit"],
  ]);
});

test("FNB: card numbers with spaces do not overflow the amount", async () => {
  const pdf = createTestPdf([
    "First National Bank - Cheque Account Statement",
    "Statement Period : 01 March 2026 to 31 March 2026",
    "Date Description Amount Balance Accrued Bank Charges",
    "25 Mar POS PURCHASE 5123 4567 8901 2345 250.00 12,500.00 Cr 0.00",
  ]);
  const txs = await parsePdfStatement(pdf, "FNB");
  assert.equal(txs.length, 1);
  assert.equal(txs[0].amount, 250);
  assert.equal(txs[0].balance, 12500);
});

test("Capitec: signed Money Out, unsigned Money In, zero fee column ignored, embedded date removed", async () => {
  const pdf = createTestPdf([
    "Capitec Bank Limited - Savings Account Statement",
    "Statement Period: From Date: 01/09/2026 To Date: 30/09/2026",
    "Posting Date Transaction Date Description Money In (R) Money Out (R) Fee (R) Balance (R)",
    "04/09/2026 04/09/2026 Card Purchase 04/09 Checkers Sea Point -450.00 0.00 12 350.00",
    "05/09/2026 05/09/2026 Salary from Tech Corp 30 000.00 42 350.00",
    "06/09/2026 06/09/2026 Transfer to Capitec Account Ref: Dinner -200.00 42 150.00",
  ]);
  const txs = await parsePdfStatement(pdf, "Capitec");
  assertRows(txs, [
    { date: "2026-09-04", amount: 450, direction: "debit", balance: 12350 },
    { date: "2026-09-05", amount: 30000, direction: "credit", balance: 42350 },
    { date: "2026-09-06", amount: 200, direction: "debit", balance: 42150 },
  ]);
  assert.equal(txs[0].counterparty, "Checkers Sea Point");
  assert.equal(txs[1].counterparty, "Tech Corp");
  assert.equal(txs[2].reference, "Dinner");
});

test("Capitec: wrapped description with the amount on the following line", () => {
  const result = parseStatementText(
    [
      "Capitec Bank Limited",
      "From Date: 01/09/2023 To Date: 09/10/2023",
      "28/09/2023 28/09/2023 Payment Received: Nrmlsassa Kzn 453037001 Pension",
      "1280055516",
      "350.00 1 028.64",
      "04/10/2023 04/10/2023 Card Purchase Limit Exceeded Fee: Payfast*ea Solutions",
      "Za",
      "-0.40 1 028.24",
      "Available Balance: 1028.24",
    ].join("\n"),
    "Capitec",
  );
  assertRows(result.transactions, [
    { date: "2023-09-28", amount: 350, direction: "credit", balance: 1028.64 },
    { date: "2023-10-04", amount: 0.4, direction: "debit", balance: 1028.24 },
  ]);
});

test("Capitec: a lost minus sign is recovered from the running balance (neutral wording)", () => {
  const result = parseStatementText(
    [
      "Capitec Bank Limited",
      "From Date: 01/09/2023 To Date: 09/10/2023",
      "18/09/2023 17/09/2023 Payment Received P Khumalo 300.00 679.64",
      "21/09/2023 21/09/2023 Merchant Alpha 1.00 678.64",
      "05/10/2023 05/10/2023 Merchant Beta Panorama 190.00 488.64",
    ].join("\n"),
    "Capitec",
  );
  assert.deepEqual(result.transactions.map((tx) => tx.direction), ["credit", "debit", "debit"]);
});

test("Standard Bank: unsigned payments, multi-line description (type on its own line)", async () => {
  const pdf = createTestPdf([
    "The Standard Bank of South Africa Limited",
    "Statement Period: From: 01 Dec 26 To: 31 Dec 26",
    "Date Description Payments Deposits Balance",
    "28 Dec 26 DEBIT CARD PURCHASE 450.00 12,350.00",
    "PICK N PAY STRUBENS VALLEY",
    "29 Dec 26 IB PAYMENT TO JANE SMITH REF: LOAN 1,500.00 10,850.00",
    "30 Dec 26 ELECTRONIC DEPOSIT SALARY 25,000.00 35,850.00",
  ]);
  const txs = await parsePdfStatement(pdf, "Standard Bank");
  assertRows(txs, [
    { date: "2026-12-28", amount: 450, direction: "debit", balance: 12350 },
    { date: "2026-12-29", amount: 1500, direction: "debit", balance: 10850 },
    { date: "2026-12-30", amount: 25000, direction: "credit", balance: 35850 },
  ]);
  assert.ok(txs[0].description.includes("PICK N PAY STRUBENS VALLEY"));
  assert.equal(txs[1].counterparty, "JANE SMITH");
  assert.equal(txs[1].reference, "LOAN");
});

test("Standard Bank: current layout with minus-signed payments and the type line after the date line", () => {
  const result = parseStatementText(
    [
      "The Standard Bank of South Africa Limited",
      "Statement from 03 December 2024 to 03 March 2025",
      "Date Description Payments Deposits Balance",
      "10 Dec 24 VM1133191184302 110.00 162.70",
      "PAYSHAP PAYMENT FROM",
      "10 Dec 24 ETHAN GIOVANNI -11.00 151.70",
      "IB PAYMENT TO",
      "Page 1 of 3",
    ].join("\n"),
    "Standard Bank",
  );
  assertRows(result.transactions, [
    { date: "2024-12-10", amount: 110, direction: "credit", balance: 162.7 },
    { date: "2024-12-10", amount: 11, direction: "debit", balance: 151.7 },
  ]);
  assert.equal(result.transactions[1].description, "IB PAYMENT TO ETHAN GIOVANNI");
  assert.equal(result.transactions[1].counterparty, "ETHAN GIOVANNI");
});

test("Standard Bank: older monthly layout with the date after the amounts (MM DD) and trailing minus", () => {
  const result = parseStatementText(
    [
      "Statement from 06 November 2022 to 06 December 2022",
      "Details Service Date Balance",
      "BALANCE BROUGHT FORWARD 11 06 1,600.00",
      "IMMEDIATE PAYMENT 500.00- 11 28 1,100.00",
      "FEE IMMEDIATE PAYMENT ## 10.00- 11 28 1,090.00",
      "SALARY CREDIT 12,000.00 12 02 13,090.00",
      "Balance at date of statement 13,090.00",
    ].join("\n"),
    "Standard Bank",
  );
  assertRows(result.transactions, [
    { date: "2022-11-28", amount: 500, direction: "debit", balance: 1100 },
    { date: "2022-11-28", amount: 10, direction: "debit", balance: 1090 },
    { date: "2022-12-02", amount: 12000, direction: "credit", balance: 13090 },
  ]);
});

test("Standard Bank: pending card authorisations are ignored", () => {
  const result = parseStatementText(
    [
      "The Standard Bank of South Africa Limited",
      "Statement from 01 December 2024 to 31 December 2024",
      "10 Dec 24 SHELL ULTRA CITY -200.00 800.00",
      "DEBIT CARD PURCHASE",
      "11 Dec 24 OUTSTANDING CARD AUTHORISATION -50.00",
    ].join("\n"),
    "Standard Bank",
  );
  assert.equal(result.transactions.length, 1);
  assert.ok(result.warnings.some((warning) => warning.includes("pending card authorisation")));
});

test("Absa: ISO dates, trailing minus, description continued on the next line", async () => {
  const pdf = createTestPdf([
    "Absa Bank Limited",
    "Statement Date: 2026-03-31",
    "Date Description Amount Balance",
    "2026-03-25 POS PURCHASE - CHECKERS 450.00- 12,350.00",
    "SANDTON CARD NO. 4718",
    "2026-03-26 SALARY DEPOSIT 25,000.00 37,350.00",
    "2026-03-27 DIGITAL PAYMENT TO ALICE REF: RENT 5,000.00- 32,350.00",
  ]);
  const txs = await parsePdfStatement(pdf, "Absa");
  assertRows(txs, [
    { date: "2026-03-25", amount: 450, direction: "debit", balance: 12350 },
    { date: "2026-03-26", amount: 25000, direction: "credit", balance: 37350 },
    { date: "2026-03-27", amount: 5000, direction: "debit", balance: 32350 },
  ]);
  assert.equal(txs[0].reference, "4718");
  assert.equal(txs[2].counterparty, "ALICE");
  assert.equal(txs[2].reference, "RENT");
});

test("Absa: -R701.00 is a debit, space thousands and text after the amounts", () => {
  const result = parseStatementText(
    [
      "Absa Bank Limited",
      "Statement for the Period 2025-03-05 - 2025-06-28",
      "Balance Brought Forward R18 026.23",
      "2025-03-05 POS PURCHASE (EFFEC 05022025) DECATHLON -R701.00 R17 325.23 VOLKSRUST CARD NO. 4440*****1234",
      "2025-03-07 ACB CREDIT CAPITEC M MALOVHA R942.00 R18 267.23",
    ].join("\n"),
    "Absa",
  );
  assertRows(result.transactions, [
    { date: "2025-03-05", amount: 701, direction: "debit", balance: 17325.23 },
    { date: "2025-03-07", amount: 942, direction: "credit", balance: 18267.23 },
  ]);
  assert.equal(result.transactions[0].counterparty, "DECATHLON VOLKSRUST");
});

test("Absa: unsigned debit/credit columns are told apart by the running balance (neutral wording)", () => {
  const result = parseStatementText(
    [
      "Absa Bank Limited",
      "25/02/2023 Bal Brought Forward 374 421.09",
      "25/02/2023 Settlement Alpha 2 000.00 376 421.09",
      "28/02/2023 Settlement Beta 2 386.28 374 034.81",
    ].join("\n"),
    "Absa",
  );
  assert.deepEqual(result.transactions.map((tx) => tx.direction), ["credit", "debit"]);
});

test("Nedbank: unsigned columns, EFT counterparty and reference", async () => {
  const pdf = createTestPdf([
    "Nedbank Limited - Statement of Account",
    "Statement Period : 01/03/2026 to 31/03/2026",
    "Date Description Debit Credit Balance",
    "25/03/2026 CHECKERS SANDTON 450.00 12,350.00",
    "26/03/2026 SALARY ACME CORP 25,000.00 Cr 37,350.00",
    "27/03/2026 EFT TO BOB REF: SUPPLIES 1,200.00 36,150.00",
  ]);
  const txs = await parsePdfStatement(pdf, "Nedbank");
  assertRows(txs, [
    { date: "2026-03-25", amount: 450, direction: "debit", balance: 12350 },
    { date: "2026-03-26", amount: 25000, direction: "credit", balance: 37350 },
    { date: "2026-03-27", amount: 1200, direction: "debit", balance: 36150 },
  ]);
  assert.equal(txs[0].counterparty, "Checkers");
  assert.equal(txs[2].counterparty, "BOB");
  assert.equal(txs[2].reference, "SUPPLIES");
});

test("Nedbank: transaction list number, fee marked with *, negative balance", () => {
  const result = parseStatementText(
    [
      "Nedbank Ltd Reg No 1951/000009/06",
      "Statement period: 27/05/2025 – 26/06/2025",
      "Tran list no Date Description Fees (R) Debits (R) Credits (R) Balance (R)",
      "13/06/2025 Opening balance 694.24",
      "000440 13/06/2025 CAPITEC 0607PosSettle 250704 1,215.00 1,909.24",
      "000441 14/06/2025 Debit transaction PayShap fee 10.00 * 1,899.24",
      "Balance brought forward 1,899.24",
      "16/06/2025 Telkom 150 MB 27814679734 1,920.00 -20.76",
    ].join("\n"),
    "Nedbank",
  );
  assertRows(result.transactions, [
    { date: "2025-06-13", amount: 1215, direction: "credit", balance: 1909.24 },
    { date: "2025-06-14", amount: 10, direction: "debit", balance: 1899.24 },
    { date: "2025-06-16", amount: 1920, direction: "debit", balance: -20.76 },
  ]);
});

test("Discovery: signed amounts and a running balance", async () => {
  const pdf = createTestPdf([
    "Discovery Bank Limited - Transaction Account",
    "Statement Period : 01 March 2026 - 31 March 2026",
    "Date Description Money Out Money In Balance",
    "25/03/2026 Card purchase at Woolworths -350.00 15,200.00",
    "26/03/2026 Salary Deposit Acme Corp 25,000.00 40,200.00",
    "27/03/2026 Transfer to Savings Ref: Goal1 -5,000.00 35,200.00",
  ]);
  const txs = await parsePdfStatement(pdf, "Discovery");
  assertRows(txs, [
    { date: "2026-03-25", amount: 350, direction: "debit", balance: 15200 },
    { date: "2026-03-26", amount: 25000, direction: "credit", balance: 40200 },
    { date: "2026-03-27", amount: 5000, direction: "debit", balance: 35200 },
  ]);
  assert.equal(txs[0].counterparty, "Woolworths");
  assert.equal(txs[2].reference, "Goal1");
});


test("multi-page PDF: headers and footers are not read as transactions", async () => {
  const header = ["First National Bank", "Statement Period : 01 March 2026 to 31 March 2026", "Date Description Amount Balance Accrued Bank Charges"];
  const pdf = createTestPdf([
    [...header, "Opening Balance 1,000.00 Cr", "02 Mar POS Purchase Spar 100.00 900.00 Cr", "Page 1 of 2"],
    [...header, "03 Mar POS Purchase Spar 100.00 800.00 Cr", "Closing Balance 800.00 Cr"],
  ]);
  const result = await parsePdfStatementDetailed(pdf, "FNB");
  assert.equal(result.transactions.length, 2);
  assert.deepEqual(result.warnings, []);
});

test("reconciliation: warns when a row is missing", () => {
  const result = parseStatementText(
    [
      "Statement Period : 01 March 2026 to 31 March 2026",
      "Opening Balance 1,000.00 Cr",
      "02 Mar POS Purchase Spar 100.00 900.00 Cr",
      "04 Mar POS Purchase Spar 100.00 700.00 Cr", // a 100.00 row is missing in between
      "Closing Balance 700.00 Cr",
    ].join("\n"),
    "FNB",
  );
  assert.ok(result.warnings.some((warning) => warning.includes("do not follow the running balance")));
});

test("a statement from another bank is rejected", async () => {
  const pdf = createTestPdf([
    "Capitec Bank Limited - Savings Account Statement",
    "Posting Date Transaction Date Description Money In (R) Money Out (R) Balance (R)",
    "04/09/2026 04/09/2026 Card Purchase Spar -450.00 12 350.00",
  ]);
  await assert.rejects(() => parsePdfStatement(pdf, "FNB"), /could not be verified as FNB/);
});

test("an unreadable layout reports that no rows could be read", async () => {
  const pdf = createTestPdf(["First National Bank", "Statement Period : 01 March 2026 to 31 March 2026", "Nothing that looks like a transaction"]);
  await assert.rejects(() => parsePdfStatement(pdf, "FNB"), /no transaction rows could be read/);
});

test("debug mode explains how each line was read", () => {
  const result = parseStatementText("Statement Period : 01 March 2026 to 31 March 2026\n02 Mar POS Purchase Spar 100.00 900.00 Cr", "FNB", { debug: true });
  assert.ok(result.debug?.some((line) => line.startsWith("row")));
});


test("Capitec CSV: metadata line before the header, BOM, money in/out columns", () => {
  const csv = [
    "\uFEFFAccount Number,1234567890",
    "Posting Date,Transaction Date,Description,Money In (R),Money Out (R),Fee (R),Balance (R)",
    "2026-09-04,2026-09-04,Card Purchase Checkers Sea Point,,450.00,0.00,12350.00",
    "2026-09-05,2026-09-05,Salary from Tech Corp,30000.00,,0.00,42350.00",
  ].join("\n");
  const txs = parseCsvStatement(csv);
  assertRows(txs, [
    { date: "2026-09-04", amount: 450, direction: "debit", balance: 12350 },
    { date: "2026-09-05", amount: 30000, direction: "credit", balance: 42350 },
  ]);
  assert.equal(txs[0].counterparty, "Checkers Sea Point");
  assert.equal(txs[1].counterparty, "Tech Corp");
});

test("CSV: comma decimals, space thousands and a single signed amount column", () => {
  const csv = ["Date;Description;Amount;Balance", "2026-03-01;Woolworths Sandton;-1 234,50;8 765,50", "2026-03-02;Salary Acme;20 000,00;28 765,50"].join("\n");
  assertRows(parseCsvStatement(csv), [
    { date: "2026-03-01", amount: 1234.5, direction: "debit", balance: 8765.5 },
    { date: "2026-03-02", amount: 20000, direction: "credit", balance: 28765.5 },
  ]);
});

test("counterparties from real statement wording", () => {
  const cases: Array<[string, string | null]> = [
    ["POS Purchase Sunbets 400974*7782 31 Aug", "Sunbets"],
    ["POS Purchase Indiana Spur 103 471396*0509 20 May", "Indiana Spur 103"],
    ["FNB App Payment To Ben Inv 3709", "Ben"],
    ["FNB OB Pmt Skybound Capital", "Skybound Capital"],
    ["IB PAYMENT TO TERSIA KING LEARNIN 466181406", "TERSIA KING LEARNIN"],
    ["Online Purchase: Bolt Bryanston (Card 4350)", "Bolt Bryanston"],
    ["Capitec Pay Payment: DSTV (530263950)", "DSTV"],
    ["TRACKED DEBIT ORDER HOLLARD LIFE 5333779", "HOLLARD LIFE"],
    ["EFT TO BOB REF: SUPPLIES", "BOB"],
    ["Telkom 150 MB 27814679734", "Telkom"],
  ];
  for (const [description, expected] of cases) assert.equal(extractCounterparty(description), expected, description);
});


async function runAll() {
  console.log("Running statement parser tests...\n");
  const failures: string[] = [];
  for (const { name, run } of tests) {
    try {
      await run();
      console.log(`  ok    ${name}`);
    } catch (error) {
      failures.push(name);
      console.log(`  FAIL  ${name}\n        ${(error as Error).message.split("\n").slice(0, 6).join("\n        ")}`);
    }
  }
  console.log(`\n${tests.length - failures.length}/${tests.length} passed`);
  if (failures.length > 0) process.exit(1);
}

runAll().catch((error) => {
  console.error("Test runner crashed:", error);
  process.exit(1);
});