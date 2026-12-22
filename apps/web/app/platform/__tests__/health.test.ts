import { afterEach, describe, expect, it, vi } from "vitest";

const execute = vi.fn<() => Promise<unknown>>();

vi.mock("~/platform/db/client.server", () => {
  return { db: { execute } };
});

const { databaseAnswers } = await import("../health.server");
const { loader } = await import("~/routes/health");

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  execute.mockReset();
});

describe("health", () => {
  it("answers 200 while the database answers", async () => {
    execute.mockResolvedValue({ rows: [] });

    const response = await loader();

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok" });
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("answers 503, without the reason, when the database refuses", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    execute.mockRejectedValue(new Error("password authentication failed for user root"));

    const response = await loader();

    expect(response.status).toBe(503);
    expect(await response.text()).toBe('{"status":"unavailable"}');
  });

  it("gives up on a database that never answers", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => {});
    execute.mockReturnValue(new Promise(() => {}));

    const answer = databaseAnswers();

    await vi.advanceTimersByTimeAsync(3000);

    expect(await answer).toBe(false);
  });
});
