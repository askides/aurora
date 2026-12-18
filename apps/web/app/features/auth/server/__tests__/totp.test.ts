import { describe, expect, it } from "vitest";
import {
  base32Decode,
  base32Encode,
  codeAt,
  hashRecoveryCode,
  matchStep,
  newRecoveryCodes,
  newSecret,
  otpauthUri,
  stepAt,
} from "../totp.server";

// RFC 6238 appendix B, SHA-1 key, last six of its eight digits.
const RFC_SECRET = base32Encode(Buffer.from("12345678901234567890"));

describe("totp", () => {
  it("matches the RFC 6238 test vectors", () => {
    expect(codeAt(RFC_SECRET, stepAt(59_000))).toBe("287082");
    expect(codeAt(RFC_SECRET, stepAt(1_111_111_109_000))).toBe("081804");
    expect(codeAt(RFC_SECRET, stepAt(1_234_567_890_000))).toBe("005924");
    expect(codeAt(RFC_SECRET, stepAt(2_000_000_000_000))).toBe("279037");
  });

  it("round-trips base32", () => {
    const bytes = Buffer.from([0, 1, 2, 250, 255, 7]);

    expect(base32Decode(base32Encode(bytes))).toEqual(bytes);
    expect(newSecret()).toMatch(/^[A-Z2-7]{32}$/);
  });

  it("accepts a step either side and refuses a code used before", () => {
    const now = 1_234_567_890_000;
    const step = stepAt(now);

    expect(matchStep(RFC_SECRET, codeAt(RFC_SECRET, step), now, null)).toBe(step);
    expect(matchStep(RFC_SECRET, codeAt(RFC_SECRET, step - 1), now, null)).toBe(step - 1);
    expect(matchStep(RFC_SECRET, codeAt(RFC_SECRET, step - 2), now, null)).toBeNull();
    expect(matchStep(RFC_SECRET, codeAt(RFC_SECRET, step), now, step)).toBeNull();
    expect(matchStep(RFC_SECRET, "12345", now, null)).toBeNull();
    expect(
      matchStep(
        RFC_SECRET,
        `${codeAt(RFC_SECRET, step).slice(0, 3)} ${codeAt(RFC_SECRET, step).slice(3)}`,
        now,
        null,
      ),
    ).toBe(step);
  });

  it("names the account and issuer in the app link", () => {
    expect(otpauthUri("ABC", "me@example.com")).toBe(
      "otpauth://totp/Aurora%3Ame%40example.com?secret=ABC&issuer=Aurora&algorithm=SHA1&digits=6&period=30",
    );
  });
});

describe("recovery codes", () => {
  it("makes ten distinct codes that hash the same however they are typed", () => {
    const codes = newRecoveryCodes();

    expect(new Set(codes).size).toBe(10);
    expect(codes[0]).toMatch(/^[a-z2-7]{4}-[a-z2-7]{4}$/);
    expect(hashRecoveryCode(` ${codes[0].toUpperCase()} `)).toBe(hashRecoveryCode(codes[0]));
    expect(hashRecoveryCode(codes[0].replace("-", ""))).toBe(hashRecoveryCode(codes[0]));
  });
});
