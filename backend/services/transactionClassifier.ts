export type ClassificationType = "income" | "expense" | "transfer" | "unknown";
export type ClassificationStatus = "classified" | "needs_review";

export type ClassificationInput = {
  description: string;
  counterparty: string | null;
  transactionType: ClassificationType;
};

export type ClassificationResult = {
  transactionType: ClassificationType;
  category: string;
  confidence: number;
  status: ClassificationStatus;
  rule: string;
};


const REVIEW_THRESHOLD = 0.7;

type Rule = { category: string; rule: string; patterns: string[]; confidence: number };

const expenseRules: Rule[] = [
  
  {
    category: "Fees",
    rule: "bank_fees",
    confidence: 0.96,
    patterns: [
      "fee", "service fees", "bank fees", "monthly account", "account admin", "admin fee", "commission", "bank charge", "service charge",
      "statement costs", "debicheck", "sms notification", "stamp duty", "overdraft interest", "returned item", "unpaid fee", "payshap fee",
    ],
  },
  { category: "Cash", rule: "cash_withdrawal", confidence: 0.93, patterns: ["atm cash", "cash withdrawal", "atm withdrawal", "cash w d", "cash sent"] },
  { category: "Debt Payments", rule: "debt_and_credit", confidence: 0.9, patterns: ["loan", "wesbank", "mfc", "rcs", "credit card", "card acc", "instalment", "installment", "vehicle finance", "student loan", "african bank", "lendcor", "bond payment", "home loan"] },
  { category: "Insurance", rule: "insurance", confidence: 0.92, patterns: ["insurance", "assurance", "insure", "outsurance", "hollard", "old mutual", "sanlam", "santam", "liberty", "momentum", "king price", "dial direct", "1life", "funeral", "life cover"] },
  { category: "Healthcare", rule: "healthcare", confidence: 0.92, patterns: ["dis chem", "dischem", "pharmacy", "doctor", "hospital", "medical", "dentist", "optometrist", "netcare", "mediclinic", "life healthcare", "discovery health", "clinic", "pathology"] },
  { category: "Education", rule: "education", confidence: 0.9, patterns: ["school", "tuition", "university", "unisa", "college", "varsity", "nsfas", "creche", "daycare", "textbook"] },
  { category: "Housing", rule: "housing_and_utilities", confidence: 0.93, patterns: ["rent", "landlord", "levy", "levies", "property", "electricity", "water", "municipal", "municipality", "rates", "eskom", "city of joburg", "city of johannesburg", "city of cape town", "city of tshwane", "ekurhuleni", "prepaid electricity", "body corporate", "bond"] },
  { category: "Airtime & Data", rule: "airtime_and_data", confidence: 0.93, patterns: ["airtime", "data bundle", "prepaid data", "vodacom", "mtn", "telkom", "cell c", "rain", "afrihost", "vumatel", "openserve", "fibre", "top up", "topup", "recharge"] },
  { category: "Subscriptions", rule: "subscriptions", confidence: 0.92, patterns: ["netflix", "spotify", "dstv", "showmax", "youtube", "apple com bill", "itunes", "icloud", "google", "microsoft", "amazon prime", "openai", "chatgpt", "canva", "adobe", "subscription", "monthly plan", "deezer"] },
  { category: "Food", rule: "food_and_groceries", confidence: 0.94, patterns: [
    "checkers", "shoprite", "pick n pay", "pnp", "woolworths", "woolies", "spar", "superspar", "boxer", "food lovers", "ok foods", "cambridge food",
    "kfc", "mcdonalds", "mcd", "nandos", "steers", "debonairs", "wimpy", "spur", "mugg bean", "burger king", "ocean basket", "romans pizza", "fishaways", "starbucks", "vida e caffe",
    "uber eats", "mr d", "ordereats", "food", "restaurant", "takeaway", "cafe", "coffee", "bakery", "butchery",
  ] },
  { category: "Transport", rule: "transport", confidence: 0.92, patterns: ["uber", "bolt", "indrive", "petrol", "fuel", "shell", "engen", "bp", "sasol", "total", "caltex", "astron", "garage", "parking", "taxi", "toll", "e toll", "sanral", "gautrain", "intercape", "greyhound", "flysafair", "kulula", "airlink", "lift", "car wash"] },
  { category: "Entertainment", rule: "entertainment", confidence: 0.85, patterns: ["ster kinekor", "nu metro", "computicket", "webtickets", "steam", "playstation", "xbox", "sun international", "betway", "hollywoodbets", "sportingbet", "supabets", "lotto", "lottery", "cinema"] },
  { category: "Shopping", rule: "shopping", confidence: 0.84, patterns: ["takealot", "amazon", "makro", "clicks", "mr price", "pep", "ackermans", "jet", "edgars", "truworths", "h m", "zara", "cotton on", "game", "builders", "incredible connection", "shein", "temu", "clothing", "mall", "shop", "store"] },
];

const transferRule: Rule = {
  category: "Transfer",
  rule: "transfer",
  confidence: 0.9,
  patterns: ["transfer", "trf", "inter account", "own account", "round up", "send imali", "savings pocket", "vitality savings"],
};

const incomeRules: Rule[] = [
  { category: "Income", rule: "salary", confidence: 0.97, patterns: ["salary", "wages", "payroll", "stipend", "bursary", "allowance", "commission earned"] },
  { category: "Income", rule: "interest_received", confidence: 0.96, patterns: ["interest received", "interest earned", "interest paid", "interest"] },
  { category: "Refund", rule: "refund_or_reversal", confidence: 0.9, patterns: ["refund", "reversal", "reversed", "correction", "chargeback", "cashback reward"] },
  { category: "Transfer", rule: "incoming_transfer", confidence: 0.88, patterns: ["transfer from", "inter account", "own account", "round up", "send imali"] },
];

function normalise(value: string): string {
  return ` ${value
    .toLowerCase()
    .replace(/&/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()} `;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

type CompiledRule = Rule & { regex: RegExp };

function compile(rules: Rule[]): CompiledRule[] {
  return rules.map((rule) => ({
    ...rule,
    
    regex: new RegExp(`\\s(?:${rule.patterns.map((pattern) => escapeRegExp(normalise(pattern).trim())).join("|")})\\s`),
  }));
}

const compiledExpenseRules = compile(expenseRules);
const compiledTransferRule = compile([transferRule])[0];
const compiledIncomeRules = compile(incomeRules);

function finish(transactionType: ClassificationType, rule: Pick<Rule, "category" | "rule">, confidence: number): ClassificationResult {
  return {
    transactionType,
    category: rule.category,
    confidence,
    status: confidence >= REVIEW_THRESHOLD && transactionType !== "unknown" ? "classified" : "needs_review",
    rule: rule.rule,
  };
}

const UNLABELLED_PAYMENT = /\s(?:payment to|pmt to|pymt to|ib payment|app payment|beneficiary|eft|internet pmt|payshap payment)\s/;

export function classifyTransaction(input: ClassificationInput): ClassificationResult {
  const searchText = normalise(`${input.description} ${input.counterparty ?? ""}`);

  if (input.transactionType === "income") {
    const matched = compiledIncomeRules.find((rule) => rule.regex.test(searchText));
    if (matched) return finish(matched.category === "Transfer" ? "transfer" : "income", matched, matched.confidence);
    
    return { transactionType: "income", category: "Income", confidence: 0.75, status: "classified", rule: "credit_transaction" };
  }

  
  const matchedExpense = compiledExpenseRules.find((rule) => rule.regex.test(searchText));
  if (matchedExpense) {
    const transactionType: ClassificationType = input.transactionType === "expense" ? "expense" : "unknown";
    return finish(transactionType, matchedExpense, matchedExpense.confidence);
  }

  if (compiledTransferRule.regex.test(searchText) || input.transactionType === "transfer") {
    return finish("transfer", transferRule, input.transactionType === "transfer" ? 0.8 : transferRule.confidence);
  }


  if (UNLABELLED_PAYMENT.test(searchText)) {
    return { transactionType: input.transactionType, category: "Other", confidence: 0.5, status: "needs_review", rule: "outgoing_payment_unlabelled" };
  }

  return { transactionType: input.transactionType, category: "Other", confidence: 0.25, status: "needs_review", rule: "no_matching_rule" };
}