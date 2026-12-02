
import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Children, isValidElement, type ReactNode } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { verifySession } from "../lib/auth";
import { withDb } from "../lib/db";
import ProfilePage from "../app/profile/page";

jest.mock("next/headers", () => ({
  cookies: jest.fn(),
}));

jest.mock("next/navigation", () => ({
  redirect: jest.fn(),
}));

jest.mock("next/cache", () => ({
  revalidatePath: jest.fn(),
}));

jest.mock("@/lib/auth", () => ({
  COOKIE_NAME: "auth_token",
  verifySession: jest.fn(),
}));

jest.mock("@/lib/db", () => ({
  withDb: jest.fn(),
}));

jest.mock("@/app/components/connected-accounts", () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock("@/app/components/profile-notifications", () => ({
  __esModule: true,
  default: () => null,
}));

const dbMock = {
  get: jest.fn(),
  run: jest.fn(),
};

const session = {
  userId: 42,
  email: "test@example.com",
  demo: false,
};

const profileRecord = {
  Username: "janetester",
  Email: "test@example.com",
  CreatedAt: "2026-01-15 12:00:00",
  FirstName: "Jane",
  LastName: "Tester",
  PhoneNumber: "555-123-4567",
  Currency: "USD",
};

type ProfileAction = (formData: FormData) => Promise<void>;

function findProfileAction(
  node: ReactNode
): ProfileAction | undefined {
  if (
    !isValidElement<{
      action?: unknown;
      children?: ReactNode;
    }>(node)
  ) {
    return undefined;
  }

  if (
    node.type === "form" &&
    typeof node.props.action === "function"
  ) {
    return node.props.action as ProfileAction;
  }

  for (const child of Children.toArray(node.props.children)) {
    const action = findProfileAction(child);

    if (action) return action;
  }

  return undefined;
}

function loadProfile() {
  return ProfilePage({
    searchParams: Promise.resolve({}),
  });
}

async function renderProfile() {
  const page = await loadProfile();
  const action = findProfileAction(page);

  if (!action) {
    throw new Error("Profile form action was not found.");
  }

  render(page);

  return action;
}

function profileFormData(
  overrides: Record<string, string> = {}
) {
  const formData = new FormData();

  const values = {
    firstName: "Updated",
    lastName: "Tester",
    phoneNumber: "555-987-6543",
    currency: "EUR",
    ...overrides,
  };

  for (const [key, value] of Object.entries(values)) {
    formData.set(key, value);
  }

  return formData;
}

const save = () =>
  screen.getByRole("button", {
    name: "Save Changes",
  });

beforeEach(() => {
  jest.resetAllMocks();

  jest.mocked(cookies).mockResolvedValue({
    get: jest.fn().mockReturnValue({
      name: "auth_token",
      value: "test-token",
    }),
  } as unknown as Awaited<ReturnType<typeof cookies>>);

  jest.mocked(redirect).mockImplementation((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  });

  jest.mocked(verifySession).mockReturnValue(session);

  dbMock.get.mockResolvedValue(profileRecord);
  dbMock.run.mockResolvedValue({ changes: 1 });

  (withDb as jest.Mock).mockImplementation(
    async (callback: (db: typeof dbMock) => unknown) =>
      callback(dbMock)
  );
});

describe("Profile page", () => {
  test("redirects unauthenticated users to login", async () => {
    jest.mocked(verifySession).mockReturnValue(null);

    await expect(loadProfile()).rejects.toThrow(
      "NEXT_REDIRECT:/login"
    );

    expect(redirect).toHaveBeenCalledWith("/login");
    expect(withDb).not.toHaveBeenCalled();
  });

  test("displays the authenticated user's saved profile", async () => {
    await renderProfile();

    expect(verifySession).toHaveBeenCalledWith("test-token");

    expect(dbMock.get).toHaveBeenCalledWith(
      expect.stringContaining("WHERE u.UserID = ?"),
      [42]
    );

    expect(
      screen.getByRole("heading", {
        name: "Account Settings",
      })
    ).toBeVisible();

    expect(
      screen.getByRole("heading", {
        name: "Jane Tester",
      })
    ).toBeVisible();

    expect(
      screen.getByText("JT", {
        exact: true,
      })
    ).toBeVisible();

    expect(
      screen.getByText("janetester", {
        exact: true,
      })
    ).toBeVisible();

    expect(
      screen.getAllByText("test@example.com", {
        exact: true,
      })
    ).toHaveLength(2);

    expect(
      screen.getByText("January 15, 2026")
    ).toBeVisible();

    expect(
      screen.getByLabelText("First Name")
    ).toHaveValue("Jane");

    expect(
      screen.getByLabelText("Last Name")
    ).toHaveValue("Tester");

    expect(
      screen.getByLabelText("Phone Number")
    ).toHaveValue("555-123-4567");

    expect(
      screen.getByLabelText("Preferred Currency")
    ).toHaveValue("USD");

    expect(save()).toBeEnabled();
  });

  test("shows account unavailable when the user record cannot be found", async () => {
    dbMock.get.mockResolvedValueOnce(undefined);

    render(await loadProfile());

    expect(
      screen.getByRole("heading", {
        name: "Account unavailable",
      })
    ).toBeVisible();

    expect(
      screen.queryByRole("button", {
        name: "Save Changes",
      })
    ).not.toBeInTheDocument();
  });

  test("disables profile editing for demo users", async () => {
    jest.mocked(verifySession).mockReturnValue({
      ...session,
      demo: true,
    });

    await renderProfile();

    expect(
      screen.getByRole("heading", {
        name: "Demo User",
      })
    ).toBeVisible();

    expect(
      screen.getByText("Development Demo", {
        exact: true,
      })
    ).toBeVisible();

    expect(
      screen.getByLabelText("First Name")
    ).toBeDisabled();

    expect(
      screen.getByLabelText("Last Name")
    ).toBeDisabled();

    expect(
      screen.getByLabelText("Phone Number")
    ).toBeDisabled();

    expect(
      screen.getByLabelText("Preferred Currency")
    ).toBeDisabled();

    expect(save()).toBeDisabled();
    expect(withDb).not.toHaveBeenCalled();
  });

  test("defaults unsupported or missing currency preferences to USD", async () => {
    dbMock.get.mockResolvedValueOnce({
      ...profileRecord,
      Currency: "INVALID",
    });

    await renderProfile();

    expect(
      screen.getByLabelText("Preferred Currency")
    ).toHaveValue("USD");
  });

  test("handles missing optional profile information", async () => {
    dbMock.get.mockResolvedValueOnce({
      ...profileRecord,
      FirstName: null,
      LastName: null,
      PhoneNumber: null,
      Currency: null,
      CreatedAt: "",
    });

    await renderProfile();

    expect(
      screen.getByRole("heading", {
        name: "Finatic User",
      })
    ).toBeVisible();

    expect(
      screen.getByLabelText("First Name")
    ).toHaveValue("");

    expect(
      screen.getByLabelText("Last Name")
    ).toHaveValue("");

    expect(
      screen.getByLabelText("Phone Number")
    ).toHaveValue("");

    expect(
      screen.getByLabelText("Preferred Currency")
    ).toHaveValue("USD");

    expect(
      screen.getByText("Not available", {
        exact: true,
      })
    ).toBeVisible();
  });
});

describe("Profile update server action", () => {
  test("saves edited form values for the authenticated user", async () => {
    const user = userEvent.setup();
    const action = await renderProfile();

    const firstName = screen.getByLabelText("First Name");
    const lastName = screen.getByLabelText("Last Name");
    const phone = screen.getByLabelText("Phone Number");

    await user.clear(firstName);
    await user.type(firstName, " Updated ");

    await user.clear(lastName);
    await user.type(lastName, " Tester ");

    await user.clear(phone);
    await user.type(phone, "555-987-6543");

    await user.selectOptions(
      screen.getByLabelText("Preferred Currency"),
      "EUR"
    );

    const form = save().closest("form");

    if (!form) {
      throw new Error("Profile form was not found.");
    }

    const formData = new FormData(form);

    await expect(action(formData)).rejects.toThrow(
      "NEXT_REDIRECT:/profile?saved=1"
    );

    expect(dbMock.run).toHaveBeenCalledTimes(1);

    expect(dbMock.run).toHaveBeenCalledWith(
      expect.stringContaining("ON CONFLICT(UserID)"),
      [
        42,
        "Updated",
        "Tester",
        "555-987-6543",
        "EUR",
      ]
    );

    expect(revalidatePath).toHaveBeenCalledWith("/profile");

    expect(redirect).toHaveBeenCalledWith(
      "/profile?saved=1"
    );
  });

  test.each(["USD", "CAD", "EUR", "GBP"])(
    "accepts the supported currency %s",
    async (currency) => {
      const action = await renderProfile();

      await expect(
        action(profileFormData({ currency }))
      ).rejects.toThrow("NEXT_REDIRECT:/profile?saved=1");

      expect(dbMock.run).toHaveBeenCalledWith(
        expect.any(String),
        [
          42,
          "Updated",
          "Tester",
          "555-987-6543",
          currency,
        ]
      );
    }
  );

  test("stores an empty optional phone number as null", async () => {
    const action = await renderProfile();

    await expect(
      action(
        profileFormData({
          phoneNumber: "   ",
        })
      )
    ).rejects.toThrow("NEXT_REDIRECT:/profile?saved=1");

    expect(dbMock.run).toHaveBeenCalledWith(
      expect.any(String),
      [42, "Updated", "Tester", null, "EUR"]
    );
  });

  test.each([
    ["empty first name", "firstName", ""],
    ["whitespace-only first name", "firstName", "   "],
    ["empty last name", "lastName", ""],
    [
      "first name exceeding 80 characters",
      "firstName",
      "a".repeat(81),
    ],
    [
      "last name exceeding 80 characters",
      "lastName",
      "a".repeat(81),
    ],
    [
      "invalid phone number",
      "phoneNumber",
      "invalid-phone",
    ],
    [
      "phone number exceeding 25 characters",
      "phoneNumber",
      "1".repeat(26),
    ],
    ["unsupported currency", "currency", "JPY"],
  ])(
    "rejects %s without saving",
    async (_, field, value) => {
      const action = await renderProfile();

      await expect(
        action(
          profileFormData({
            [field]: value,
          })
        )
      ).rejects.toThrow(
        "NEXT_REDIRECT:/profile?error=invalid"
      );

      expect(dbMock.run).not.toHaveBeenCalled();
      expect(revalidatePath).not.toHaveBeenCalled();

      expect(redirect).toHaveBeenCalledWith(
        "/profile?error=invalid"
      );
    }
  );

  test("rejects missing form data", async () => {
    const action = await renderProfile();

    await expect(action(new FormData())).rejects.toThrow(
      "NEXT_REDIRECT:/profile?error=invalid"
    );

    expect(dbMock.run).not.toHaveBeenCalled();
  });

  test("rejects updates when the session expires", async () => {
    const action = await renderProfile();

    jest.mocked(verifySession).mockReturnValue(null);

    await expect(action(profileFormData())).rejects.toThrow(
      "NEXT_REDIRECT:/login"
    );

    expect(dbMock.run).not.toHaveBeenCalled();
  });

  test("rejects updates made by a demo user", async () => {
    jest.mocked(verifySession).mockReturnValue({
      ...session,
      demo: true,
    });

    const action = await renderProfile();

    await expect(action(profileFormData())).rejects.toThrow(
      "NEXT_REDIRECT:/profile?error=demo"
    );

    expect(dbMock.run).not.toHaveBeenCalled();
  });

  test("redirects to the save error when the database write fails", async () => {
    const action = await renderProfile();

    dbMock.run.mockRejectedValueOnce(
      new Error("Database unavailable")
    );

    await expect(action(profileFormData())).rejects.toThrow(
      "NEXT_REDIRECT:/profile?error=save"
    );

    expect(dbMock.run).toHaveBeenCalledTimes(1);
    expect(revalidatePath).not.toHaveBeenCalled();

    expect(redirect).toHaveBeenCalledWith(
      "/profile?error=save"
    );
  });
});
