import { afterEach, describe, expect, it, vi } from "vitest";

let existingUsers: { id: string }[] = [];

vi.mock("~/platform/db/client.server", () => {
  return {
    db: {
      select: () => {
        return {
          from: () => {
            return {
              limit: () => {
                return Promise.resolve(existingUsers);
              },
            };
          },
        };
      },
    },
  };
});

const { maySignUp, signupIsDisabled } = await import("../registration.server");

const live = vi.fn<(token: string) => Promise<boolean>>();

afterEach(() => {
  vi.unstubAllEnvs();
  live.mockReset();
  existingUsers = [];
});

describe("signupIsDisabled", () => {
  it.each(["true", "TRUE", "1", "yes", "on", " true "])("reads %o as closed", (value) => {
    vi.stubEnv("AURORA_DISABLE_SIGNUP", value);

    expect(signupIsDisabled()).toBe(true);
  });

  it.each(["", "false", "0", "no", "off"])("reads %o as open", (value) => {
    vi.stubEnv("AURORA_DISABLE_SIGNUP", value);

    expect(signupIsDisabled()).toBe(false);
  });
});

describe("maySignUp", () => {
  it("lets anyone in while sign-up is open, without asking about invites", async () => {
    existingUsers = [{ id: "u1" }];

    expect(await maySignUp("/", live)).toBe(true);
    expect(live).not.toHaveBeenCalled();
  });

  it("still lets the first account be created when sign-up is closed", async () => {
    vi.stubEnv("AURORA_DISABLE_SIGNUP", "true");

    expect(await maySignUp("/", live)).toBe(true);
  });

  it("turns away a stranger once an account exists", async () => {
    vi.stubEnv("AURORA_DISABLE_SIGNUP", "true");
    existingUsers = [{ id: "u1" }];

    expect(await maySignUp("/", live)).toBe(false);
    expect(live).not.toHaveBeenCalled();
  });

  it("lets in someone holding a live invite", async () => {
    vi.stubEnv("AURORA_DISABLE_SIGNUP", "true");
    existingUsers = [{ id: "u1" }];
    live.mockResolvedValue(true);

    expect(await maySignUp("/invite/abc-DEF_123", live)).toBe(true);
    expect(live).toHaveBeenCalledWith("abc-DEF_123");
  });

  it("turns away a spent, expired or made-up invite", async () => {
    vi.stubEnv("AURORA_DISABLE_SIGNUP", "true");
    existingUsers = [{ id: "u1" }];
    live.mockResolvedValue(false);

    expect(await maySignUp("/invite/abc", live)).toBe(false);
  });

  it("does not take an address that only resembles an invite", async () => {
    vi.stubEnv("AURORA_DISABLE_SIGNUP", "true");
    existingUsers = [{ id: "u1" }];
    live.mockResolvedValue(true);

    expect(await maySignUp("/invite/abc/../../account", live)).toBe(false);
    expect(await maySignUp("/websites/invite/abc", live)).toBe(false);
    expect(live).not.toHaveBeenCalled();
  });
});
