import { beforeEach, describe, expect, it, vi } from "vitest";
import { canAct, isMemberRole } from "~/features/sites/shared/roles";
import type { Website } from "~/platform/db/schema";

vi.stubEnv("DATABASE_URL", "postgres://stub@localhost/stub");

const queries = vi.hoisted(() => {
  return {
    countMembers: vi.fn(() => {
      return Promise.resolve(0);
    }),
    createInvite: vi.fn(() => {
      return Promise.resolve("tok");
    }),
    getTeam: vi.fn(() => {
      return Promise.resolve({
        owner: undefined,
        members: [{ id: "m1", user_id: "u2" }],
        invites: [],
      });
    }),
    removeMember: vi.fn(),
    revokeInvite: vi.fn(),
    setMemberRole: vi.fn(),
    transferWebsite: vi.fn(() => {
      return Promise.resolve(true);
    }),
    MAX_MEMBERS: 50,
  };
});

vi.mock("../members.server", () => {
  return queries;
});

const { teamAction } = await import("../member-actions.server");

const website = { id: "w1", user_id: "u1" } as Website;

const post = (fields: Record<string, string>, as: { role: "owner" | "admin"; uid: string }) => {
  const formData = new FormData();

  for (const [key, value] of Object.entries(fields)) {
    formData.set(key, value);
  }

  return teamAction({ website, origin: "https://a.dev", formData, ...as });
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("roles", () => {
  it("ranks owner over admin over viewer", () => {
    expect(canAct("owner", "admin")).toBe(true);
    expect(canAct("admin", "admin")).toBe(true);
    expect(canAct("viewer", "admin")).toBe(false);
    expect(canAct("admin", "owner")).toBe(false);
    expect(canAct(null, "viewer")).toBe(false);
  });

  it("accepts only the two member roles from a form", () => {
    expect(isMemberRole("viewer")).toBe(true);
    expect(isMemberRole("admin")).toBe(true);
    expect(isMemberRole("owner")).toBe(false);
    expect(isMemberRole(null)).toBe(false);
  });
});

describe("teamAction", () => {
  const admin = { role: "admin" as const, uid: "u2" };
  const owner = { role: "owner" as const, uid: "u1" };

  it("leaves intents that are not about members to the route", async () => {
    await expect(post({ intent: "create-funnel" }, admin)).resolves.toBeNull();
  });

  it("answers a new invite with its link, once", async () => {
    await expect(
      post({ intent: "create-invite", label: "Ada", role: "viewer" }, admin),
    ).resolves.toEqual({ invite: "https://a.dev/invite/tok" });
    expect(queries.createInvite).toHaveBeenCalledWith("w1", "Ada", "viewer");
  });

  it("never invites anyone as owner", async () => {
    await expect(
      post({ intent: "create-invite", label: "Ada", role: "owner" }, admin),
    ).resolves.toEqual({ error: "Pick a role." });
    await expect(post({ intent: "set-role", member: "m1", role: "owner" }, admin)).resolves.toEqual(
      { error: "Pick a role." },
    );
    expect(queries.createInvite).not.toHaveBeenCalled();
    expect(queries.setMemberRole).not.toHaveBeenCalled();
  });

  it("stops at the member limit", async () => {
    queries.countMembers.mockResolvedValueOnce(50);

    await expect(
      post({ intent: "create-invite", label: "Ada", role: "viewer" }, admin),
    ).resolves.toMatchObject({ error: expect.stringContaining("at most 50") });
  });

  it("lets only the owner transfer the site", async () => {
    const refused = await post({ intent: "transfer", member: "m1" }, admin).catch(
      (error: Response) => {
        return error.status;
      },
    );

    expect(refused).toBe(403);
    expect(queries.transferWebsite).not.toHaveBeenCalled();

    await expect(post({ intent: "transfer", member: "m1" }, owner)).resolves.toEqual({ ok: true });
    expect(queries.transferWebsite).toHaveBeenCalledWith("w1", "u1", "m1");
  });

  it("sends a member who removes themselves away from the settings", async () => {
    const left = await post({ intent: "remove-member", member: "m1" }, admin);

    expect(left).toBeInstanceOf(Response);
    expect((left as Response).headers.get("location")).toBe("/");

    await expect(post({ intent: "remove-member", member: "m1" }, owner)).resolves.toEqual({
      ok: true,
    });
  });
});
