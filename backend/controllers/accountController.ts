import { Response } from "express";
import { supabase } from "../src/config/supabase";
import { AuthRequest } from "../middleware/authenticate";
import { banklinkBankId, banklinkConfig, banklinkRequest } from "../src/config/banklink";
import { classifyTransaction } from "../services/transactionClassifier";
import { parseCsvStatement, parsePdfStatement } from "../services/statementParser";
import crypto from "node:crypto";
import { writeAuditLog } from "../services/auditLog";

type AccountSource = "banklink" | "statement";


function chunk<T>(items: T[], size = 100): T[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));
}

function toAccount(row: Record<string, unknown>) {
  const metadata = (row.metadata ?? {}) as Record<string, unknown>;
  const source = metadata.source === "statement" ? "statement" : "banklink";

  return {
    id: row.id,
    name: row.name,
    bank: metadata.bank ?? "Unknown bank",
    number: row.account_last4 ?? "0000",
    source,
    status: row.status === "connected" ? "connected" : source === "statement" ? "statement_ready" : "awaiting_banklink",
    color: metadata.color ?? "green",
    balance: row.balance ?? 0,
    currency: row.currency ?? "ZAR",
    lastSyncedAt: row.last_synced_at ?? null,
    balanceAsOf: metadata.balance_as_of ?? null,
    balanceSource: metadata.balance_source ?? null,
    statementName: metadata.statement_name ?? undefined,
    lastStatementUploadAt: metadata.last_statement_upload_at ?? null,
    statementPeriodStart: metadata.statement_period_start ?? null,
    statementPeriodEnd: metadata.statement_period_end ?? null,
  };
}

function transactionFingerprint(transaction: { date: string; amount: number; description: string; reference: string | null; direction?: string; balance?: number | null }) {
  return crypto.createHash("sha256")
    .update([
      transaction.date,
      Number(transaction.amount).toFixed(2),
      transaction.description.trim().replace(/\s+/g, " ").toLowerCase(),
      (transaction.reference ?? "").trim().replace(/\s+/g, " ").toLowerCase(),
      transaction.direction ?? "",
      transaction.balance != null ? Number(transaction.balance).toFixed(2) : "",
    ].join("|"))
    .digest("hex");
}

export async function listAccounts(req: AuthRequest, res: Response) {
  const { data, error } = await supabase
    .from("bank_accounts")
    .select("id, name, account_last4, balance, currency, status, last_synced_at, metadata, created_at")
    .eq("user_id", req.user!.id)
    .order("created_at", { ascending: true });

  if (error) {
    console.error("Failed to list accounts:", error.message);
    return res.status(500).json({ error: "Unable to load accounts right now." });
  }

  return res.status(200).json({ accounts: (data ?? []).map(toAccount) });
}

export async function createAccount(req: AuthRequest, res: Response) {
  const { name, bank, last4, source, statementName } = req.body as {
    name?: string;
    bank?: string;
    last4?: string;
    source?: AccountSource;
    statementName?: string;
  };

  const trimmedName = name?.trim();
  const trimmedBank = bank?.trim();
  const rawLast4 = last4?.trim() ?? "";

  if (!trimmedName || !trimmedBank || !source || !["banklink", "statement"].includes(source)) {
    return res.status(400).json({ error: "Account name, bank, and a valid connection method are required." });
  }

  if (!/^\d{4}$/.test(rawLast4)) {
    return res.status(400).json({ error: "The last 4 digits must contain 4 numbers only." });
  }

  const { data, error } = await supabase
    .from("bank_accounts")
    .insert({
      user_id: req.user!.id,
      name: trimmedName,
      account_last4: rawLast4,
      status: "pending",
      metadata: {
        bank: trimmedBank,
        source,
        ...(statementName ? { statement_name: statementName } : {}),
      },
    })
    .select("id, name, account_last4, balance, currency, status, last_synced_at, metadata, created_at")
    .single();

  if (error || !data) {
    console.error("Failed to create account:", error?.message);
    return res.status(500).json({ error: "Unable to create account right now." });
  }

  await writeAuditLog({ actorId: req.user!.id, targetUserId: req.user!.id, action: "account_created", result: "success", request: req, metadata: { source } });

  return res.status(201).json({ account: toAccount(data) });
}

export async function startBanklinkConnection(req: AuthRequest, res: Response) {
  const accountId = req.params.accountId;
  const { data: account, error: accountError } = await supabase
    .from("bank_accounts")
    .select("id, name, account_last4, balance, status, metadata, connection_id")
    .eq("id", accountId)
    .eq("user_id", req.user!.id)
    .single();

  if (accountError || !account) {
    return res.status(404).json({ error: "Account not found." });
  }

  const metadata = (account.metadata ?? {}) as Record<string, unknown>;
  if (metadata.source !== "banklink") {
    return res.status(400).json({ error: "Only Banklink accounts can start a Banklink connection." });
  }

  if (account.connection_id && account.status === "connected") {
    return res.status(200).json({ account: toAccount(account), alreadyConnected: true });
  }

  const bankId = banklinkBankId(String(metadata.bank ?? ""));
  if (!bankId) {
    return res.status(400).json({ error: "This bank is not supported by Banklink." });
  }

  const reference = `finats:${req.user!.id}:${account.id}`;
  let requestData: { id: string; reference: string; url: string; status: string };
  try {
    requestData = await banklinkRequest<{ id: string; reference: string; url: string; status: string }>("/link-requests", {
      method: "POST",
      body: JSON.stringify({
        reference,
        name: `${account.name} connection`,
        bank_id: bankId,
        destinations: banklinkConfig.webhookUrl ? [{ type: "webhook", url: banklinkConfig.webhookUrl }] : [],
        save_data: true,
        redirect_url: banklinkConfig.redirectUrl,
      }),
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Unable to create the Banklink link request.";
    return res.status(502).json({ error: message });
  }

  const connectionMetadata = { reference, link_request_id: requestData.id, link_request_url: requestData.url, link_request_status: requestData.status };
  const { data: connection, error: connectionError } = await supabase
    .from("bank_connections")
    .insert({
      user_id: req.user!.id,
      provider: "banklink",
      connection_method: "banklink",
      bank_name: String(metadata.bank),
      status: "processing",
      metadata: connectionMetadata,
    })
    .select("id, provider, status, external_profile_id")
    .single();

  if (connectionError || !connection) {
    console.error("Failed to save connection:", connectionError?.message);
    return res.status(500).json({ error: "Unable to save the bank connection." });
  }

  const updatedMetadata = { ...metadata, banklink_reference: reference, link_request_id: requestData.id, link_request_url: requestData.url };
  const { data: updatedAccount, error: updateError } = await supabase
    .from("bank_accounts")
    .update({ connection_id: connection.id, status: "processing", metadata: updatedMetadata })
    .eq("id", account.id)
    .eq("user_id", req.user!.id)
    .select("id, name, account_last4, balance, status, metadata, connection_id")
    .single();

  if (updateError || !updatedAccount) {
    console.error("Failed to update account connection:", updateError?.message);
    await supabase.from("bank_connections").delete().eq("id", connection.id).eq("user_id", req.user!.id);
    return res.status(500).json({ error: "Unable to connect the account." });
  }

  await writeAuditLog({ actorId: req.user!.id, targetUserId: req.user!.id, action: "banklink_connected", result: "success", request: req });

  return res.status(200).json({ account: toAccount(updatedAccount), authorizationUrl: requestData.url });
}

export async function listAccountTransactions(req: AuthRequest, res: Response) {
  const { data, error } = await supabase
    .from("transactions")
    .select("id, account_id, description, counterparty, reference, category, amount, balance_after, currency, transaction_type, transaction_date")
    .eq("account_id", req.params.accountId)
    .eq("user_id", req.user!.id)
    .order("transaction_date", { ascending: false });

  if (error) {
    console.error("Failed to list transactions:", error.message);
    return res.status(500).json({ error: "Unable to load transactions right now." });
  }

  return res.status(200).json({ transactions: (data ?? []).map((transaction) => ({
    id: transaction.id,
    accountId: transaction.account_id,
    name: transaction.description,
    counterparty: transaction.counterparty ?? undefined,
    reference: transaction.reference ?? undefined,
    balanceAfter: transaction.balance_after == null ? null : Number(transaction.balance_after),
    currency: transaction.currency,
    category: transaction.category ?? "Uncategorised",
    amount: Number(transaction.amount),
    type: transaction.transaction_type === "income" ? "income" : "expense",
    date: transaction.transaction_date,
  })) });
}

export async function uploadStatement(req: AuthRequest, res: Response) {
  const maxFileBytes = 10 * 1024 * 1024;
  const accountId = req.params.accountId;
  const { fileName, mimeType, contentBase64 } = req.body as { fileName?: string; mimeType?: string; contentBase64?: string };
  if (typeof fileName !== "string" || typeof contentBase64 !== "string" || !fileName || !contentBase64) return res.status(400).json({ error: "A statement file is required." });
  if (fileName.length > 255) return res.status(400).json({ error: "The statement file name is invalid." });
  if (contentBase64.length > Math.ceil(maxFileBytes / 3) * 4 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(contentBase64)) {
    return res.status(contentBase64.length > Math.ceil(maxFileBytes / 3) * 4 ? 413 : 400).json({ error: "The statement file is invalid or too large." });
  }
  const buffer = Buffer.from(contentBase64, "base64");
  if (buffer.byteLength === 0) return res.status(400).json({ error: "The statement file is empty." });
  if (buffer.byteLength > maxFileBytes) return res.status(413).json({ error: "The statement file is too large." });

  const { data: account, error: accountError } = await supabase
    .from("bank_accounts")
    .select("id, name, account_last4, balance, currency, status, last_synced_at, metadata")
    .eq("id", accountId)
    .eq("user_id", req.user!.id)
    .single();
  if (accountError || !account) return res.status(404).json({ error: "Account not found." });

  // The extension selects the parser; the browser supplied MIME type is not trusted.
  const isCsv = fileName.toLowerCase().endsWith(".csv");
  const isPdf = fileName.toLowerCase().endsWith(".pdf");
  if (!isCsv && !isPdf) return res.status(415).json({ error: "Only CSV and PDF statements are supported." });
  const verifiedMimeType = isPdf ? "application/pdf" : "text/csv";
  if (isPdf && !buffer.subarray(0, 5).equals(Buffer.from("%PDF-"))) return res.status(415).json({ error: "The uploaded file does not match its file type." });
  if (isCsv && buffer.includes(0)) return res.status(415).json({ error: "The uploaded file does not match its file type." });
  const importId = crypto.randomUUID();
  const safeFileName = fileName.replace(/[^a-zA-Z0-9._-]/g, "_");
  const storagePath = `${req.user!.id}/${accountId}/${importId}-${safeFileName}`;
  const { error: uploadError } = await supabase.storage.from("statements").upload(storagePath, buffer, { contentType: verifiedMimeType, upsert: false });
  if (uploadError) {
    console.error("Failed to store statement file:", uploadError.message);
    return res.status(500).json({ error: "Unable to store the uploaded statement. Please try again." });
  }

  const { data: statementImport, error: importError } = await supabase.from("statement_imports").insert({ id: importId, user_id: req.user!.id, account_id: accountId, file_name: safeFileName, storage_path: storagePath, mime_type: verifiedMimeType, file_size_bytes: buffer.byteLength, status: "processing" }).select("id").single();
  if (importError || !statementImport) {
    console.error("Failed to initialize statement import:", importError?.message);
    return res.status(500).json({ error: "Unable to start statement processing. Please try again." });
  }

  try {
    const expectedBank = String(((account.metadata ?? {}) as Record<string, unknown>).bank ?? "");
    const parsed = isCsv ? parseCsvStatement(buffer.toString("utf8")) : await parsePdfStatement(buffer, expectedBank);
    const periodStart = parsed.reduce((earliest, transaction) => transaction.date < earliest ? transaction.date : earliest, parsed[0]?.date ?? null);
    const periodEnd = parsed.reduce((latest, transaction) => transaction.date > latest ? transaction.date : latest, parsed[0]?.date ?? null);
    const fingerprints = parsed.map(transactionFingerprint);
    const existingTransactions = [];
for (const batch of chunk(fingerprints)) {
  const { data, error } = await supabase.from("transactions").select("transaction_fingerprint").eq("account_id", accountId).in("transaction_fingerprint", batch);
  if (error) throw new Error(error.message);
  existingTransactions.push(...(data ?? []));
}
      const existingFingerprints = new Set((existingTransactions ?? []).map((transaction) => transaction.transaction_fingerprint).filter((fingerprint): fingerprint is string => Boolean(fingerprint)));
    const newTransactions = parsed.filter((_, index) => fingerprints.indexOf(fingerprints[index]) === index && !existingFingerprints.has(fingerprints[index]));
    const overlapCount = parsed.length - newTransactions.length;
    const rows = newTransactions
      .filter((transaction) => {
        const amountValid = Number.isFinite(transaction.amount) && transaction.amount > 0 && transaction.amount < 100_000_000_000;
        const balanceValid = transaction.balance == null || (Number.isFinite(transaction.balance) && Math.abs(transaction.balance) < 100_000_000_000);
        return amountValid && balanceValid;
      })
      .map((transaction, index) => {
        const classification = classifyTransaction({ description: transaction.description, counterparty: transaction.counterparty, transactionType: transaction.direction === "credit" ? "income" : "expense" });
        const safeAmount = Number(Number(transaction.amount).toFixed(2));
        const safeBalance = transaction.balance != null ? Number(Number(transaction.balance).toFixed(2)) : null;
        const safeConfidence = Number(Math.min(Math.max(Number(classification.confidence) || 0, 0), 1).toFixed(4));
        return {
          user_id: req.user!.id,
          account_id: accountId,
          external_id: `statement:${importId}:${index}`,
          transaction_fingerprint: transactionFingerprint(transaction),
          transaction_date: transaction.date,
          description: transaction.description,
          reference: transaction.reference,
          counterparty: transaction.counterparty,
          currency: transaction.currency,
          amount: safeAmount,
          balance_after: safeBalance,
          transaction_type: classification.transactionType,
          category: classification.category,
          classification_confidence: safeConfidence,
          classification_source: `rules:v1:${classification.rule}`,
          classification_status: classification.status,
          raw_data: transaction
        };
      });

    if (rows.length > 0) {
      const { error: transactionError } = await supabase.from("transactions").upsert(rows, { onConflict: "account_id,transaction_fingerprint", ignoreDuplicates: true });
      if (transactionError) throw new Error(transactionError.message);
      const storedTransactions = [];
for (const batch of chunk(rows.map((row) => row.transaction_fingerprint))) {
  const { data, error } = await supabase.from("transactions").select("id, transaction_type, category, classification_confidence, classification_source, raw_data").eq("account_id", accountId).in("transaction_fingerprint", batch);
  if (error) throw new Error(error.message);
  storedTransactions.push(...(data ?? []));
}
      
      const classificationRows = (storedTransactions ?? []).map((transaction) => ({ transaction_id: transaction.id, classifier_version: "rules:v1", transaction_type: transaction.transaction_type, category: transaction.category, confidence: transaction.classification_confidence, source: "rules", raw_result: { source: transaction.classification_source, provider_data: transaction.raw_data } }));
      if (classificationRows.length > 0) {
        const { error: classificationError } = await supabase.from("classification_results").upsert(classificationRows, { onConflict: "transaction_id,classifier_version" });
        if (classificationError) throw new Error(classificationError.message);
      }
    }

    const newestBalanceTransaction = parsed
      .filter((transaction) => transaction.balance != null && Number.isFinite(Number(transaction.balance)) && Math.abs(Number(transaction.balance)) < 100_000_000_000)
      .reduce<(typeof parsed)[number] | undefined>((latest, t) => (!latest || t.date >= latest.date ? t : latest), undefined)
    const latestBalance = newestBalanceTransaction?.balance != null ? Number(Number(newestBalanceTransaction.balance).toFixed(2)) : null;
    const balanceAsOf = newestBalanceTransaction?.date ?? null;
    const previousMetadata = (account.metadata ?? {}) as Record<string, unknown>;
    const previousBalanceAsOf = typeof previousMetadata.balance_as_of === "string" ? previousMetadata.balance_as_of : null;
    const shouldUpdateBalance = latestBalance != null && (!previousBalanceAsOf || !balanceAsOf || balanceAsOf >= previousBalanceAsOf);
    const now = new Date().toISOString();
    const { data: updatedAccount, error: accountUpdateError } = await supabase.from("bank_accounts").update({ status: "connected", ...(shouldUpdateBalance ? { balance: latestBalance } : {}), last_synced_at: now, metadata: { ...previousMetadata, source: "statement", statement_name: fileName, balance_source: "statement", ...(shouldUpdateBalance && balanceAsOf ? { balance_as_of: balanceAsOf } : {}), last_statement_upload_at: now, ...(periodStart ? { statement_period_start: periodStart } : {}), ...(periodEnd ? { statement_period_end: periodEnd } : {}), last_statement_import_id: importId } }).eq("id", accountId).eq("user_id", req.user!.id).select("id, name, account_last4, balance, currency, status, last_synced_at, metadata, created_at").single();
    if (accountUpdateError || !updatedAccount) throw new Error(accountUpdateError?.message ?? "Unable to update account after import.");
    await supabase.from("statement_imports").update({ status: "completed", transaction_count: rows.length, processed_at: now, metadata: { period_start: periodStart, period_end: periodEnd, parsed_count: parsed.length, new_count: rows.length, overlap_count: overlapCount } }).eq("id", importId);
    await writeAuditLog({ actorId: req.user!.id, targetUserId: req.user!.id, action: "statement_uploaded", result: "success", request: req, metadata: { fileType: verifiedMimeType, fileSizeBytes: buffer.byteLength, transactionCount: rows.length } });
    return res.status(201).json({ import: { id: importId, status: "completed", transactionCount: rows.length, parsedCount: parsed.length, overlapCount, periodStart, periodEnd }, account: toAccount(updatedAccount) });
  } catch (error: unknown) {
    const internalMessage = error instanceof Error ? error.message : "Unable to parse statement.";
    // Parser and upstream errors may include fragments of the uploaded statement.
    console.error("Statement import failed.");
    await supabase.from("statement_imports").update({ status: "failed", error_message: "Unable to process this statement file." }).eq("id", importId);
    const isStatementContentError = /statement|unsupported|password|scanned|readable|transaction rows|csv|pdf/i.test(internalMessage) && !/relation|column|constraint|sql|postgres|supabase|schema|bucket/i.test(internalMessage);
    await writeAuditLog({ actorId: req.user!.id, targetUserId: req.user!.id, action: "statement_upload_failed", result: "failure", request: req, metadata: { fileType: verifiedMimeType, fileSizeBytes: buffer.byteLength } });
    console.error("[statement upload]", internalMessage);
    const publicMessage = isStatementContentError ? "The statement could not be read. Check the file and try again." : "Unable to process this statement file. Please check the file and try again.";
    return res.status(422).json({ error: publicMessage });
  }
}

export async function updateAccount(req: AuthRequest, res: Response) {
  const accountId = req.params.accountId;
  const { name, bank, last4 } = req.body as { name?: string; bank?: string; last4?: string };
  const trimmedName = name?.trim();
  const trimmedBank = bank?.trim();
  const rawLast4 = last4?.trim() ?? "";

  if (!trimmedName || !trimmedBank) {
    return res.status(400).json({ error: "Account name and bank are required." });
  }
  if (!/^\d{4}$/.test(rawLast4)) {
    return res.status(400).json({ error: "The last 4 digits must contain 4 numbers only." });
  }

  const { data: current, error: currentError } = await supabase
    .from("bank_accounts")
    .select("id, metadata")
    .eq("id", accountId)
    .eq("user_id", req.user!.id)
    .single();

  if (currentError || !current) return res.status(404).json({ error: "Account not found." });

  const metadata = (current.metadata ?? {}) as Record<string, unknown>;
  const { data, error } = await supabase
    .from("bank_accounts")
    .update({
      name: trimmedName,
      account_last4: rawLast4,
      metadata: { ...metadata, bank: trimmedBank },
    })
    .eq("id", accountId)
    .eq("user_id", req.user!.id)
    .select("id, name, account_last4, balance, currency, status, last_synced_at, metadata, created_at")
    .single();

  if (error || !data) {
    console.error("Failed to update account:", error?.message);
    return res.status(500).json({ error: "Unable to update account right now." });
  }
  await writeAuditLog({ actorId: req.user!.id, targetUserId: req.user!.id, action: "account_updated", result: "success", request: req });
  return res.status(200).json({ account: toAccount(data) });
}

export async function deleteAccount(req: AuthRequest, res: Response) {
  const { error } = await supabase
    .from("bank_accounts")
    .delete()
    .eq("id", req.params.accountId)
    .eq("user_id", req.user!.id);

  if (error) {
    console.error("Failed to delete account:", error.message);
    return res.status(500).json({ error: "Unable to delete account right now." });
  }
  await writeAuditLog({ actorId: req.user!.id, targetUserId: req.user!.id, action: "account_deleted", result: "success", request: req });
  return res.status(204).send();
}
