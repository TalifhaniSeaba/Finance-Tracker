import { PDFParse } from "pdf-parse";


export type ParsedStatementTransaction = {
  date: string;
  description: string;
  amount: number;
  direction: "debit" | "credit";
  balance: number | null;
  reference: string | null;
  counterparty: string | null;
  currency: string;
};

export type StatementParseResult = {
  transactions: ParsedStatementTransaction[];
  openingBalance: number | null;
  closingBalance: number | null;
  
  warnings: string[];
  stats: {
    rowsDetected: number;
    rowsSkipped: number;
    continuityChecked: number;
    continuityMatched: number;
  };
    debug?: string[];
};

export type ParseOptions = { debug?: boolean };


export const bankAliases: Record<string, string[]> = {
  FNB: ["fnb", "first national bank", "first national", "firstrand", "first rand", "rmb", "rand merchant bank", "wesbank"],
  Absa: ["absa", "absa bank", "absa bank limited"],
  Capitec: ["capitec", "capitec bank", "capitec bank limited"],
  Nedbank: ["nedbank", "nedbank limited", "nedbank ltd"],
  "Standard Bank": ["standard bank", "the standard bank of south africa", "standard bank south africa", "standardbank", "sbsa"],
  Discovery: ["discovery", "discovery bank", "discovery bank limited"],
};

const bankFingerprints: Record<string, RegExp[]> = {
  FNB: [/accrued\s+bank\s+charges/i, /transactions\s+in\s+rand\s*\(zar\)/i],
  Absa: [/your\s+transactions/i, /transaction\s+description\s+charge\s+debit\s+amount\s+credit\s+amount/i, /balance\s+brought\s+forward.*total\s+credits/i],
  Capitec: [/money\s+in\s*\(r\)/i, /money\s+out\s*\(r\)/i],
  Nedbank: [/tran\s+list\s+no/i, /bank\s+charges\s+summary/i],
  "Standard Bank": [/details\s+service\s+fee\s+debits\s+credits/i, /bank\s+statement\s*\/\s*tax\s+invoice/i, /date\s+description\s+payments\s+deposits\s+balance/i],
  Discovery: [],
};

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function aliasRegex(alias: string): RegExp {
  return new RegExp(`(?<![a-z0-9])${escapeRegExp(alias)}(?![a-z0-9])`, "gi");
}

function resolveBankKey(bank: string): string | null {
  const normalized = bank.toLowerCase().trim();
  const exact = Object.keys(bankAliases).find((key) => key.toLowerCase() === normalized);
  if (exact) return exact;
  return Object.keys(bankAliases).find((key) => bankAliases[key].some((alias) => alias === normalized)) ?? null;
}

export function bankMatches(text: string, bank: string): boolean {
  const key = resolveBankKey(bank) ?? bank;
  const aliases = bankAliases[key] ?? [bank.toLowerCase().trim()];
  const lower = text.toLowerCase();
  const compact = lower.replace(/\s+/g, "");
  return aliases.some((alias) => {
    if (aliasRegex(alias).test(lower)) return true;
    // Some PDFs space out letters or drop spaces: "FirstNationalBank", "F i r s t".
    const compactAlias = alias.replace(/\s+/g, "");
    return compactAlias.length >= 6 && compact.includes(compactAlias);
  });
}

export function detectedBanks(text: string): string[] {
  return Object.keys(bankAliases).filter((bank) => bankMatches(text, bank));
}

function countBankMentions(text: string, bank: string): number {
  const key = resolveBankKey(bank) ?? bank;
  const aliases = bankAliases[key] ?? [bank.toLowerCase().trim()];
  const lower = text.toLowerCase();
  return aliases.reduce((total, alias) => total + (lower.match(aliasRegex(alias))?.length ?? 0), 0);
}

function fingerprintMatches(text: string, bank: string): boolean {
  const key = resolveBankKey(bank) ?? bank;
  return (bankFingerprints[key] ?? []).some((pattern) => pattern.test(text));
}

function verifyBank(text: string, expectedBank: string): void {
  const header = text.slice(0, 3500);
  const key = resolveBankKey(expectedBank) ?? expectedBank;
  if (bankMatches(header, key) || fingerprintMatches(text, key)) return;

  const counts = Object.keys(bankAliases).map((bank) => ({ bank, count: countBankMentions(text, bank) }));
  const expectedCount = counts.find((entry) => entry.bank === key)?.count ?? 0;
  const highestOther = Math.max(0, ...counts.filter((entry) => entry.bank !== key).map((entry) => entry.count));
  if (expectedCount > 0 && expectedCount >= highestOther) return;

  const found = detectedBanks(text);
  throw new Error(
    `The selected bank is ${expectedBank}, but this statement could not be verified as ${expectedBank}. Detected: ${found.join(", ") || "no supported bank"}. Select the matching bank or upload a statement that includes the bank name.`,
  );
}


type Profile = {
  key: string;
  
  spaceThousands: boolean;
  
  twoDigitYear: boolean;
  
  maxTokens: number;
  
  unsignedCredit: "always" | "ifSigned" | "never";
  fnbColumns: boolean;
  standardBank: boolean;
  nedbank: boolean;
};

const baseProfile: Profile = {
  key: "Generic",
  spaceThousands: false,
  twoDigitYear: true,
  maxTokens: 3,
  unsignedCredit: "ifSigned",
  fnbColumns: false,
  standardBank: false,
  nedbank: false,
};

const profiles: Record<string, Profile> = {
  FNB: { ...baseProfile, key: "FNB", twoDigitYear: false, unsignedCredit: "never", fnbColumns: true },
  Absa: { ...baseProfile, key: "Absa", spaceThousands: true, twoDigitYear: false, unsignedCredit: "ifSigned" },
  Capitec: { ...baseProfile, key: "Capitec", spaceThousands: true, twoDigitYear: false, maxTokens: 2, unsignedCredit: "always" },
  Nedbank: { ...baseProfile, key: "Nedbank", twoDigitYear: false, unsignedCredit: "never", nedbank: true },
  "Standard Bank": { ...baseProfile, key: "Standard Bank", maxTokens: 2, unsignedCredit: "always", standardBank: true },
  Discovery: { ...baseProfile, key: "Discovery", spaceThousands: true, twoDigitYear: true, unsignedCredit: "ifSigned" },
};

function profileFor(bank: string): Profile {
  const key = resolveBankKey(bank);
  return (key && profiles[key]) || baseProfile;
}


const MONTH_FULL = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

function monthFromName(token: string): number | null {
  const name = token.toLowerCase().replace(/\.$/, "");
  if (name.length < 3) return null;
  if (name === "sept") return 9;
  const index = MONTH_FULL.findIndex((full) => full.startsWith(name));
  return index >= 0 ? index + 1 : null;
}

type DateParts = { year: number | null; month: number; day: number };
type DateMatch = { parts: DateParts; length: number };

function normaliseYear(year: number): number {
  if (year < 100) return year > 50 ? 1900 + year : 2000 + year;
  return year;
}

function validParts(year: number | null, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const checkYear = year ?? 2024; // leap year so 29 Feb is allowed when the year is unknown
  const date = new Date(Date.UTC(checkYear, month - 1, day));
  return date.getUTCFullYear() === checkYear && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function toIso(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

type DateOptions = { twoDigitYear: boolean; dayMonthOnly?: boolean };

function matchDateAt(input: string, options: DateOptions): DateMatch | null {
  
  let match = input.match(/^(\d{4})([-/.])(\d{1,2})\2(\d{1,2})(?!\d)/);
  if (match) {
    const parts = { year: Number(match[1]), month: Number(match[3]), day: Number(match[4]) };
    if (validParts(parts.year, parts.month, parts.day)) return { parts, length: match[0].length };
  }

  
  const yearPattern = options.twoDigitYear ? "(\\d{4}|\\d{2})" : "(\\d{4})";
  match = input.match(new RegExp(`^(\\d{1,2})([/.-])(\\d{1,2})\\2${yearPattern}(?!\\d)`));
  if (match) {
    const parts = { year: normaliseYear(Number(match[4])), month: Number(match[3]), day: Number(match[1]) };
    if (validParts(parts.year, parts.month, parts.day)) return { parts, length: match[0].length };
  }

  
  const namedYear = options.twoDigitYear ? "(?:[\\s-]+(\\d{4}|\\d{2}))?" : "(?:[\\s-]+(\\d{4}))?";
  match = input.match(new RegExp(`^(\\d{1,2})(?:st|nd|rd|th)?[\\s-]+([A-Za-z]{3,9})\\.?${namedYear}(?![A-Za-z0-9])`));
  if (match) {
    const month = monthFromName(match[2]);
    if (month) {
      const year = match[3] ? normaliseYear(Number(match[3])) : null;
      const parts = { year, month, day: Number(match[1]) };
      if (validParts(parts.year, parts.month, parts.day)) return { parts, length: match[0].length };
    }
  }

  
  if (options.dayMonthOnly) {
    match = input.match(/^(\d{1,2})[/.](\d{1,2})(?![\d/.])/);
    if (match) {
      const parts = { year: null, month: Number(match[2]), day: Number(match[1]) };
      if (validParts(null, parts.month, parts.day)) return { parts, length: match[0].length };
    }
  }

  return null;
}

export function parseDate(value: string | undefined, fallbackYear: number | null = null): string | null {
  if (!value) return null;
  const clean = value.trim();
  const match = matchDateAt(clean, { twoDigitYear: true, dayMonthOnly: true });
  if (!match) return null;
  const year = match.parts.year ?? fallbackYear;
  if (year == null) return null;
  if (!validParts(year, match.parts.month, match.parts.day)) return null;
  return toIso(year, match.parts.month, match.parts.day);
}

type StatementPeriod = { start: DateParts | null; end: DateParts | null };

const DATE_SOURCE =
  "(?:\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[/.-]\\d{1,2}[/.-]\\d{4}|\\d{1,2}\\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?\\s+\\d{4})";

function extractStatementPeriod(text: string): StatementPeriod {
  const header = text.slice(0, 8000);
  const period = new RegExp(
    `(?:statement\\s+period|statement\\s+from|period|from\\s+date|from)\\s*[:\\-]?\\s*(${DATE_SOURCE})\\s*[:\\-–]?\\s*(?:to\\s+date|to|until|and)?\\s*[:\\-–]?\\s*(${DATE_SOURCE})`,
    "i",
  );
  const found = header.match(period);
  if (found) {
    const start = matchDateAt(found[1], { twoDigitYear: false });
    const end = matchDateAt(found[2], { twoDigitYear: false });
    if (start && end) return { start: start.parts, end: end.parts };
  }

  
  const single = header.match(new RegExp(`(?:statement\\s+date|date\\s+printed|print\\s+date|tax\\s+invoice\\s+date)\\s*[:\\-]?\\s*(${DATE_SOURCE})`, "i"));
  if (single) {
    const end = matchDateAt(single[1], { twoDigitYear: false });
    if (end) return { start: null, end: end.parts };
  }

  
  const all = [...header.matchAll(new RegExp(DATE_SOURCE, "gi"))]
    .map((entry) => matchDateAt(entry[0], { twoDigitYear: false }))
    .filter((entry): entry is DateMatch => entry != null && entry.parts.year != null);
  if (all.length > 0) {
    const sorted = all.map((entry) => entry.parts).sort((a, b) => Date.UTC(a.year!, a.month - 1, a.day) - Date.UTC(b.year!, b.month - 1, b.day));
    return { start: sorted.length > 1 ? sorted[0] : null, end: sorted[sorted.length - 1] };
  }

  return { start: null, end: null };
}

export function extractYearContext(text: string): { fallbackYear: number | null; periodStartYear: number | null; periodEndYear: number | null } {
  const period = extractStatementPeriod(text);
  const endYear = period.end?.year ?? null;
  const startYear = period.start?.year ?? endYear;
  if (endYear != null) return { fallbackYear: endYear, periodStartYear: startYear, periodEndYear: endYear };

  const years = [...text.slice(0, 1500).matchAll(/\b(20[2-3]\d)\b/g)].map((entry) => Number(entry[1]));
  const latest = years.length > 0 ? Math.max(...years) : null;
  return { fallbackYear: latest, periodStartYear: latest, periodEndYear: latest };
}

const DAY_MS = 86_400_000;

function resolveYear(period: StatementPeriod, fallbackYear: number | null, month: number, day: number): number | null {
  const end = period.end?.year != null ? period.end : null;
  if (end) {
    const endMs = Date.UTC(end.year!, end.month - 1, end.day);
    const start = period.start?.year != null ? period.start : null;
    const startMs = start ? Date.UTC(start.year!, start.month - 1, start.day) : endMs - 400 * DAY_MS;
    const firstYear = start ? start.year! : end.year! - 1;
    let best: { year: number; distance: number } | null = null;
    for (let year = firstYear; year <= end.year!; year += 1) {
      if (!validParts(year, month, day)) continue;
      const ms = Date.UTC(year, month - 1, day);
      const distance = ms < startMs ? startMs - ms : ms > endMs ? ms - endMs : 0;
      if (!best || distance < best.distance || (distance === best.distance && year > best.year)) best = { year, distance };
    }
    if (best) return best.year;
  }
  return fallbackYear;
}


const MAX_FINANCIAL_AMOUNT = 100_000_000_000; 

type MoneyToken = {
  value: number;
  negative: boolean;
  positiveSign: boolean;
  suffix: "cr" | "dr" | null;
  star: boolean;
  start: number;
  end: number;
};

function buildMoneyRegex(spaceThousands: boolean): RegExp {
  const integer = spaceThousands ? String.raw`\d{1,3}(?:[ ,]\d{3})+|\d+` : String.raw`\d{1,3}(?:,\d{3})+|\d+`;
  return new RegExp(
    String.raw`(?<![\d.,])([-+])?\s?(?:(?<![A-Za-z])(?:ZAR|R)\s?)?([-+])?(${integer})[.,](\d{2})(?!\d)(\s?(?:Cr|Dr)(?![A-Za-z]))?(\s?[-+](?=\s|$|[),;]))?(\s?\*)?`,
    "gi",
  );
}

function findMoney(line: string, spaceThousands: boolean): MoneyToken[] {
  const tokens: MoneyToken[] = [];
  for (const match of line.matchAll(buildMoneyRegex(spaceThousands))) {
    const value = Number(`${match[3].replace(/[ ,]/g, "")}.${match[4]}`);
    if (!Number.isFinite(value) || value >= MAX_FINANCIAL_AMOUNT) continue;
    const trailing = match[6] ?? "";
    tokens.push({
      value,
      negative: match[1] === "-" || match[2] === "-" || trailing.includes("-"),
      positiveSign: match[1] === "+" || match[2] === "+" || trailing.includes("+"),
      suffix: match[5] ? (match[5].trim().toLowerCase() as "cr" | "dr") : null,
      star: Boolean(match[7]),
      start: match.index ?? 0,
      end: (match.index ?? 0) + match[0].length,
    });
  }
  return tokens;
}

function removeTokens(line: string, tokens: MoneyToken[]): string {
  let result = "";
  let cursor = 0;
  for (const token of tokens) {
    result += `${line.slice(cursor, token.start)} `;
    cursor = token.end;
  }
  return result + line.slice(cursor);
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function signedBalance(token: MoneyToken): number {
  return token.negative || token.suffix === "dr" ? -token.value : token.value;
}

const nonTransactionDescriptionPatterns = [
  /^(?:opening|closing|available|current|ledger)\s+balance\b/i,
  /^(?:balance\s+(?:brought|carried)\s+forward)\b/i,
  /^(?:account\s+)?(?:summary|totals?|subtotals?)\b/i,
  /^(?:statement|account)\s+(?:period|details?|information)\b/i,
  /^(?:page|branch|sort\s+code|account\s+(?:number|no\.?))\b/i,
  /^(?:from|to|as\s+of|period)\s*:/i,
  /^(?:tax\s+invoice|vat\s+registration|vat\s+reg)\b/i,
  /^(?:date\s+description\s+amount|posting\s+date\s+transaction\s+date)\b/i,
  /^(?:charges|fees\s+summary|bank\s+charges\s+summary)\b/i,
  /^(?:interest\s+rate|annual\s+turnover|credit\s+limit)\b/i,
];

function isLikelyTransactionDescription(value: string | undefined): boolean {
  const description = value?.replace(/\s+/g, " ").trim() ?? "";
  if (!/[A-Za-z]{2,}/.test(description)) return false;
  return !nonTransactionDescriptionPatterns.some((pattern) => pattern.test(description));
}

const BALANCE_MARKER_RE = /^(?:(opening|closing|start|end)\s+balance|(?:balance|bal)\s+(brought|carried)\s+forward|(?:balance|bal)\s+(b)\/?f\b|brought\s+forward|carried\s+forward)/i;

type BalanceRole = "opening" | "closing" | "carry" | "ignore";

function matchBalanceMarker(text: string): BalanceRole | null {
  const match = text.match(BALANCE_MARKER_RE);
  if (!match) return null;
  const word = (match[1] ?? match[2] ?? "").toLowerCase();
  if (word === "opening" || word === "start" || word === "brought" || word === "b" || /^brought/i.test(match[0])) return "carry";
  if (word === "closing" || word === "end") return "closing";
  return "ignore"; 
}

const BREAK_RE =
  /^(?:total\s+vat|#\s*inclusive\s+of\s+vat|please\s+verify|page\s+\d+\s*(?:of|\/)\s*\d+|turn\s+over|continued|available\s+balance|month-?end\s+balance|balance\s+at\s+date|account\s+summary|bank\s+charges\s+(?:summary|for\s+the)|cashflow|total\s+charges|\*?\s*transactions\s+(?:before|from)\s+1\s+april|cheques\s+not\s+yet|there\s+are\s+no\s+unprocessed|authori[sz]ed\s+financial|vat\s+reg|tax\s+invoice|statement\s+(?:number|no\b|date|period|frequency|from)|customer\s+care|client\s+care|from\s+date|print\s+date|account\s+number|first\s+national\s+bank\s+-\s+a\s+division|the\s+standard\s+bank\s+of\s+south\s+africa\s+limited|capitec\s+bank\s+(?:is|limited)|nedbank\s+ltd|absa\s+bank\s+limited|discovery\s+bank\s+limited|registration\s+number|reg\.?\s*no)/i;

const HEADER_WORDS = /\b(date|description|details|amount|balance|debits?|credits?|payments?|deposits?|fees?|narrative|accrued|charges?|money\s+in|money\s+out|posting|transaction|tran\s+list\s+no|service|reference)\b/gi;

function isHeaderLine(line: string): boolean {
  const hits = new Set((line.match(HEADER_WORDS) ?? []).map((word) => word.toLowerCase().replace(/\s+/g, " ")));
  return hits.size >= 3 && !/\d[.,]\d{2}\b/.test(line);
}


function cleanLine(line: string): string {
  return line
    .replace(/[\u00a0\u2009\u202f\u2007\u200b]/g, " ")
    .replace(/[\u2212\u2013\u2014]/g, "-")
    .replace(/\t+/g, "  ")
    .replace(/ {2,}/g, " ")
    .trim();
}

function cleanDescription(value: string): string {
  return value
    .replace(/#{2,}/g, " ")
    .replace(/(^|\s)#(?=\S)/g, "$1")
    .replace(/\s\*+(?=\s|$)/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[-:,;.\s]+/, "")
    .replace(/[,;:\s]+$/, "")
    .trim();
}


const KNOWN_SOUTH_AFRICAN_BRANDS = [
  "Checkers", "Pick n Pay", "PnP", "Woolworths", "Spar", "Shoprite", "Boxer", "Food Lovers Market", "OK Foods",
  "Takealot", "Amazon", "Clicks", "Dis-Chem", "Makro", "Game", "Mr Price", "Pep", "Ackermans", "Cotton On", "Zara", "H&M", "Shein", "Temu",
  "Uber Eats", "Mr D", "Nando's", "KFC", "McDonalds", "Steers", "Spur", "Debonairs", "Wimpy", "Mugg & Bean", "Burger King", "Ocean Basket",
  "Uber", "Bolt", "Shell", "Engen", "BP", "Total", "Sasol", "Caltex", "Astron",
  "Netflix", "Spotify", "DStv", "Showmax", "YouTube", "Apple", "Google", "Microsoft",
  "Vodacom", "MTN", "Telkom", "Cell C", "Rain", "Afrihost", "City of Joburg", "City of Cape Town", "Eskom",
  "Virgin Active", "Planet Fitness", "Discovery", "Outsurance", "Hollard", "Old Mutual", "Sanlam",
];

const GENERIC_COUNTERPARTY_WORDS = new Set([
  "deposit", "payment", "transfer", "credit", "debit", "withdrawal", "transaction", "purchase", "fee", "order", "card", "cash", "settlement", "received",
]);

function tidyCounterparty(value: string | undefined): string | null {
  if (!value) return null;
  const cleaned = value
    .replace(/\b\d{4,6}\*+\d{3,4}\b/g, " ") // 471396*0509
    .replace(/\b\d{4,6}x{3,}\d{3,4}\b/gi, " ") // 517992XXXXXX1455
    .replace(/\(\s*card\s*\d*\s*\)/gi, " ")
    .replace(/\(\s*effec[^)]*\)/gi, " ") // Absa "(EFFEC 05022025)"
    .replace(/\(\s*\d{5,}\s*\)/g, " ") // Capitec "(530263950)"
    .replace(/\bcard\s+no\.?\s*$/i, " ")
    .replace(/^\s*for\s+/i, "")
    .replace(/\bcard\s+(?:no\.?\s*)?\*?\d{3,}/gi, " ")
    .replace(/\b\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/gi, " ") // embedded purchase date
    .replace(/\b(?:ref|reference|inv|invoice)\b.*$/i, " ")
    .replace(/(?:\s+[A-Za-z]*\d[A-Za-z0-9]{5,})+\s*$/g, " ") // trailing references like VM1133191184302
    .replace(/\s+\d{6,}\s*$/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned.length < 2) return null;
  if (GENERIC_COUNTERPARTY_WORDS.has(cleaned.toLowerCase())) return null;
  return cleaned.slice(0, 80);
}

const counterpartyPatterns: RegExp[] = [
  // Capitec card fees: "Card Purchase Limit Exceeded Fee: Payfast*ea Solutions"
  /\b(?:INSUFFICIENT\s+FUNDS|LIMIT\s+EXCEEDED)\s+FEE\s*:\s*(.+)/i,
  // Card purchases: FNB "POS Purchase Chq Card PnP ..." / Standard Bank "DEBIT CARD PURCHASE FROM ..." / Capitec "Card Purchase: ..."
  /\b(?:POS|CARD|DEBIT\s+CARD|CHEQUE\s+CARD|CHQ\s+CARD|CREDIT\s+CARD|ONLINE|APPLE\s+PAY|GOOGLE\s+PAY)\s+PURCHASE(?:\s+WITH\s+CASHBACK)?(?:\s+(?:CHQ|DEBIT|CREDIT)\s+CARD)?(?:\s*[-:]\s*|\s+FROM\s+|\s+AT\s+|\s+)(.+)/i,
  // ATM withdrawals
  /\bATM\s+(?:CASH\s+)?(?:WITHDRAWAL)?\s*[:\-]?\s*(.+)/i,
  // Payments / transfers with a direction: "FNB App Payment To X", "IB PAYMENT FROM X", "PAYSHAP PAYMENT FROM X", "Banking App Payment Received X"
  /\b(?:PAYMENT|PMT|PYMT|TRANSFER|TRF|TRANSFERS?)\s+(?:RECEIVED\s*[:\-]?\s*|(?:TO|FROM|FOR)\s+)(.+)/i,
  // Capitec: "Banking App Payment Luno", "Capitec Pay Payment: DSTV (530263950)"
  /\b(?:BANKING\s+APP|CAPITEC\s+PAY|EFT)\s+(?:PAYMENT|PREPAID\s+PURCHASE|CASH\s+SENT)\s*[:\-]?\s*(.+)/i,
  // FNB "FNB OB Pmt Skybound Capital", "Magtape Credit X", Absa "ACB CREDIT CAPITEC M MALOVHA", "DIGITAL PAYMENT CR ABSA BANK CJ"
  /\b(?:FNB\s+OB\s+PMT|MAGTAPE\s+CREDIT|ACB\s+CREDIT|DIGITAL\s+PAYMENT\s+(?:CR|DR)|CREDIT\s+TRANSFER|INTERNET\s+PAYMENT\s+(?:DEBIT|CREDIT)|SEND\s+MONEY)\s+(.+)/i,
  // Debit orders
  /\b(?:TRACKED\s+DEBIT\s+ORDER|EFT\s+DEBIT\s+ORDER|DEBIT\s+ORDER|STOP\s+ORDER|MAGTAPE\s+DEBIT|ACB\s+DEBIT)(?:\s*[:\-]?\s*(?:TO|FOR))?\s+(.+)/i,
  // Salary
  /\b(?:SALARY(?:\s*\/\s*WAGES)?|WAGES)\s+(?:DEPOSIT\s+)?(?:FROM\s+|BY\s+)?(.+)/i,
  // Prepaid
  /\b(?:PRE-?PAID\s+(?:PAYMENT\s+TO|AIRTIME|ELECTRICITY|DATA)|AIRTIME\s+TOPUP|MOBILE\s+PURCHASE)\s+(.+)/i,
];

export function extractCounterparty(description: string): string | null {
  const clean = description.replace(/\s+/g, " ").trim();

  for (const pattern of counterpartyPatterns) {
    const match = clean.match(pattern);
    const value = tidyCounterparty(match?.[1]);
    if (value) return value;
  }

  for (const brand of KNOWN_SOUTH_AFRICAN_BRANDS) {
    if (new RegExp(`(?<![A-Za-z0-9])${escapeRegExp(brand)}(?![A-Za-z0-9])`, "i").test(clean)) return brand;
  }
  return null;
}

export function extractReference(description: string): string | null {
  const refMatch = description.match(/\b(?:REF(?:ERENCE)?|INV(?:OICE)?)(?:\s*NO\.?)?[\s:#]+([A-Za-z0-9/_.-]+)/i);
  if (refMatch && refMatch[1].trim()) return refMatch[1].trim();

  const cardMatch = description.match(/\bCARD(?:\s*(?:NO\.?|NUMBER))?[\s:#]+([*0-9Xx]{4,}(?:[-* ]*[0-9Xx]{4})*)\b/i);
  if (cardMatch && cardMatch[1].trim()) return cardMatch[1].trim();

  const benMatch = description.match(/\b(?:BEN|BENE|BENEFICIARY)\s*REF[\s:#]+([A-Za-z0-9/_.-]+)/i);
  if (benMatch && benMatch[1].trim()) return benMatch[1].trim();

  return null;
}


function inferDirectionFromText(description: string): "debit" | "credit" | null {
  const text = description.toLowerCase();
  if (/\b(fee|fees|charge|charges|commission|purchase|withdrawal|payment\s+to|transfer\s+to|debit|pos\b|atm\b|prepaid|airtime|debit\s+order|stop\s+order)\b/.test(text)) return "debit";
  if (/\b(salary|wages|deposit|refund|reversal|received|payment\s+from|transfer\s+from|credit|interest|cashback|money\s+in|funds\s+received|incoming|correction)\b/.test(text)) return "credit";
  return null;
}


type RawRow = {
  kind: "row";
  date: DateParts;
  text: string;
  tokens: MoneyToken[];
  typeLine: string | null;
  lineNo: number;
};
type BalanceItem = { kind: "balance"; role: BalanceRole; value: number };
type SeqItem = RawRow | BalanceItem;

type OpenBlock = {
  date: DateParts;
  textParts: string[];
  tokens: MoneyToken[];
  typeLine: string | null;
  lineNo: number;
};

const STANDARD_TYPE_RE =
  /^(?:IB\s+(?:FUTURE-DATED\s+)?(?:PAYMENT|TRANSFER)\s+(?:TO|FROM)|(?:DEBIT|CHEQUE|CREDIT)\s+CARD\s+PURCHASE(?:\s+(?:FROM|WITH\s+CASHBACK))?|PAYSHAP\s+PAYMENT\s+(?:FROM|TO)|CREDIT\s+TRANSFER|IMMEDIATE\s+PAYMENT|PRE-?PAID\s+PAYMENT\s+TO|ELECTRONIC\s+TRF.*|ACB\s+(?:CREDIT|DEBIT).*|FEE[-\s].*|STATEMENT\s+COSTS|FIXED\s+MONTHLY\s+FEE|MONTHLY\s+MANAGEMENT\s+FEE|CASH\s+WITHDRAWAL.*|ATM\s+.*|OUTSTANDING\s+CARD\s+AUTHORI[SZ]ATION|DEBIT\s+ORDER.*|INTEREST.*|SALARY.*)\s*$/i;

const STANDARD_A_RE = /^(.*?)\s+(\d{2})\s+(\d{2})\s+(-?(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2}-?)\s*$/;

function detectRowStart(line: string, profile: Profile): { parts: DateParts; rest: string } | null {
  let working = line.replace(/^[•*\s]+/, "");
  if (profile.nedbank || profile.key === "Generic") {
    working = working.replace(/^\d{3,6}\s+(?=\d{1,2}[/.-]\d{1,2}[/.-]\d{4}\b)/, "");
  }
  const options: DateOptions = { twoDigitYear: profile.twoDigitYear, dayMonthOnly: profile.key === "Generic" };
  const match = matchDateAt(working, options);
  if (!match) return null;

  let rest = working.slice(match.length);
  if (rest.length > 0 && !/^[\s#*:-]/.test(rest)) return null;
  if (match.parts.year != null && /^\s/.test(rest)) {
    const second = matchDateAt(rest.trimStart(), options);
    if (second && second.parts.year != null) rest = rest.trimStart().slice(second.length);
  }
  return { parts: match.parts, rest: rest.trim() };
}

function stripLeadingDate(line: string, profile: Profile): string {
  const start = detectRowStart(line, profile);
  return start ? start.rest : line;
}

function detectSpaceThousands(text: string, profile: Profile): boolean {
  const spaced = text.match(/(?<![\d.,])\d{1,3} \d{3}[.,]\d{2}(?!\d)/g)?.length ?? 0;
  const commas = text.match(/(?<![\d.,])\d{1,3},\d{3}(?:,\d{3})*\.\d{2}(?!\d)/g)?.length ?? 0;
  if (spaced === commas) return profile.spaceThousands;
  return spaced > commas;
}

export function parseStatementText(text: string, expectedBank: string, options: ParseOptions = {}): StatementParseResult {
  const profile = profileFor(expectedBank);
  const spaceThousands = detectSpaceThousands(text, profile);
  const period = extractStatementPeriod(text);
  const fallbackYear = extractYearContext(text).fallbackYear;
  const debug: string[] = [];
  const log = (tag: string, line: string) => {
    if (options.debug) debug.push(`${tag.padEnd(9)}| ${line}`);
  };

  const lines = text.split(/\r?\n/).map(cleanLine);
  const sequence: SeqItem[] = [];
  let current: OpenBlock | null = null;
  let pendingType: string | null = null;
  let skipped = 0;

  const flush = () => {
    if (!current) return;
    sequence.push({
      kind: "row",
      date: current.date,
      text: current.textParts.join(" "),
      tokens: current.tokens,
      typeLine: current.typeLine,
      lineNo: current.lineNo,
    });
    current = null;
  };

  const addToBlock = (block: OpenBlock, text: string, first: boolean) => {
    const tokens = findMoney(text, spaceThousands);
    const room = first ? profile.maxTokens + 2 : Math.max(0, profile.maxTokens - block.tokens.length);
    block.tokens.push(...tokens.slice(0, room));
    const remaining = removeTokens(text, tokens).trim();
    if (remaining) block.textParts.push(remaining);
  };

  const startBlock = (parts: DateParts, lineNo: number): OpenBlock => {
    const block: OpenBlock = { date: parts, textParts: [], tokens: [], typeLine: pendingType, lineNo };
    pendingType = null;
    return block;
  };

  lines.forEach((line, index) => {
    if (!line) return;
    const lineNo = index + 1;

    const stripped = stripLeadingDate(line, profile);
    const role = matchBalanceMarker(stripped);
    if (role) {
      flush();
      const first = findMoney(stripped, spaceThousands)[0];
      if (first && role !== "ignore") sequence.push({ kind: "balance", role, value: signedBalance(first) });
      log("balance", line);
      return;
    }

    const rowStart = detectRowStart(line, profile);
    if (rowStart) {
      flush();
      current = startBlock(rowStart.parts, lineNo);
      addToBlock(current, rowStart.rest, true);
      log("row", line);
      return;
    }

    if (profile.standardBank || profile.key === "Generic") {
      const legacy = line.match(STANDARD_A_RE);
      if (legacy) {
        const month = Number(legacy[2]);
        const day = Number(legacy[3]);
        const year = resolveYear(period, fallbackYear, month, day);
        if (month >= 1 && month <= 12 && day >= 1 && day <= 31 && year != null && validParts(year, month, day)) {
          flush();
          const block = startBlock({ year, month, day }, lineNo);
          addToBlock(block, `${legacy[1]} ${legacy[4]}`, true);
          current = block;
          log("row(A)", line);
          return;
        }
      }
    }

    if (BREAK_RE.test(line) || isHeaderLine(line)) {
      flush();
      log("skip", line);
      return;
    }

    
    if (profile.standardBank && STANDARD_TYPE_RE.test(line) && findMoney(line, spaceThousands).length === 0) {
      if (current && !(current as OpenBlock).typeLine) (current as OpenBlock).typeLine = line;
      else pendingType = line;
      log("type", line);
      return;
    }

    if (current) {
      addToBlock(current, line, false);
      log("continue", line);
      return;
    }
    log("ignore", line);
  });
  flush();

  
  let openingBalance: number | null = null;
  let closingBalance: number | null = null;
  for (const item of sequence) {
    if (item.kind !== "balance") continue;
    if (item.role === "carry" && openingBalance === null) openingBalance = item.value;
    if (item.role === "closing") closingBalance = item.value;
  }

  const rows = sequence.filter((item): item is RawRow => item.kind === "row");
  const statementUsesSigns = rows.some((row) => row.tokens[0]?.negative);

  const transactions: ParsedStatementTransaction[] = [];
  const warnings: string[] = [];
  let continuityChecked = 0;
  let continuityMatched = 0;
  let contradictions = 0;
  let previousBalance: number | null = null;
  let missingYear = 0;
  let pendingRows = 0;

  for (const item of sequence) {
    if (item.kind === "balance") {
      if (item.role === "carry") previousBalance = item.value;
      continue;
    }

    const tokens = item.tokens;
    const description = cleanDescription(profile.standardBank && item.typeLine ? `${item.typeLine} ${item.text}` : item.text);
    if (tokens.length === 0) {
      skipped += 1;
      continue;
    }
    if (/outstanding\s+card\s+authori[sz]ation/i.test(description)) {
      pendingRows += 1;
      skipped += 1;
      continue;
    }

    
    let amountToken: MoneyToken | null = null;
    let balanceToken: MoneyToken | null = null;
    let balanceValue: number | null = null;

    if (profile.fnbColumns) {
      
      amountToken = tokens[0];
      const rest = tokens.slice(1);
      balanceToken = rest.find((token) => token.suffix) ?? null;
      if (!balanceToken && rest.length > 0) {
        const candidate = rest[0];
        const plausible = (value: number) => previousBalance != null && Math.abs(Math.abs(round2(value - previousBalance)) - amountToken!.value) <= 0.02;
        if (previousBalance == null || plausible(candidate.value) || plausible(-candidate.value)) {
          balanceToken = candidate;
          balanceValue = previousBalance != null && !plausible(candidate.value) && plausible(-candidate.value) ? -candidate.value : candidate.value;
        }
      }
    } else if (tokens.length === 1) {
      amountToken = tokens[0];
    } else {
      balanceToken = tokens[tokens.length - 1];
      const candidates = tokens.slice(0, -1);
      amountToken = candidates[candidates.length - 1];
      if (candidates.length > 1) {
        const balance = signedBalance(balanceToken);
        const fit = candidates.find((token) => previousBalance != null && Math.abs(Math.abs(round2(balance - previousBalance)) - token.value) <= 0.02);
        amountToken = fit ?? candidates.find((token) => !token.star) ?? candidates[candidates.length - 1];
      }
    }

    if (!amountToken || amountToken.value === 0) {
      skipped += 1;
      continue;
    }
    if (balanceValue === null && balanceToken) balanceValue = signedBalance(balanceToken);

    if (!description && tokens.length < 2) {
      skipped += 1;
      continue;
    }
    let finalDescription = description || "Bank statement entry";

    let direction: "debit" | "credit" | null = null;
    let marked = false;
    if (amountToken.negative || amountToken.suffix === "dr") {
      direction = "debit";
      marked = true;
    } else if (amountToken.positiveSign || amountToken.suffix === "cr") {
      direction = "credit";
      marked = true;
    }
    let defaultDirection: "debit" | "credit" | null = null;
    if (profile.fnbColumns) defaultDirection = "debit";
    else if (profile.unsignedCredit === "always" || (profile.unsignedCredit === "ifSigned" && statementUsesSigns)) defaultDirection = "credit";

    let continuityDirection: "debit" | "credit" | null = null;
    if (previousBalance != null && balanceValue != null) {
      const delta = round2(balanceValue - previousBalance);
      continuityChecked += 1;
      if (Math.abs(Math.abs(delta) - amountToken.value) <= 0.02) {
        continuityDirection = delta > 0 ? "credit" : "debit";
        continuityMatched += 1;
      }
    }

    if (marked) {
      if (continuityDirection && direction !== continuityDirection) contradictions += 1;
    } else {
      direction = continuityDirection ?? defaultDirection ?? inferDirectionFromText(finalDescription) ?? "debit";
    }
    if (!direction) direction = "debit";
    if (!description && profile.fnbColumns) finalDescription = direction === "credit" ? "Bank charge reversal" : "Bank charge";

    
    const year = item.date.year ?? resolveYear(period, fallbackYear, item.date.month, item.date.day);
    if (year == null || !validParts(year, item.date.month, item.date.day)) {
      missingYear += 1;
      skipped += 1;
      continue;
    }

    transactions.push({
      date: toIso(year, item.date.month, item.date.day),
      description: finalDescription,
      amount: amountToken.value,
      direction,
      balance: balanceValue,
      reference: extractReference(finalDescription),
      counterparty: extractCounterparty(finalDescription),
      currency: "ZAR",
    });

    if (balanceValue != null) previousBalance = balanceValue;
    else if (previousBalance != null) previousBalance = round2(previousBalance + (direction === "credit" ? amountToken.value : -amountToken.value));
  }

  if (missingYear > 0) warnings.push(`${missingYear} row(s) were skipped because the statement year could not be determined.`);
  if (pendingRows > 0) warnings.push(`${pendingRows} pending card authorisation(s) were ignored; they have not posted yet.`);
  if (contradictions > 0) warnings.push(`${contradictions} row(s) have a debit/credit marker that disagrees with the running balance. Please review them.`);
  if (continuityChecked > 0 && continuityMatched < continuityChecked) {
    warnings.push(`${continuityChecked - continuityMatched} of ${continuityChecked} rows do not follow the running balance. Some rows may be missing or misread.`);
  }
  if (openingBalance !== null && closingBalance !== null && transactions.length > 0) {
    const net = transactions.reduce((sum, tx) => sum + (tx.direction === "credit" ? tx.amount : -tx.amount), 0);
    const expected = round2(openingBalance + net);
    if (Math.abs(expected - closingBalance) > 0.05) {
      warnings.push(`The parsed rows give a closing balance of ${expected.toFixed(2)} but the statement shows ${closingBalance.toFixed(2)}.`);
    }
  }

  return {
    transactions,
    openingBalance,
    closingBalance,
    warnings,
    stats: { rowsDetected: rows.length, rowsSkipped: skipped, continuityChecked, continuityMatched },
    ...(options.debug ? { debug } : {}),
  };
}


function scoreResult(result: StatementParseResult): number {
  const { continuityChecked, continuityMatched } = result.stats;
  const ratio = continuityChecked > 0 ? continuityMatched / continuityChecked : 0.5;
  const reconciles = !result.warnings.some((warning) => warning.startsWith("The parsed rows give"));
  return result.transactions.length * (0.5 + ratio) + (reconciles && result.transactions.length > 0 ? 1000 : 0);
}

export async function parsePdfStatementDetailed(content: Buffer, expectedBank: string, options: ParseOptions = {}): Promise<StatementParseResult> {
  const parser = new PDFParse({ data: content });
  try {
  
    const texts: string[] = [];
    const attempts: Array<() => Promise<string>> = [
      async () => (await parser.getText({ lineEnforce: true, cellSeparator: "\t", cellThreshold: 7, pageJoiner: "\n" })).text,
      async () => (await parser.getText()).text,
      async () => {
        const table = await parser.getTable();
        return table.mergedTables.flat().map((row) => row.map((cell) => cell.replace(/\s+/g, " ").trim()).filter(Boolean).join("  ")).join("\n");
      },
    ];

    let firstText: string | null = null;
    let best: StatementParseResult | null = null;
    let bestScore = -1;

    for (const attempt of attempts) {
      let text: string;
      try {
        text = (await attempt()).replace(/\u00a0/g, " ");
      } catch {
        continue;
      }
      if (!text.trim()) continue;
      texts.push(text);
      if (firstText === null) {
        firstText = text;
        verifyBank(text, expectedBank);
      }
      const result = parseStatementText(text, expectedBank, options);
      const score = scoreResult(result);
      if (score > bestScore) {
        best = result;
        bestScore = score;
      }
      if (score >= 1000) break; 
     }

    if (firstText === null) throw new Error("This PDF contains no selectable text. It may be scanned and require OCR.");
    if (!best || best.transactions.length === 0) {
      throw new Error(`The ${expectedBank} statement identity was detected, but no transaction rows could be read. This bank layout may be unsupported or the PDF may be scanned.`);
    }
    return best;
  } finally {
    await parser.destroy();
  }
}

export async function parsePdfStatement(content: Buffer, expectedBank: string): Promise<ParsedStatementTransaction[]> {
  const result = await parsePdfStatementDetailed(content, expectedBank);
  for (const warning of result.warnings) console.warn(`[statement-parser] ${expectedBank}: ${warning}`);
  return result.transactions;
}


function parseAmount(value: string | undefined): number | null {
  if (!value) return null;
  let text = value.replace(/[\u2212\u2013\u2014]/g, "-").trim();
  if (!text) return null;
  const negative = /^\(.*\)$/.test(text) || text.includes("-") || /dr\s*$/i.test(text);
  text = text.replace(/(?:cr|dr)\s*$/i, "").replace(/[A-Za-z$\u20ac\u00a3\s()+-]/g, "");
  if (!text) return null;

  const lastComma = text.lastIndexOf(",");
  const lastDot = text.lastIndexOf(".");
  if (lastComma >= 0 && lastDot >= 0) {
    const decimal = lastComma > lastDot ? "," : ".";
    const thousands = decimal === "," ? /\./g : /,/g;
    text = text.replace(thousands, "").replace(decimal, ".");
  } else if (lastComma >= 0) {
    text = /,\d{1,2}$/.test(text) ? text.replace(/,(?=\d{1,2}$)/, ".").replace(/,/g, "") : text.replace(/,/g, "");
  } else if (lastDot >= 0 && /^\d{1,3}(\.\d{3})+$/.test(text)) {
    text = text.replace(/\./g, "");
  }

  const amount = Number(text);
  if (!Number.isFinite(amount) || Math.abs(amount) >= MAX_FINANCIAL_AMOUNT) return null;
  return negative ? -Math.abs(amount) : Math.abs(amount);
}

function parseCsvRows(content: string, delimiter: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let value = "";
  let quoted = false;

  for (let index = 0; index < content.length; index += 1) {
    const character = content[index];
    const next = content[index + 1];
    if (character === '"' && quoted && next === '"') {
      value += '"';
      index += 1;
      continue;
    }
    if (character === '"') {
      quoted = !quoted;
      continue;
    }
    if (character === delimiter && !quoted) {
      row.push(value.trim());
      value = "";
      continue;
    }
    if ((character === "\n" || character === "\r") && !quoted) {
      if (character === "\r" && next === "\n") index += 1;
      row.push(value.trim());
      value = "";
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      continue;
    }
    value += character;
  }
  if (value.length > 0 || row.length > 0) {
    row.push(value.trim());
    if (row.some((cell) => cell.length > 0)) rows.push(row);
  }
  return rows;
}

function headerKey(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

const DATE_HEADERS = ["date", "transactiondate", "valuedate", "postingdate", "trandate", "processingdate"];
const DESCRIPTION_HEADERS = ["description", "details", "narration", "transactiondescription", "narrative", "transactiondetails", "payee"];
const AMOUNT_HEADERS = ["amount", "transactionamount", "amountr", "amountzar", "value"];
const DEBIT_HEADERS = ["debit", "debits", "debitr", "withdrawal", "withdrawals", "moneyout", "moneyoutr", "paymentsout", "payments"];
const CREDIT_HEADERS = ["credit", "credits", "creditr", "deposit", "deposits", "moneyin", "moneyinr", "paymentsin"];
const BALANCE_HEADERS = ["balance", "runningbalance", "balanceafter", "balancer", "balancezar"];

export function parseCsvStatement(content: string): ParsedStatementTransaction[] {
  const cleaned = content.replace(/^\uFEFF/, "");
  const firstLine = cleaned.split(/\r?\n/, 1)[0] ?? "";
  const delimiter = firstLine.includes(";") ? ";" : firstLine.includes("\t") ? "\t" : ",";
  const rows = parseCsvRows(cleaned, delimiter);
  if (rows.length < 2) throw new Error("The CSV statement must contain a header and at least one transaction.");
 let headerRowIndex = 0;
  for (let i = 0; i < Math.min(15, rows.length); i += 1) {
    const candidate = rows[i].map(headerKey);
    const hasDate = candidate.some((header) => DATE_HEADERS.includes(header));
    const hasDescription = candidate.some((header) => DESCRIPTION_HEADERS.includes(header));
    const hasMoney = candidate.some((header) => [...AMOUNT_HEADERS, ...DEBIT_HEADERS, ...CREDIT_HEADERS].includes(header));
    if (hasDate && (hasDescription || hasMoney)) {
      headerRowIndex = i;
      break;
    }
  }

  const headers = rows[headerRowIndex].map(headerKey);
  const find = (...names: string[]) => names.map((name) => headers.indexOf(name)).find((index) => index >= 0);
  const dateIndex = find(...DATE_HEADERS);
  const descriptionIndex = find(...DESCRIPTION_HEADERS);
  const amountIndex = find(...AMOUNT_HEADERS);
  const debitIndex = find(...DEBIT_HEADERS);
  const creditIndex = find(...CREDIT_HEADERS);
  const balanceIndex = find(...BALANCE_HEADERS);
  const referenceIndex = find("reference", "referencenumber", "ref");
  const counterpartyIndex = find("counterparty", "merchant");
  const currencyIndex = find("currency");

  if (dateIndex === undefined || descriptionIndex === undefined || (amountIndex === undefined && debitIndex === undefined && creditIndex === undefined)) {
    throw new Error("CSV must include date, description, and amount or debit/credit columns.");
  }

  return rows.slice(headerRowIndex + 1).flatMap((row) => {
    const date = parseDate(row[dateIndex]);
    const rawDescription = row[descriptionIndex]?.trim();
    const debit = debitIndex === undefined ? null : parseAmount(row[debitIndex]);
    const credit = creditIndex === undefined ? null : parseAmount(row[creditIndex]);
    const rawAmount = amountIndex === undefined ? null : parseAmount(row[amountIndex]);
    const amount =
      debit != null && debit !== 0 ? Math.abs(debit) : credit != null && credit !== 0 ? Math.abs(credit) : rawAmount == null ? null : Math.abs(rawAmount);
    if (!date || !isLikelyTransactionDescription(rawDescription) || amount == null || amount === 0) return [];

    const direction: "debit" | "credit" =
      debit != null && debit !== 0 ? "debit" : credit != null && credit !== 0 ? "credit" : rawAmount != null && rawAmount < 0 ? "debit" : "credit";
    const description = rawDescription!;
    const reference = referenceIndex !== undefined && row[referenceIndex] ? row[referenceIndex].trim() : extractReference(description);
    const counterparty = counterpartyIndex !== undefined && row[counterpartyIndex] ? row[counterpartyIndex].trim() : extractCounterparty(description);
    const rawBalance = balanceIndex === undefined ? null : parseAmount(row[balanceIndex]);

    return [
      {
        date,
        description,
        amount,
        direction,
        balance: rawBalance,
        reference: reference || null,
        counterparty: counterparty || null,
        currency: (currencyIndex === undefined ? "ZAR" : row[currencyIndex] || "ZAR").trim().toUpperCase(),
      },
    ];
  });
}