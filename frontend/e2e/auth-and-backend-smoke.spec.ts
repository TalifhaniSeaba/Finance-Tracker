import { expect, test } from "@playwright/test";

test.describe("Auth client validation and backend API smoke checks", () => {
  test("validates signup form fields before submitting", async ({ page }) => {
    await page.goto("/signup");

    await page.getByRole("button", { name: "Sign up" }).click();
    await expect(page.getByText("First name is required.")).toBeVisible();
    await expect(page.getByText("Last name is required.")).toBeVisible();
    await expect(page.getByText("Email is required.")).toBeVisible();
    await expect(page.getByText("Password is required.")).toBeVisible();

    await page.getByLabel("First name").fill("Tali");
    await page.getByLabel("Last name").fill("Seaba");
    await page.getByLabel("Email").fill("tali@example.com");
    await page.getByLabel("Password", { exact: true }).fill("password123");
    await page.getByLabel("Confirm password").fill("different123");
    await page.getByRole("button", { name: "Sign up" }).click();

    await expect(page.getByText("Passwords do not match.")).toBeVisible();
  });

  test("validates login form email and password length", async ({ page }) => {
    await page.goto("/login");

    await page.getByLabel("Email").fill("user@invalid");
    await page.getByLabel("Password").fill("short");
    await page.getByRole("button", { name: "Login" }).click();

    await expect(page.getByText("Please enter a valid email.")).toBeVisible();
    await expect(page.getByText("Password must be at least 8 characters.")).toBeVisible();
  });

  test("live backend healthcheck passes and protected routes enforce authentication", async ({ request }) => {
    const apiBase = (process.env.E2E_API_URL || "http://127.0.0.1:5000").replace(/\/+$/, "");

    let healthRes;
    try {
      healthRes = await request.get(`${apiBase}/`, { timeout: 3000 });
    } catch (err) {
      if (process.env.CI || process.env.E2E_API_URL) {
        throw err;
      }
      test.skip(true, "Local backend server is not running; skipping live backend API smoke test.");
      return;
    }

    expect(healthRes.status()).toBe(200);
    await expect(healthRes.json()).resolves.toMatchObject({ status: "ok" });

    for (const protectedPath of [
      "/api/auth/me",
      "/api/accounts",
      "/api/analytics",
      "/api/budgets/months",
      "/api/savings-goals",
    ]) {
      const res = await request.get(`${apiBase}${protectedPath}`);
      expect(res.status(), `GET ${protectedPath} should require auth`).toBe(401);
    }

    const profileRes = await request.put(`${apiBase}/api/auth/profile`, {
      data: { first_name: "Tali", last_name: "Seaba" },
    });
    expect(profileRes.status()).toBe(401);
  });
});
