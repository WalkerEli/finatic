
import "@testing-library/jest-dom";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Signup from "../app/signup/page";

jest.mock("../app/components/finac-logo", () => ({
  __esModule: true,
  default: () => null,
}));

const fetchMock = jest.fn();
const originalFetch = globalThis.fetch;

function renderSignup() {
  return render(<Signup />);
}

function mockResponse(status: number, body = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

const validDetails = {
  firstName: "Jane",
  lastName: "Tester",
  email: "test@example.com",
  password: "Finatic123",
  confirmPassword: "Finatic123",
};

async function fillSignup(
  user: ReturnType<typeof userEvent.setup>,
  overrides: Partial<typeof validDetails> = {}
) {
  const details = { ...validDetails, ...overrides };

  const fields = [
    ["First name", details.firstName],
    ["Last name", details.lastName],
    ["Email address", details.email],
    ["Password", details.password],
    ["Confirm password", details.confirmPassword],
  ];

  for (const [label, value] of fields) {
    if (value) {
      await user.type(
        screen.getByLabelText(label, { exact: true }),
        value
      );
    }
  }
}

const submit = () =>
  screen.getByRole("button", {
    name: "Create account",
    exact: true,
  });

beforeEach(() => {
  fetchMock.mockReset();
  globalThis.fetch = fetchMock;
  sessionStorage.clear();
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("Signup", () => {
  test("renders the registration form and login link", () => {
    renderSignup();

    expect(
      screen.getByRole("heading", {
        name: "Create your account",
      })
    ).toBeVisible();

    expect(
      screen.getByLabelText("First name", { exact: true })
    ).toBeRequired();

    expect(
      screen.getByLabelText("Last name", { exact: true })
    ).toBeRequired();

    expect(
      screen.getByLabelText("Email address", { exact: true })
    ).toHaveAttribute("type", "email");

    expect(
      screen.getByLabelText("Password", { exact: true })
    ).toHaveAttribute("type", "password");

    expect(
      screen.getByLabelText("Confirm password", { exact: true })
    ).toHaveAttribute("type", "password");

    expect(
      screen.getByRole("link", { name: "Log in" })
    ).toHaveAttribute("href", "/login");

    expect(submit()).toBeEnabled();
  });

  test.each([
    ["firstName", "First name"],
    ["lastName", "Last name"],
    ["email", "Email address"],
  ] as const)(
    "rejects a missing %s",
    async (field, label) => {
      const user = userEvent.setup();

      renderSignup();

      await fillSignup(user, { [field]: "" });
      await user.click(submit());

      expect(
        screen.getByLabelText(label, { exact: true })
      ).toBeInvalid();

      expect(fetchMock).not.toHaveBeenCalled();
    }
  );

  test("rejects an invalid email address", async () => {
    const user = userEvent.setup();

    renderSignup();

    await fillSignup(user, {
      email: "invalid-email",
    });

    await user.click(submit());

    expect(
      screen.getByLabelText("Email address", {
        exact: true,
      })
    ).toBeInvalid();

    expect(fetchMock).not.toHaveBeenCalled();
  });

  test.each([
    ["too short", "Abc123"],
    ["no uppercase letter", "finatic123"],
    ["no lowercase letter", "FINATIC123"],
    ["no number", "FinaticPassword"],
  ])(
    "rejects a password with %s",
    async (_, password) => {
      const user = userEvent.setup();

      renderSignup();

      await fillSignup(user, {
        password,
        confirmPassword: password,
      });

      await user.click(submit());

      expect(
        await screen.findByRole("alert")
      ).toHaveTextContent(
        "Your password does not meet all the requirements below."
      );

      expect(fetchMock).not.toHaveBeenCalled();
    }
  );

  test("rejects nonmatching passwords", async () => {
    const user = userEvent.setup();

    renderSignup();

    await fillSignup(user, {
      confirmPassword: "Different123",
    });

    await user.click(submit());

    expect(
      await screen.findByRole("alert")
    ).toHaveTextContent(
      "Your passwords do not match."
    );

    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("updates all password requirements as the user types", async () => {
    const user = userEvent.setup();

    renderSignup();

    const rules: HTMLElement[] =
      screen.getAllByRole("listitem");

    expect(rules).toHaveLength(4);

    rules.forEach((rule: HTMLElement) => {
      expect(rule).toHaveTextContent("○");
    });

    await user.type(
      screen.getByLabelText("Password", {
        exact: true,
      }),
      "Finatic123"
    );

    rules.forEach((rule: HTMLElement) => {
      expect(rule).toHaveTextContent("✓");
      expect(rule).not.toHaveTextContent("○");
    });
  });

  test("toggles each password field independently", async () => {
    const user = userEvent.setup();

    renderSignup();

    const password = screen.getByLabelText("Password", {
      exact: true,
    });

    const confirmation = screen.getByLabelText(
      "Confirm password",
      { exact: true }
    );

    await user.click(
      screen.getByRole("button", {
        name: "Show password",
        exact: true,
      })
    );

    expect(password).toHaveAttribute("type", "text");
    expect(confirmation).toHaveAttribute("type", "password");

    await user.click(
      screen.getByRole("button", {
        name: "Show confirmation password",
      })
    );

    expect(confirmation).toHaveAttribute("type", "text");

    await user.click(
      screen.getByRole("button", {
        name: "Hide password",
        exact: true,
      })
    );

    await user.click(
      screen.getByRole("button", {
        name: "Hide confirmation password",
      })
    );

    expect(password).toHaveAttribute("type", "password");
    expect(confirmation).toHaveAttribute("type", "password");
  });

  test("creates an account and submits normalized registration details", async () => {
    const user = userEvent.setup();

    fetchMock.mockResolvedValueOnce(mockResponse(201));

    renderSignup();

    await fillSignup(user, {
      firstName: " Jane ",
      lastName: " Tester ",
      email: "TEST@EXAMPLE.COM",
    });

    await user.click(submit());

    expect(fetchMock).toHaveBeenCalledTimes(1);

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/auth/signup",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        credentials: "same-origin",
        cache: "no-store",
        body: JSON.stringify({
          firstName: "Jane",
          lastName: "Tester",
          email: "test@example.com",
          password: "Finatic123",
        }),
      }
    );

    expect(
      await screen.findByRole("heading", {
        name: "Account created!",
      })
    ).toBeVisible();

    expect(
      screen.getByRole("status")
    ).toHaveTextContent("Account created!");

    expect(
      screen.getByRole("link", {
        name: "Go to login",
      })
    ).toHaveAttribute("href", "/login");

    expect(
      screen.queryByLabelText("Password", {
        exact: true,
      })
    ).not.toBeInTheDocument();
  });

  test.each([
    [
      409,
      {},
      "An account with that email address already exists.",
    ],
    [
      404,
      {},
      "The sign-up API has not been connected yet.",
    ],
    [
      400,
      { message: "Invalid signup details." },
      "Invalid signup details.",
    ],
    [
      500,
      {},
      "Unable to create an account. Please try again.",
    ],
  ] as const)(
    "handles an API response with status %s",
    async (status, body, message) => {
      const user = userEvent.setup();

      fetchMock.mockResolvedValueOnce(
        mockResponse(status, body)
      );

      renderSignup();

      await fillSignup(user);
      await user.click(submit());

      expect(
        await screen.findByRole("alert")
      ).toHaveTextContent(message);

      expect(submit()).toBeEnabled();

      expect(
        screen.queryByRole("heading", {
          name: "Account created!",
        })
      ).not.toBeInTheDocument();
    }
  );

  test("handles network failures and allows retrying", async () => {
    const user = userEvent.setup();

    fetchMock.mockRejectedValueOnce(
      new Error("Network unavailable")
    );

    fetchMock.mockResolvedValueOnce(mockResponse(201));

    renderSignup();

    await fillSignup(user);
    await user.click(submit());

    expect(
      await screen.findByRole("alert")
    ).toHaveTextContent("Network unavailable");

    expect(submit()).toBeEnabled();

    await user.click(submit());

    expect(
      await screen.findByRole("heading", {
        name: "Account created!",
      })
    ).toBeVisible();

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  test("disables form submission while a request is pending", async () => {
    const user = userEvent.setup();

    let resolveRequest!: (response: Response) => void;

    fetchMock.mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        resolveRequest = resolve;
      })
    );

    renderSignup();

    await fillSignup(user);
    await user.click(submit());

    const pending = screen.getByRole("button", {
      name: "Creating account...",
    });

    expect(pending).toBeDisabled();

    expect(
      screen.getByLabelText("Email address")
    ).toBeDisabled();

    await user.click(pending);

    expect(fetchMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveRequest(mockResponse(201));
    });

    expect(
      await screen.findByRole("heading", {
        name: "Account created!",
      })
    ).toBeVisible();
  });

  test("allows correcting mismatched passwords and resubmitting", async () => {
    const user = userEvent.setup();

    fetchMock.mockResolvedValueOnce(mockResponse(201));

    renderSignup();

    await fillSignup(user, {
      confirmPassword: "Different123",
    });

    await user.click(submit());

    expect(
      await screen.findByRole("alert")
    ).toHaveTextContent(
      "Your passwords do not match."
    );

    expect(fetchMock).not.toHaveBeenCalled();

    const confirmation = screen.getByLabelText(
      "Confirm password",
      { exact: true }
    );

    await user.clear(confirmation);

    await user.type(
      confirmation,
      validDetails.password
    );

    await user.click(submit());

    expect(
      await screen.findByRole("heading", {
        name: "Account created!",
      })
    ).toBeVisible();

    expect(
      screen.queryByRole("alert")
    ).not.toBeInTheDocument();

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
