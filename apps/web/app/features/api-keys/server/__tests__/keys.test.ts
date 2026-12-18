import { beforeEach, describe, expect, it, vi } from "vitest";

vi.stubEnv("DATABASE_URL", "postgres://stub@localhost/stub");

const userForKey = vi.fn<(key: string) => Promise<string | null>>();
const getWebsite = vi.fn();

vi.mock("../keys.server", async (original) => {
  return {
    ...(await original<typeof import("../keys.server")>()),
    userForKey,
  };
});
vi.mock("~/features/sites/server/queries.server", () => {
  return { getWebsite };
});
vi.mock("~/features/sites/server/members.server", () => {
  return {
    roleOn: (uid: string, website: { user_id: string }) => {
      return Promise.resolve(website.user_id === uid ? "owner" : null);
    },
  };
});

const { hashKey, mintKey } = await import("../keys.server");
const { requireApiUser, requireApiWebsite } = await import("../auth.server");

const asked = (authorization?: string) => {
  return new Request("http://localhost/api/v2/sites", {
    headers: authorization ? { authorization } : {},
  });
};

async function statusOf(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return (error as Response).status;
  }

  return 200;
}

beforeEach(() => {
  userForKey.mockReset();
  getWebsite.mockReset();
});

describe("mintKey", () => {
  it("makes long, prefixed, url-safe keys that never repeat", () => {
    const keys = new Set(Array.from({ length: 50 }, mintKey));

    expect(keys.size).toBe(50);

    for (const key of keys) {
      expect(key).toMatch(/^aur_[\w-]{43}$/);
    }
  });
});

describe("hashKey", () => {
  it("stores a sha-256 digest, not the key", () => {
    expect(hashKey("aur_abc")).toMatch(/^[0-9a-f]{64}$/);
    expect(hashKey("aur_abc")).toBe(hashKey("aur_abc"));
    expect(hashKey("aur_abc")).not.toBe(hashKey("aur_abd"));
  });
});

describe("requireApiUser", () => {
  it("answers 401 without a bearer key", async () => {
    expect(await statusOf(requireApiUser(asked()))).toBe(401);
    expect(await statusOf(requireApiUser(asked("Basic abc")))).toBe(401);
    expect(userForKey).not.toHaveBeenCalled();
  });

  it("answers 401 for a key nobody owns", async () => {
    userForKey.mockResolvedValue(null);

    expect(await statusOf(requireApiUser(asked("Bearer aur_nope")))).toBe(401);
  });

  it("returns the owner of a valid key", async () => {
    userForKey.mockResolvedValue("u1");

    await expect(requireApiUser(asked("bearer aur_ok"))).resolves.toBe("u1");
    expect(userForKey).toHaveBeenCalledWith("aur_ok");
  });
});

describe("requireApiWebsite", () => {
  it("hides sites the key's owner does not own", async () => {
    getWebsite.mockResolvedValue({ id: "w1", user_id: "someone-else" });

    expect(await statusOf(requireApiWebsite("u1", "w1"))).toBe(404);
  });

  it("returns an owned site", async () => {
    getWebsite.mockResolvedValue({ id: "w1", user_id: "u1" });

    await expect(requireApiWebsite("u1", "w1")).resolves.toMatchObject({ id: "w1" });
  });
});
