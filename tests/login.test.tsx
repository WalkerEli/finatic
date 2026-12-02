import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Login from "../app/login/page";
import NotificationCenter from "@/app/components/notifications-center";

function renderLogin() {
  return render(
    <>
      <NotificationCenter />
      <Login />
    </>
  );
}

function mockResponse(status: number, body = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

async function fillLogin(
  user: ReturnType<typeof userEvent.setup>,
  email = "test@example.com",
  password = "Finatic123"
) {
  await user.type(
    screen.getByLabelText("Email address"),
    email
  );

  await user.type(
    screen.getByLabelText("Password", { exact: true }),
    password
  );
}

const submit = () =>
  screen.getByRole("button", {
    name: /^Sign in$/,
  });

beforeEach(() => {
  jest.clearAllMocks();
  globalThis.fetch = jest.fn();
  sessionStorage.clear();
  window.history.replaceState(null, "", "/login");
});

describe("Login Page", () => {
  test("renders the login form", () => {
    renderLogin();

    expect(
      screen.getByRole("heading", {
        name: "Sign in to Finatic",
      })
    ).toBeInTheDocument();

    expect(
      screen.getByLabelText("Email address")
    ).toBeInTheDocument();

    expect(
      screen.getByLabelText("Password", { exact: true })
    ).toBeInTheDocument();

    expect(submit()).toBeEnabled();
  });

  test("prevents submission when credentials are missing", async () => {
    const user = userEvent.setup();

    renderLogin();

    await user.click(submit());

    expect(
      screen.getByLabelText("Email address")
    ).toBeInvalid();

    expect(
      screen.getByLabelText("Password", { exact: true })
    ).toBeInvalid();

    expect(fetch).not.toHaveBeenCalled();
  });

  test("rejects invalid email addresses", async () => {
    const user = userEvent.setup();

    renderLogin();

    await fillLogin(user, "invalid-email");
    await user.click(submit());

    expect(
      screen.getByLabelText("Email address")
    ).toBeInvalid();

    expect(fetch).not.toHaveBeenCalled();
  });

  test("toggles password visibility", async () => {
    const user = userEvent.setup();

    renderLogin();

    const password = screen.getByLabelText("Password", {
      exact: true,
    });

    await user.type(password, "Finatic123");

    expect(password).toHaveAttribute("type", "password");

    await user.click(
      screen.getByRole("button", {
        name: "Show password",
      })
    );

    expect(password).toHaveAttribute("type", "text");
    expect(password).toHaveValue("Finatic123");

    await user.click(
      screen.getByRole("button", {
        name: "Hide password",
      })
    );

    expect(password).toHaveAttribute("type", "password");
    expect(password).toHaveValue("Finatic123");
  });

  test("handles successful authentication and displays a notification", async () => {
    const user = userEvent.setup();

    window.history.replaceState(null, "", "/");

    jest.mocked(fetch).mockResolvedValueOnce(
      mockResponse(200)
    );

    const { unmount } = renderLogin();

    await fillLogin(user);
    await user.click(submit());

    expect(fetch).toHaveBeenCalledWith(
      "/api/auth/login",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          email: "test@example.com",
          password: "Finatic123",
        }),
      })
    );

    await waitFor(() => {
      expect(sessionStorage.getItem("finatic:flash")).toBe(
        "You have successfully signed in to Finatic."
      );
    });

    await waitFor(() => {
      expect(submit()).toBeEnabled();
    });

    expect(
      screen.queryByRole("alert")
    ).not.toBeInTheDocument();

    unmount();

    render(<NotificationCenter />);

    expect(
      await screen.findByText(
        "You have successfully signed in to Finatic."
      )
    ).toBeVisible();

    expect(
      sessionStorage.getItem("finatic:flash")
    ).toBeNull();
  });

  test.each([
    {
      status: 401,
      body: {},
      message: "Incorrect email or password. Please try again.",
    },
    {
      status: 404,
      body: {},
      message: "The login API has not been connected yet.",
    },
    {
      status: 500,
      body: {},
      message: "Unable to sign in right now. Please try again.",
    },
    {
      status: 403,
      body: {
        message: "Your account has been temporarily locked.",
      },
      message: "Your account has been temporarily locked.",
    },
  ])(
    "handles login API error $status",
    async ({ status, body, message }) => {
      const user = userEvent.setup();

      jest.mocked(fetch).mockResolvedValueOnce(
        mockResponse(status, body)
      );

      renderLogin();

      await fillLogin(user);
      await user.click(submit());

      expect(
        await screen.findByRole("alert")
      ).toHaveTextContent(message);

      expect(
        screen.getByLabelText("Email address")
      ).toHaveValue("test@example.com");

      expect(
        screen.getByLabelText("Password", { exact: true })
      ).toHaveValue("Finatic123");

      expect(
        sessionStorage.getItem("finatic:flash")
      ).toBeNull();

      await waitFor(() => {
        expect(submit()).toBeEnabled();
      });
    }
  );

  test("handles network failure", async () => {
    const user = userEvent.setup();

    jest.mocked(fetch).mockRejectedValueOnce(
      new Error("Failed to fetch")
    );

    renderLogin();

    await fillLogin(user);
    await user.click(submit());

    expect(
      await screen.findByRole("alert")
    ).toHaveTextContent("Failed to fetch");

    expect(submit()).toBeEnabled();

    expect(
      sessionStorage.getItem("finatic:flash")
    ).toBeNull();
  });

  test("disables form inputs during authentication", async () => {
    const user = userEvent.setup();

    let resolveRequest!: (response: Response) => void;

    jest.mocked(fetch).mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        resolveRequest = resolve;
      })
    );

    renderLogin();

    await fillLogin(user);
    await user.click(submit());

    const pendingButton = screen.getByRole("button", {
      name: "Signing in...",
    });

    expect(pendingButton).toBeDisabled();

    expect(
      screen.getByLabelText("Email address")
    ).toBeDisabled();

    expect(
      screen.getByLabelText("Password", { exact: true })
    ).toBeDisabled();

    await user.click(pendingButton);

    expect(fetch).toHaveBeenCalledTimes(1);

    resolveRequest(mockResponse(401));

    expect(
      await screen.findByRole("alert")
    ).toBeVisible();

    await waitFor(() => {
      expect(submit()).toBeEnabled();
    });
  });

  test("allows authentication notifications to be dismissed", async () => {
    const user = userEvent.setup();

    jest.mocked(fetch).mockResolvedValueOnce(
      mockResponse(401)
    );

    renderLogin();

    await fillLogin(user);
    await user.click(submit());

    expect(
      await screen.findByRole("alert")
    ).toBeVisible();

    await user.click(
      screen.getByRole("button", {
        name: "Dismiss notification",
      })
    );

    expect(
      screen.queryByRole("alert")
    ).not.toBeInTheDocument();
  });
});