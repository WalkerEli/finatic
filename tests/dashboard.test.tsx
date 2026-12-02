import "@testing-library/jest-dom";
import { render, screen, within } from "@testing-library/react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { COOKIE_NAME, verifySession } from "../lib/auth";
import {
  getFinancialSnapshot,
  type FinancialSnapshot,
} from "../lib/plaid-data";
import type { Transaction } from "../app/transactions/type";
import Home from "../app/home/page";

jest.mock("next/headers", () => ({
  cookies: jest.fn(),
}));

jest.mock("next/navigation", () => ({
  redirect: jest.fn(),
}));

jest.mock("../lib/auth", () => ({
  COOKIE_NAME: "auth_token",
  verifySession: jest.fn(),
}));

jest.mock("../lib/plaid-data", () => ({
  getFinancialSnapshot: jest.fn(),
}));

const session = {
  userId: 42,
  email: "test@example.com",
  demo: false,
};

function makeTransaction(overrides: Partial<Transaction> = {}): Transaction {
  return {
    transaction_id: "txn-1",
    account_id: "checking-1",
    name: "Grocery purchase",
    merchant_name: "Grocery Store",
    amount: 45.5,
    iso_currency_code: "USD",
    date: "2026-11-30",
    pending: false,
    personal_finance_category: {
      primary: "FOOD_AND_DRINK",
      detailed: "FOOD_AND_DRINK_GROCERIES",
    },
    ...overrides,
  };
}

function makeSnapshot(overrides: Partial<FinancialSnapshot> = {}): FinancialSnapshot {
  return {
    connected: true,
    source: "plaid-sandbox",
    accounts: [
      {
        accountId: "checking-1",
        name: "Everyday Checking",
        mask: "1234",
        type: "depository",
        subtype: "checking",
        institution: "Test Bank",
        currentBalance: 2500,
        currency: "USD",
      },
      {
        accountId: "credit-1",
        name: "Rewards Card",
        mask: null,
        type: "credit",
        subtype: null,
        institution: "Test Credit Union",
        currentBalance: 500,
        currency: "USD",
      },
    ],
    history: {
      transactions: [
        makeTransaction(),
        makeTransaction({
          transaction_id: "txn-2",
          name: "Payroll deposit",
          merchant_name: null,
          amount: -1200,
          date: "2026-11-29",
          pending: true,
          personal_finance_category: null,
        }),
      ],
      accounts: [
        { account_id: "checking-1", name: "Everyday Checking", mask: "1234" },
        { account_id: "credit-1", name: "Rewards Card", mask: null },
      ],
      demo: false,
      updatedAt: "2026-11-30T12:00:00Z",
    },
    netBalance: 2000,
    cashBalance: 2500,
    debtBalance: 500,
    monthlyIncome: 3200,
    monthlySpending: 800,
    spendingByCategory: [
      { name: "Food And Drink", amount: 200 },
      { name: "Transportation", amount: 600 },
    ],
    warnings: [],
    ...overrides,
  };
}

function mockCookie(token?: string) {
  jest.mocked(cookies).mockResolvedValue({
    get: jest.fn().mockReturnValue(
      token === undefined ? undefined : { name: COOKIE_NAME, value: token }
    ),
  } as unknown as Awaited<ReturnType<typeof cookies>>);
}

async function renderDashboard(overrides: Partial<FinancialSnapshot> = {}) {
  jest.mocked(getFinancialSnapshot).mockResolvedValue(makeSnapshot(overrides));
  return render(await Home());
}

function getSection(name: string): HTMLElement {
  const heading = screen.getByRole("heading", { name });
  const section = heading.closest("section");
  if (!section) throw new Error(`Section not found: ${name}`);
  return section;
}

beforeEach(() => {
  jest.resetAllMocks();
  mockCookie("test-token");
  jest.mocked(verifySession).mockReturnValue(session);
  jest.mocked(redirect).mockImplementation((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  });
  jest.mocked(getFinancialSnapshot).mockResolvedValue(makeSnapshot());
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("Dashboard authentication", () => {
  test("redirects users without a session cookie", async () => {
    mockCookie();
    jest.mocked(verifySession).mockReturnValue(null);
    await expect(Home()).rejects.toThrow("NEXT_REDIRECT:/login");
    expect(verifySession).toHaveBeenCalledWith(undefined);
    expect(redirect).toHaveBeenCalledWith("/login");
    expect(getFinancialSnapshot).not.toHaveBeenCalled();
  });

  test("redirects users with an invalid or expired session", async () => {
    mockCookie("expired-token");
    jest.mocked(verifySession).mockReturnValue(null);
    await expect(Home()).rejects.toThrow("NEXT_REDIRECT:/login");
    expect(verifySession).toHaveBeenCalledWith("expired-token");
    expect(getFinancialSnapshot).not.toHaveBeenCalled();
  });

  test("restricts bank data for demo users", async () => {
    jest.mocked(verifySession).mockReturnValue({ ...session, demo: true });
    render(await Home());
    expect(screen.getByRole("heading", { name: "Your dashboard" })).toBeVisible();
    expect(screen.getByText(/sign in with a registered account/i)).toBeVisible();
    expect(screen.getByRole("link", { name: "Go to login" })).toHaveAttribute("href", "/login");
    expect(getFinancialSnapshot).not.toHaveBeenCalled();
  });
});

describe("Dashboard loading states", () => {
  test("prompts users without connected accounts to link a bank", async () => {
    const snapshot = makeSnapshot();
    await renderDashboard({
      connected: false,
      accounts: [],
      history: { ...snapshot.history, accounts: [], transactions: [] },
    });
    expect(screen.getByRole("heading", { name: "Welcome to Finatic" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Connect a bank account" })).toHaveAttribute("href", "/profile");
    expect(screen.queryByRole("region", { name: "Financial summary" })).not.toBeInTheDocument();
    expect(getFinancialSnapshot).toHaveBeenCalledWith(42);
  });

  test("displays an error when financial data cannot be loaded", async () => {
    const error = new Error("Plaid unavailable");
    const consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
    jest.mocked(getFinancialSnapshot).mockRejectedValueOnce(error);
    render(await Home());
    expect(screen.getByText(/Finatic could not load your bank information/i)).toBeVisible();
    expect(screen.getByText(/Check your Plaid configuration/i)).toBeVisible();
    expect(consoleError).toHaveBeenCalledWith("Dashboard data failed:", error);
    expect(screen.queryByRole("region", { name: "Financial summary" })).not.toBeInTheDocument();
  });
});

describe("Dashboard financial overview", () => {
  test("loads and displays the authenticated user's financial summary", async () => {
    await renderDashboard();
    expect(verifySession).toHaveBeenCalledWith("test-token");
    expect(getFinancialSnapshot).toHaveBeenCalledTimes(1);
    expect(getFinancialSnapshot).toHaveBeenCalledWith(42);
    const summary = within(screen.getByRole("region", { name: "Financial summary" }));
    const metrics = [
      ["Net balance", "$2,000.00"],
      ["Assets", "$2,500.00"],
      ["Debts", "$500.00"],
      ["Money in", "$3,200.00"],
      ["Spending", "$800.00"],
    ];
    for (const [label, amount] of metrics) {
      const card = summary.getByText(label, { exact: true }).parentElement;
      expect(card).not.toBeNull();
      expect(card).toHaveTextContent(amount);
    }
  });

  test("provides the correct dashboard navigation links", async () => {
    await renderDashboard();
    expect(screen.getByRole("link", { name: "Sync and refresh" })).toHaveAttribute("href", "/");
    expect(screen.getByRole("link", { name: "Manage accounts" })).toHaveAttribute("href", "/profile");
    expect(screen.getByRole("link", { name: "View all" })).toHaveAttribute("href", "/transactions");
  });

  test.each([
    ["plaid-sandbox", "Sandbox"],
    ["plaid-production", "Production"],
  ] as const)("identifies the %s environment", async (source, label) => {
    await renderDashboard({ source });
    expect(screen.getByText(`Data from your connected Plaid ${label} accounts.`)).toBeVisible();
  });
});

describe("Dashboard linked accounts", () => {
  test("displays account names, masks, institutions and account types", async () => {
    await renderDashboard();
    const accounts = within(getSection("Linked accounts"));
    expect(accounts.getByText("Test Bank")).toBeVisible();
    expect(accounts.getByText("Everyday Checking ••••1234")).toBeVisible();
    expect(accounts.getByText("$2,500.00")).toBeVisible();
    expect(accounts.getByText("checking current balance")).toBeVisible();
    expect(accounts.getByText("Test Credit Union")).toBeVisible();
    expect(accounts.getByText("Rewards Card", { exact: true })).toBeVisible();
    expect(accounts.getByText("credit current balance")).toBeVisible();
  });

  test("shows unavailable balances instead of zero", async () => {
    const account = makeSnapshot().accounts[0];
    await renderDashboard({ accounts: [{ ...account, currentBalance: null }] });
    expect(within(getSection("Linked accounts")).getByText("Unavailable")).toBeVisible();
  });

  test("formats non-USD balances and displays the currency warning", async () => {
    const account = makeSnapshot().accounts[0];
    await renderDashboard({ accounts: [{ ...account, currency: "EUR", currentBalance: 125.5 }] });
    expect(within(getSection("Linked accounts")).getByText("€125.50")).toBeVisible();
    expect(screen.getByText(/Summary totals include USD accounts only/i)).toBeVisible();
  });

  test("falls back to a plain balance when a currency code is invalid", async () => {
    const account = makeSnapshot().accounts[0];
    await renderDashboard({ accounts: [{ ...account, currency: "INVALID", currentBalance: 125.5 }] });
    expect(within(getSection("Linked accounts")).getByText("125.50 INVALID")).toBeVisible();
  });

  test("displays all synchronization warnings", async () => {
    await renderDashboard({ warnings: ["Bank synchronization failed.", "Showing cached financial data."] });
    const alerts: HTMLElement[] = screen.getAllByRole("alert");
    expect(alerts).toHaveLength(2);
    expect(alerts[0]).toHaveTextContent("Bank synchronization failed.");
    expect(alerts[1]).toHaveTextContent("Showing cached financial data.");
  });
});

describe("Dashboard recent transactions", () => {
  test("formats expenses, deposits, categories, dates and pending transactions", async () => {
    await renderDashboard();
    const recent = within(getSection("Recent transactions"));
    expect(recent.getByText("Grocery Store")).toBeVisible();
    expect(recent.getByText("-$45.50")).toBeVisible();
    expect(recent.getByText("Food And Drink · Nov 30, 2026")).toBeVisible();
    expect(recent.getByText("Payroll deposit")).toBeVisible();
    expect(recent.getByText("+$1,200.00")).toBeVisible();
    expect(recent.getByText("Uncategorized · Nov 29, 2026 · Pending")).toBeVisible();
  });

  test("limits recent transactions to the first five", async () => {
    const snapshot = makeSnapshot();
    const transactions = Array.from({ length: 6 }, (_, index) => makeTransaction({
      transaction_id: `txn-${index + 1}`,
      merchant_name: `Merchant ${index + 1}`,
    }));
    await renderDashboard({ history: { ...snapshot.history, transactions } });
    const recent = within(getSection("Recent transactions"));
    expect(recent.getAllByRole("listitem")).toHaveLength(5);
    expect(recent.getByText("Merchant 1")).toBeVisible();
    expect(recent.getByText("Merchant 5")).toBeVisible();
    expect(recent.queryByText("Merchant 6")).not.toBeInTheDocument();
  });

  test("displays an empty state when there are no transactions", async () => {
    const snapshot = makeSnapshot();
    await renderDashboard({ history: { ...snapshot.history, transactions: [] } });
    expect(within(getSection("Recent transactions")).getByText(/No Plaid transactions available yet/i)).toBeVisible();
  });
});

describe("Dashboard spending categories", () => {
  test("displays spending amounts and their proportion of monthly spending", async () => {
    await renderDashboard();
    const spending = within(getSection("Spending by category"));
    const food = spending.getByText("Food And Drink").closest("li");
    const transport = spending.getByText("Transportation").closest("li");
    expect(food).toHaveTextContent("$200.00");
    expect(transport).toHaveTextContent("$600.00");
    expect(food?.querySelector("div[style]")).toHaveStyle({ width: "25%" });
    expect(transport?.querySelector("div[style]")).toHaveStyle({ width: "75%" });
  });

  test("limits spending categories to the first six", async () => {
    await renderDashboard({
      spendingByCategory: Array.from({ length: 7 }, (_, index) => ({ name: `Category ${index + 1}`, amount: 100 })),
    });
    const spending = within(getSection("Spending by category"));
    expect(spending.getAllByRole("listitem")).toHaveLength(6);
    expect(spending.getByText("Category 6")).toBeVisible();
    expect(spending.queryByText("Category 7")).not.toBeInTheDocument();
  });

  test("uses zero-width spending bars when monthly spending is zero", async () => {
    await renderDashboard({ monthlySpending: 0, spendingByCategory: [{ name: "Food And Drink", amount: 0 }] });
    const spending = within(getSection("Spending by category"));
    const category = spending.getByText("Food And Drink").closest("li");
    expect(category?.querySelector("div[style]")).toHaveStyle({ width: "0%" });
  });

  test("displays an empty state when there is no categorized spending", async () => {
    await renderDashboard({ monthlySpending: 0, spendingByCategory: [] });
    expect(within(getSection("Spending by category")).getByText("No categorized spending yet.")).toBeVisible();
  });
});
