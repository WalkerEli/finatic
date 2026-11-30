import { test, expect, type Page } from "@playwright/test";

const endpoint = "**/api/auth/login";

async function fillLogin(
  page: Page,
  email = "test@example.com",
  password = "Finatic123"
) {
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
}

const submit = (page: Page) =>
  page.getByRole("button", { name: "Sign in", exact: true });

const notification = (page: Page) =>
  page.getByRole("button", {
    name: "Dismiss notification",
  }).locator("../..");

test.beforeEach(async ({ page }) => {
  await page.goto("/login");
});

test("invalid or missing credentials prevent API calls", async ({ page }) => {
  let requests = 0;

  await page.route(endpoint, async (route) => {
    requests++;
    await route.fulfill({ status: 200, json: {} });
  });

  const email = page.getByLabel("Email address");
  const password = page.getByLabel("Password", { exact: true });

  await submit(page).click();

  expect(
    await email.evaluate(
      (element: HTMLInputElement) => element.validity.valueMissing
    )
  ).toBe(true);

  await email.fill("invalid-email");
  await password.fill("Finatic123");

  await submit(page).click();

  expect(
    await email.evaluate(
      (element: HTMLInputElement) => element.validity.typeMismatch
    )
  ).toBe(true);

  await email.fill("test@example.com");
  await password.clear();

  await submit(page).click();

  expect(
    await password.evaluate(
      (element: HTMLInputElement) => element.validity.valueMissing
    )
  ).toBe(true);

  expect(requests).toBe(0);
  await expect(page).toHaveURL("/login");
});

test("password visibility can be toggled", async ({ page }) => {
  const password = page.getByLabel("Password", { exact: true });

  await password.fill("Finatic123");

  await expect(password).toHaveAttribute("type", "password");

  await page.getByRole("button", {
    name: "Show password",
    exact: true,
  }).click();

  await expect(password).toHaveAttribute("type", "text");
  await expect(password).toHaveValue("Finatic123");

  await expect(
    page.getByRole("button", { name: "Hide password", exact: true })
  ).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("button", {
    name: "Hide password",
    exact: true,
  }).click();

  await expect(password).toHaveAttribute("type", "password");
  await expect(password).toHaveValue("Finatic123");
});

test("successful login redirects and displays success notification", async ({
  page,
}) => {
  await page.route(endpoint, (route) =>
    route.fulfill({
      status: 200,
      json: { message: "Login successful." },
    })
  );

  await fillLogin(page, "TEST@example.com", "Finatic123");

  const [request] = await Promise.all([
    page.waitForRequest(endpoint),
    submit(page).click(),
  ]);

  expect(request.method()).toBe("POST");

  expect(request.postDataJSON()).toEqual({
    email: "TEST@example.com",
    password: "Finatic123",
  });

  await expect(page).toHaveURL("/");

  await expect(
    page.getByRole("status").filter({
      hasText: "You have successfully signed in to Finatic.",
    })
  ).toBeVisible();

  expect(
    await page.evaluate(() => sessionStorage.getItem("finatic:flash"))
  ).toBeNull();

  await page.getByRole("button", {
    name: "Dismiss notification",
  }).click();

  await expect(notification(page)).toHaveCount(0);
});

for (const scenario of [
  {
    status: 401,
    message: "Incorrect email or password. Please try again.",
    body: {},
  },
  {
    status: 404,
    message: "The login API has not been connected yet.",
    body: {},
  },
  {
    status: 500,
    message: "Unable to sign in right now. Please try again.",
    body: {},
  },
  {
    status: 403,
    message: "Your account has been temporarily locked.",
    body: {
      message: "Your account has been temporarily locked.",
    },
  },
]) {
  test(`API ${scenario.status} displays error notification and enables retry`, async ({
    page,
  }) => {
    await page.route(endpoint, (route) =>
      route.fulfill({
        status: scenario.status,
        json: scenario.body,
      })
    );

    await fillLogin(page);
    await submit(page).click();

    await expect(
      page.getByRole("alert").filter({
        hasText: scenario.message,
      })
    ).toBeVisible();

    await expect(page).toHaveURL("/login");

    await expect(submit(page)).toBeEnabled();

    await expect(
      page.getByLabel("Email address")
    ).toBeEnabled();

    await expect(
      page.getByLabel("Password", { exact: true })
    ).toBeEnabled();

    await expect(
      page.getByLabel("Email address")
    ).toHaveValue("test@example.com");

    await expect(
      page.getByLabel("Password", { exact: true })
    ).toHaveValue("Finatic123");

    await page.getByRole("button", {
      name: "Dismiss notification",
    }).click();

    await expect(notification(page)).toHaveCount(0);
  });
}

test("network failure displays error notification and enables retry", async ({
  page,
}) => {
  await page.route(endpoint, (route) => route.abort());

  await fillLogin(page);
  await submit(page).click();

  await expect(notification(page)).toBeVisible();

  await expect(notification(page)).toHaveAttribute(
    "role",
    "alert"
  );

  await expect(notification(page)).toContainText(
    /failed to fetch|network error|load failed/i
  );

  await expect(submit(page)).toBeEnabled();

  await expect(page).toHaveURL("/login");
});

test("pending login disables form and prevents duplicate submissions", async ({
  page,
}) => {
  let release!: () => void;
  let requests = 0;

  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });

  await page.route(endpoint, async (route) => {
    requests++;

    await gate;

    await route.fulfill({
      status: 401,
      json: {},
    });
  });

  await fillLogin(page);

  try {
    await submit(page).click();

    await expect(
      page.getByRole("button", { name: "Signing in..." })
    ).toBeDisabled();

    await expect(
      page.getByLabel("Email address")
    ).toBeDisabled();

    await expect(
      page.getByLabel("Password", { exact: true })
    ).toBeDisabled();

    await expect.poll(() => requests).toBe(1);

    await page.keyboard.press("Enter");

    expect(requests).toBe(1);
  } finally {
    release();
  }

  await expect(
    page.getByRole("alert").filter({
      hasText: "Incorrect email or password. Please try again.",
    })
  ).toBeVisible();

  await expect(submit(page)).toBeEnabled();

  expect(requests).toBe(1);
});