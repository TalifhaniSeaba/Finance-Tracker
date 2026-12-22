import { expect, test } from "@playwright/test";

test.describe("Landing, navigation, and help pages", () => {
  test("renders the landing page and navigates between auth routes", async ({ page }) => {
    await page.goto("/");

    await expect(page.getByRole("heading", { name: /Your money,\s*in focus\./i })).toBeVisible();
    await expect(page.getByRole("link", { name: "Features" })).toBeVisible();
    await expect(page.getByRole("link", { name: "How it works" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Track every transaction" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Stay ahead of budgets" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Reach savings goals" })).toBeVisible();

    await page.getByRole("link", { name: "Log in", exact: true }).click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole("heading", { name: "Log in to your account" })).toBeVisible();

    await page.getByRole("link", { name: "Create one" }).click();
    await expect(page).toHaveURL(/\/signup$/);
    await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();

    await page.getByRole("link", { name: /Back to home/i }).click();
    await expect(page).toHaveURL(/\/$/);
  });

  test("renders the help page and toggles FAQ details", async ({ page }) => {
    await page.route("**/api/auth/me", (route) =>
      route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ error: "Authentication required." }) }),
    );

    await page.goto("/help");

    await expect(page.getByRole("heading", { name: "How can we help?" })).toBeVisible();

    const firstFaq = page.locator("details", { hasText: "How do I connect a bank account?" });
    await expect(firstFaq).not.toHaveAttribute("open", "");
    await firstFaq.locator("summary").click();
    await expect(firstFaq).toHaveAttribute("open", "");
    await expect(firstFaq).toContainText("Open Overview, choose Add account");

    await expect(page.getByRole("link", { name: "Import or manage accounts" })).toHaveAttribute("href", "/dashboard");
    await expect(page.getByRole("link", { name: "Learn your budget" })).toHaveAttribute("href", "/budget");
    await expect(page.getByRole("link", { name: "Manage savings goals" })).toHaveAttribute("href", "/savinggoals");
    await expect(page.getByRole("link", { name: "Privacy and account settings" })).toHaveAttribute("href", "/settings");
  });
});
