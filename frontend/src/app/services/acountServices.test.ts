
import {
  createAccount,
  deleteAccount,
  listAccounts,
  listAccountTransactions,
  startBanklinkConnection,
  updateAccount,
  uploadStatement,
} from "./accountServices";
import { apiFetch } from "../lib/api";

jest.mock("../lib/api", () => ({
  apiFetch: jest.fn(),
}));

const mockApiFetch = apiFetch as jest.Mock;

const sampleAccount = {
  id: "acc-1",
  name: "Cheque",
  bank: "Standard Bank",
  number: "1234",
  source: "statement" as const,
  status: "statement_ready" as const,
  color: "#3b82f6",
  balance: 1000,
  currency: "ZAR",
  lastSyncedAt: null,
};

beforeEach(() => {
  jest.clearAllMocks();
  mockApiFetch.mockResolvedValue({});
});

describe("listAccounts", () => {
  it("GETs /api/accounts and returns the response", async () => {
    mockApiFetch.mockResolvedValue({ accounts: [sampleAccount] });

    const result = await listAccounts();

    expect(mockApiFetch).toHaveBeenCalledTimes(1);
    expect(mockApiFetch).toHaveBeenCalledWith("/api/accounts");
    expect(result).toEqual({ accounts: [sampleAccount] });
  });

  it("propagates API errors", async () => {
    mockApiFetch.mockRejectedValue(new Error("Unauthorized"));
    await expect(listAccounts()).rejects.toThrow("Unauthorized");
  });
});

describe("createAccount", () => {
  it("POSTs the serialized input to /api/accounts", async () => {
    mockApiFetch.mockResolvedValue({ account: sampleAccount });
    const input = {
      name: "Cheque",
      bank: "Standard Bank",
      last4: "1234",
      source: "statement" as const,
      statementName: "statement.csv",
    };

    const result = await createAccount(input);

    expect(mockApiFetch).toHaveBeenCalledWith("/api/accounts", {
      method: "POST",
      body: JSON.stringify(input),
    });
    expect(result).toEqual({ account: sampleAccount });
  });

  it("works with only the required fields", async () => {
    const input = { name: "Savings", bank: "FNB", source: "banklink" as const };
    await createAccount(input);

    expect(mockApiFetch).toHaveBeenCalledWith("/api/accounts", {
      method: "POST",
      body: JSON.stringify(input),
    });
  });

  it("propagates API errors", async () => {
    mockApiFetch.mockRejectedValue(new Error("Validation failed"));
    await expect(
      createAccount({ name: "", bank: "", source: "banklink" })
    ).rejects.toThrow("Validation failed");
  });
});

describe("startBanklinkConnection", () => {
  it("POSTs to the account's banklink start endpoint", async () => {
    const response = {
      account: { ...sampleAccount, status: "awaiting_banklink" },
      authorizationUrl: "https://bank.example/auth",
    };
    mockApiFetch.mockResolvedValue(response);

    const result = await startBanklinkConnection("acc-1");

    expect(mockApiFetch).toHaveBeenCalledWith("/api/accounts/acc-1/banklink/start", {
      method: "POST",
    });
    expect(result.authorizationUrl).toBe("https://bank.example/auth");
  });

  it("propagates API errors", async () => {
    mockApiFetch.mockRejectedValue(new Error("Not found"));
    await expect(startBanklinkConnection("missing")).rejects.toThrow("Not found");
  });
});

describe("listAccountTransactions", () => {
  it("GETs the account's transactions endpoint", async () => {
    const transactions = [
      {
        id: "t1",
        accountId: "acc-1",
        name: "Woolworths",
        category: "Food",
        amount: 100,
        currency: "ZAR",
        type: "expense",
        date: "2026-12-01",
      },
    ];
    mockApiFetch.mockResolvedValue({ transactions });

    const result = await listAccountTransactions("acc-1");

    expect(mockApiFetch).toHaveBeenCalledWith("/api/accounts/acc-1/transactions");
    expect(result).toEqual({ transactions });
  });

  it("propagates API errors", async () => {
    mockApiFetch.mockRejectedValue(new Error("Server error"));
    await expect(listAccountTransactions("acc-1")).rejects.toThrow("Server error");
  });
});

describe("updateAccount", () => {
  it("PATCHes the account with the serialized input", async () => {
    mockApiFetch.mockResolvedValue({ account: { ...sampleAccount, name: "Renamed" } });
    const input = { name: "Renamed", bank: "Standard Bank", last4: "9999" };

    const result = await updateAccount("acc-1", input);

    expect(mockApiFetch).toHaveBeenCalledWith("/api/accounts/acc-1", {
      method: "PATCH",
      body: JSON.stringify(input),
    });
    expect(result.account.name).toBe("Renamed");
  });

  it("propagates API errors", async () => {
    mockApiFetch.mockRejectedValue(new Error("Forbidden"));
    await expect(
      updateAccount("acc-1", { name: "x", bank: "y" })
    ).rejects.toThrow("Forbidden");
  });
});

describe("deleteAccount", () => {
  it("sends a DELETE to the account endpoint", async () => {
    mockApiFetch.mockResolvedValue(undefined);

    await expect(deleteAccount("acc-1")).resolves.toBeUndefined();

    expect(mockApiFetch).toHaveBeenCalledWith("/api/accounts/acc-1", {
      method: "DELETE",
    });
  });

  it("propagates API errors", async () => {
    mockApiFetch.mockRejectedValue(new Error("Conflict"));
    await expect(deleteAccount("acc-1")).rejects.toThrow("Conflict");
  });
});

describe("uploadStatement", () => {
  const importResult = {
    id: "imp-1",
    status: "completed",
    transactionCount: 10,
    parsedCount: 10,
    overlapCount: 0,
    periodStart: "2026-11-01",
    periodEnd: "2026-11-30",
  };

  it("base64-encodes the file and POSTs it with name and mime type", async () => {
    const content = "date,amount\n2026-11-01,100";
    const file = new File([content], "nov.csv", { type: "text/csv" });
    mockApiFetch.mockResolvedValue({ account: sampleAccount, import: importResult });

    const result = await uploadStatement("acc-1", file);

    expect(mockApiFetch).toHaveBeenCalledTimes(1);
    const [url, options] = mockApiFetch.mock.calls[0];
    expect(url).toBe("/api/accounts/acc-1/statements");
    expect(options.method).toBe("POST");
    expect(JSON.parse(options.body)).toEqual({
      fileName: "nov.csv",
      mimeType: "text/csv",
      contentBase64: Buffer.from(content).toString("base64"),
    });
    expect(result).toEqual({ account: sampleAccount, import: importResult });
  });

  it("falls back to text/csv when the file has no mime type", async () => {
    const file = new File(["a,b"], "statement.csv", { type: "" });

    await uploadStatement("acc-1", file);

    const body = JSON.parse(mockApiFetch.mock.calls[0][1].body);
    expect(body.mimeType).toBe("text/csv");
  });

  it("preserves a non-CSV mime type", async () => {
    const file = new File(["%PDF-1.4"], "statement.pdf", { type: "application/pdf" });

    await uploadStatement("acc-1", file);

    const body = JSON.parse(mockApiFetch.mock.calls[0][1].body);
    expect(body.mimeType).toBe("application/pdf");
    expect(body.fileName).toBe("statement.pdf");
  });

  it("sends an empty base64 string for an empty file", async () => {
    const file = new File([""], "empty.csv", { type: "text/csv" });

    await uploadStatement("acc-1", file);

    const body = JSON.parse(mockApiFetch.mock.calls[0][1].body);
    expect(body.contentBase64).toBe("");
  });

  it("rejects with the reader's error and does not call the API when reading fails", async () => {
    const readerError = new Error("read failed");
    const originalFileReader = global.FileReader;

    class FailingFileReader {
      error = readerError;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      readAsDataURL() {
        setTimeout(() => this.onerror?.(), 0);
      }
    }
    (global as unknown as { FileReader: typeof FileReader }).FileReader =
  FailingFileReader as unknown as typeof FileReader;

    try {
      const file = new File(["x"], "bad.csv", { type: "text/csv" });
      await expect(uploadStatement("acc-1", file)).rejects.toBe(readerError);
      expect(mockApiFetch).not.toHaveBeenCalled();
    } finally {
      (global as unknown as { FileReader: typeof FileReader }).FileReader = originalFileReader;
    }
  });

  it("rejects with a default error when the reader provides none", async () => {
    const originalFileReader = global.FileReader;

    class FailingFileReader {
      error = null;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      readAsDataURL() {
        setTimeout(() => this.onerror?.(), 0);
      }
    }
    (global as unknown as { FileReader: typeof FileReader }).FileReader =
  FailingFileReader as unknown as typeof FileReader;
    
    try {
      const file = new File(["x"], "bad.csv", { type: "text/csv" });
      await expect(uploadStatement("acc-1", file)).rejects.toThrow(
        "Unable to read statement file."
      );
    } finally {
      (global as unknown as { FileReader: typeof FileReader }).FileReader = originalFileReader;
    }
  });

  it("propagates API errors after a successful read", async () => {
    mockApiFetch.mockRejectedValue(new Error("Upload rejected"));
    const file = new File(["a,b"], "s.csv", { type: "text/csv" });

    await expect(uploadStatement("acc-1", file)).rejects.toThrow("Upload rejected");
  });
});