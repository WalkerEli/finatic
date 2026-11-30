import { randomUUID } from "node:crypto";
import { test, expect, type Page } from "@playwright/test";

const successMessage =
  "Your profile has been updated successfully.";

const invalidMessage =
  "Please check your profile information and try again.";

const save = (page: Page) =>
  page.getByRole("button", {
    name: "Save Changes",
    exact: true,
  });

const notice = (page: Page, message: string) =>
  page.getByRole("status").filter({
    hasText: message,
  });

async function createTestSession(page: Page) {
  const email = `profile-${randomUUID()}@example.com`;
  const password = "Finatic123!";

  const signup = await page.request.post("/api/auth/signup", {
    data: {
      firstName: "Profile",
      lastName: "Tester",
      email,
      password,
    },
  });

  expect(
    signup.ok(),
    `Signup returned ${signup.status()}`
  ).toBe(true);

  const login = await page.request.post("/api/auth/login", {
    data: {
      email,
      password,
    },
  });

  expect(
    login.ok(),
    `Login returned ${login.status()}`
  ).toBe(true);

  await page.goto("/profile");

  await expect(
    page.getByRole("heading", { name: "Account Settings" })
  ).toBeVisible();

  await expect(save(page)).toBeEnabled();
}

test("unauthenticated users are redirected to login", async ({
  page,
}) => {
  await page.context().clearCookies();

  await page.goto("/profile");

  await expect(page).toHaveURL(/\/login(?:\?.*)?$/);
});

test.describe("authenticated profile changes", () => {
  test.skip(
    process.env.FINATIC_PROFILE_E2E !== "1",
    "Enable only against a disposable local test database."
  );

  test.beforeEach(async ({ page }) => {
    await createTestSession(page);
  });

  test("profile changes persist and show success on each save", async ({
    page,
  }) => {
    await page.getByLabel("First Name", {
      exact: true,
    }).fill("Updated");

    await page.getByLabel("Last Name", {
      exact: true,
    }).fill("Tester");

    await page.getByLabel("Phone Number").fill("555-123-4567");

    await page.getByLabel("Preferred Currency").selectOption("EUR");

    await save(page).click();

    await expect(
      notice(page, successMessage)
    ).toBeVisible();

    await expect(
      page.getByRole("heading", { name: "Updated Tester" })
    ).toBeVisible();

    await expect(page).toHaveURL(/\/profile$/);

    await page.getByRole("button", {
      name: "Dismiss notification",
    }).click();

    await expect(
      notice(page, successMessage)
    ).toHaveCount(0);

    await page.getByLabel("Preferred Currency").selectOption("CAD");

    await save(page).click();

    await expect(
      notice(page, successMessage)
    ).toBeVisible();

    await expect(page).toHaveURL(/\/profile$/);

    await page.reload();

    await expect(
      page.getByLabel("First Name", { exact: true })
    ).toHaveValue("Updated");

    await expect(
      page.getByLabel("Last Name", { exact: true })
    ).toHaveValue("Tester");

    await expect(
      page.getByLabel("Phone Number")
    ).toHaveValue("555-123-4567");

    await expect(
      page.getByLabel("Preferred Currency")
    ).toHaveValue("CAD");

    await expect(
      notice(page, successMessage)
    ).toHaveCount(0);
  });

  test("invalid profile information shows warning and is not saved", async ({
    page,
  }) => {
    const phone = page.getByLabel("Phone Number");
    const originalPhone = await phone.inputValue();

    await phone.fill("invalid-phone");

    await save(page).click();

    await expect(
      notice(page, invalidMessage)
    ).toBeVisible();

    await expect(page).toHaveURL(/\/profile$/);

    await page.reload();

    await expect(phone).toHaveValue(originalPhone);

    await expect(
      notice(page, invalidMessage)
    ).toHaveCount(0);

    await page.getByLabel("First Name", {
      exact: true,
    }).clear();

    await save(page).click();

    await expect(
      notice(page, invalidMessage)
    ).toBeVisible();

    await expect(page).toHaveURL(/\/profile$/);

    await page.reload();

    await expect(
      page.getByLabel("First Name", { exact: true })
    ).toHaveValue("Profile");
  });
});