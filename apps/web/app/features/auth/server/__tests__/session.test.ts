import { beforeEach, describe, expect, it, vi } from "vitest";

process.env.SESSION_SECRET = "test-session-secret";

const stored = {
  id: "u1",
  firstname: "A",
  lastname: "B",
  email: "a@b.com",
  password: "$2a$10$first",
};

vi.mock("../queries.server", () => {
  return {
    getUser: vi.fn(async (id: string) => {
      return id === stored.id
        ? { ...stored, created_at: new Date(), updated_at: new Date() }
        : null;
    }),
  };
});

const { commitSession, getCurrentUser, getSession, userSessionCookie } =
  await import("../session.server");

function requestWith(setCookie: string) {
  return new Request("https://aurora.test/", {
    headers: { Cookie: setCookie.split(";")[0] },
  });
}

describe("session revocation", () => {
  beforeEach(() => {
    stored.password = "$2a$10$first";
  });

  it("accepts a session issued for the current password", async () => {
    const cookie = await userSessionCookie(stored);

    await expect(getCurrentUser(requestWith(cookie))).resolves.toMatchObject({ id: "u1" });
  });

  it("refuses every earlier session once the password changes", async () => {
    const cookie = await userSessionCookie(stored);

    stored.password = "$2a$10$second";

    await expect(getCurrentUser(requestWith(cookie))).resolves.toBeNull();
    await expect(
      getCurrentUser(requestWith(await userSessionCookie(stored))),
    ).resolves.toMatchObject({ id: "u1" });
  });

  it("refuses a session that carries no stamp", async () => {
    const session = await getSession();

    session.set("userId", "u1");

    await expect(getCurrentUser(requestWith(await commitSession(session)))).resolves.toBeNull();
  });
});
