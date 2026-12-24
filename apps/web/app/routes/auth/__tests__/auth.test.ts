import { beforeEach, describe, expect, it, vi } from "vitest";

// These route modules import the database and session layers at module scope;
// most of what follows covers their form schemas, so both are stubbed.
vi.mock("~/features/auth/server/queries.server", () => {
  return {
    createUser: vi.fn(),
    getUser: vi.fn(),
    getUserByEmail: vi.fn(),
    updateUser: vi.fn(),
  };
});

vi.mock("~/features/auth/server/session.server", () => {
  return {
    createUserSession: vi.fn(),
    getCurrentUser: vi.fn(),
    requireUser: vi.fn(),
    userSessionCookie: vi.fn(),
  };
});

// Stubbed for the same reason, and so a test can close sign-up.
vi.mock("~/features/auth/server/registration.server", () => {
  return { maySignUp: vi.fn() };
});

vi.mock("~/features/sites/server/members.server", () => {
  return { inviteIsLive: vi.fn() };
});

const { signInSchema, action: signinAction } = await import("../signin");
const { signupSchema, action: signupAction } = await import("../signup");

// The account action asks these before it reaches the profile fields.
vi.mock("~/features/auth/server/two-factor-actions.server", () => {
  return {
    twoFactorAction: vi.fn(async () => {
      return null;
    }),
  };
});

const { accountSchema, action: accountAction } = await import("~/routes/app/account");

const { createUser, getUser, getUserByEmail, updateUser } =
  await import("~/features/auth/server/queries.server");

const { maySignUp } = await import("~/features/auth/server/registration.server");
const { requireUser } = await import("~/features/auth/server/session.server");
const { hash } = await import("~/features/auth/server/hash.server");
const { websiteSchema } = await import("~/features/sites/ui/website-form");
const { authLimiter } = await import("~/features/auth/server/attempts.server");

beforeEach(() => {
  authLimiter.reset();
});

describe("signInSchema", () => {
  it("accepts a well formed credential pair", () => {
    expect(signInSchema.safeParse({ email: "a@b.com", password: "hunter22" }).success).toBe(true);
  });

  it.each([
    { email: "nope", password: "hunter22" },
    { email: "a@b.com", password: "" },
  ])("rejects %o", (input) => {
    expect(signInSchema.safeParse(input).success).toBe(false);
  });
});

describe("signupSchema", () => {
  const valid = {
    firstname: "Renato",
    lastname: "Pozzi",
    email: "a@b.com",
    password: "supersecret1",
  };

  it("accepts a complete payload", () => {
    expect(signupSchema.safeParse(valid).success).toBe(true);
  });

  it("requires at least 8 characters of password", () => {
    expect(signupSchema.safeParse({ ...valid, password: "short" }).success).toBe(false);
  });

  /**
   * Registration is open now, so two people can register the same address in
   * different capitalisations. Postgres compares text exactly, and the unique
   * index would hold both — one of them signing in with the address as they
   * think of it then reads as a wrong password. The lowercase has to happen
   * before the insert, which is here.
   */
  it("stores the address lowercased and trimmed", () => {
    const parsed = signupSchema.parse({ ...valid, email: "  Me@Example.COM " });

    expect(parsed.email).toBe("me@example.com");
  });
});

function signupForm(fields: Record<string, string>) {
  return {
    request: new Request("https://aurora.test/signup", {
      method: "POST",
      body: new URLSearchParams(fields),
    }),
    params: {},
    context: {},
  } as unknown as Parameters<typeof signupAction>[0];
}

/**
 * The two answers that only became reachable when /setup turned into an open
 * /signup: until then exactly one account was ever created per instance, so a
 * second person taking an address was not a case the route could meet.
 */
describe("POST /signup", () => {
  const valid = {
    firstname: "Renato",
    lastname: "Pozzi",
    email: "taken@example.com",
    password: "supersecret1",
    confirmPassword: "supersecret1",
  };

  beforeEach(() => {
    vi.mocked(getUserByEmail).mockReset();
    vi.mocked(getUserByEmail).mockResolvedValue(null);
    vi.mocked(createUser).mockReset();
    vi.mocked(maySignUp).mockReset();
    vi.mocked(maySignUp).mockResolvedValue(true);
  });

  /**
   * The page hides its form when sign-up is closed, which stops nobody who
   * posts without it. The action has to refuse on its own account.
   */
  it("creates nothing when sign-up is closed, whatever the form says", async () => {
    vi.mocked(maySignUp).mockResolvedValue(false);

    const answer = await signupAction(signupForm({ ...valid, redirectTo: "/invite/spent" }));

    expect(answer).toEqual({ error: expect.stringContaining("Sign-up is closed") });
    expect(maySignUp).toHaveBeenCalledWith("/invite/spent", expect.any(Function));
    expect(createUser).not.toHaveBeenCalled();
  });

  it("refuses an address that is already registered", async () => {
    vi.mocked(getUserByEmail).mockResolvedValue({ id: "u1" } as never);

    await expect(signupAction(signupForm(valid))).resolves.toEqual({
      error: "An account with that email already exists.",
    });
    expect(createUser).not.toHaveBeenCalled();
  });

  it("answers a lost race the same way, off the constraint", async () => {
    // Both requests read "no such row" before either inserted; the unique index
    // is the only thing that sees the second one.
    vi.mocked(createUser).mockRejectedValue(
      Object.assign(new Error("insert failed"), {
        cause: { code: "23505" },
      }),
    );

    await expect(signupAction(signupForm(valid))).resolves.toEqual({
      error: "An account with that email already exists.",
    });
  });

  it("lets anything else through as a 500 rather than a form error", async () => {
    vi.mocked(createUser).mockRejectedValue(new Error("connection reset"));

    await expect(signupAction(signupForm(valid))).rejects.toThrow("connection reset");
  });

  it("checks the address it will insert, not the one that was typed", async () => {
    vi.mocked(createUser).mockResolvedValue({ id: "u1" } as never);

    await signupAction(signupForm({ ...valid, email: "  Taken@Example.COM " }));

    expect(getUserByEmail).toHaveBeenCalledWith("taken@example.com");
    expect(createUser).toHaveBeenCalledWith(
      expect.objectContaining({ email: "taken@example.com" }),
    );
  });

  it("rejects a mistyped confirmation before touching the database", async () => {
    await expect(
      signupAction(signupForm({ ...valid, confirmPassword: "supersecret2" })),
    ).resolves.toEqual({ error: "Passwords do not match." });
    expect(getUserByEmail).not.toHaveBeenCalled();
  });
});

describe("accountSchema", () => {
  const base = { firstname: "A", lastname: "B", email: "a@b.com" };

  it("treats a blank password as 'keep the current one'", () => {
    expect(accountSchema.safeParse({ ...base, password: "" }).success).toBe(true);
  });

  it("still enforces the minimum when a password is supplied", () => {
    expect(accountSchema.safeParse({ ...base, password: "abc" }).success).toBe(false);
  });
});

describe("websiteSchema", () => {
  it("requires name, url and an explicit visibility", () => {
    expect(
      websiteSchema.safeParse({
        name: "Blog",
        url: "https://example.com",
        is_public: false,
      }).success,
    ).toBe(true);

    expect(websiteSchema.safeParse({ name: "", url: "x", is_public: true }).success).toBe(false);
  });
});

function signinForm(ip: string) {
  return {
    request: new Request("https://aurora.test/signin", {
      method: "POST",
      headers: { "x-real-ip": ip },
      body: new URLSearchParams({ email: "a@b.com", password: "wrong-password" }),
    }),
    params: {},
    context: {},
  } as unknown as Parameters<typeof signinAction>[0];
}

/** Password guessing has to cost something, and bcrypt should not be the only cost. */
describe("POST /signin attempt limit", () => {
  beforeEach(() => {
    vi.mocked(getUserByEmail).mockReset().mockResolvedValue(null);
  });

  it("answers 429 once one client has used its attempts", async () => {
    for (let i = 0; i < 10; i++) {
      await expect(signinAction(signinForm("203.0.113.7"))).resolves.toEqual({
        error: "Invalid email or password.",
      });
    }

    const limited = (await signinAction(signinForm("203.0.113.7"))) as unknown as {
      init: { status: number };
    };

    expect(limited.init.status).toBe(429);
    expect(getUserByEmail).toHaveBeenCalledTimes(10);
  });

  it("keeps each client's attempts separate", async () => {
    for (let i = 0; i < 10; i++) {
      await signinAction(signinForm("203.0.113.7"));
    }

    await expect(signinAction(signinForm("198.51.100.4"))).resolves.toEqual({
      error: "Invalid email or password.",
    });
  });
});

function accountForm(fields: Record<string, string>) {
  return {
    request: new Request("https://aurora.test/account", {
      method: "POST",
      body: new URLSearchParams(fields),
    }),
    params: {},
    context: {},
  } as unknown as Parameters<typeof accountAction>[0];
}

/** A session alone must not be enough to take the account over for good. */
describe("POST /account", () => {
  const signedIn = { id: "u1", firstname: "A", lastname: "B", email: "me@example.com" };
  const profile = { firstname: "A", lastname: "B", email: "me@example.com" };
  const wrong = "Enter your current password to change your email or password.";

  beforeEach(() => {
    vi.mocked(requireUser)
      .mockReset()
      .mockResolvedValue(signedIn as never);
    vi.mocked(getUser)
      .mockReset()
      .mockResolvedValue({ ...signedIn, password: hash("current-pass")! } as never);
    vi.mocked(updateUser)
      .mockReset()
      .mockResolvedValue({} as never);
  });

  it("saves a name change without the current password", async () => {
    await expect(accountAction(accountForm({ ...profile, firstname: "Z" }))).resolves.toEqual({
      ok: true,
    });
    expect(updateUser).toHaveBeenCalledOnce();
  });

  it.each([
    ["an email change", { ...profile, email: "thief@example.com" }],
    ["a password change", { ...profile, password: "new-pass-1", confirmPassword: "new-pass-1" }],
  ])("refuses %s without the current password", async (_, fields) => {
    await expect(accountAction(accountForm(fields))).resolves.toEqual({ error: wrong });
    await expect(
      accountAction(accountForm({ ...fields, currentPassword: "not-it" })),
    ).resolves.toEqual({ error: wrong });
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("changes the email with the current password", async () => {
    await expect(
      accountAction(
        accountForm({ ...profile, email: "new@example.com", currentPassword: "current-pass" }),
      ),
    ).resolves.toEqual({ ok: true });
    expect(updateUser).toHaveBeenCalledWith(
      "u1",
      expect.objectContaining({ email: "new@example.com" }),
    );
  });
});
