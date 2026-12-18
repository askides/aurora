import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * RFC 6238 time-based codes, as every authenticator app makes them: SHA-1,
 * six digits, 30-second steps. Kept free of the database so it can be tested
 * against the RFC's own vectors.
 */

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const STEP_SECONDS = 30;
const DIGITS = 6;

export function base32Encode(bytes: Buffer) {
  let bits = 0;
  let value = 0;
  let out = "";

  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;

    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }

  if (bits > 0) {
    out += ALPHABET[(value << (5 - bits)) & 31];
  }

  return out;
}

export function base32Decode(text: string) {
  const clean = text.replace(/[\s=]/g, "").toUpperCase();
  const bytes: number[] = [];
  let bits = 0;
  let value = 0;

  for (const char of clean) {
    const index = ALPHABET.indexOf(char);

    if (index === -1) {
      throw new Error("Not base32");
    }

    value = (value << 5) | index;
    bits += 5;

    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }

  return Buffer.from(bytes);
}

/** 20 random bytes, the size RFC 4226 recommends for SHA-1. */
export function newSecret() {
  return base32Encode(randomBytes(20));
}

export function stepAt(ms: number) {
  return Math.floor(ms / 1000 / STEP_SECONDS);
}

export function codeAt(secret: string, step: number) {
  const counter = Buffer.alloc(8);

  counter.writeBigUInt64BE(BigInt(step));

  const digest = createHmac("sha1", base32Decode(secret)).update(counter).digest();
  const offset = digest[digest.length - 1] & 15;
  const binary = digest.readUInt32BE(offset) & 0x7f_ff_ff_ff;

  return String(binary % 10 ** DIGITS).padStart(DIGITS, "0");
}

/**
 * The step a code is valid for, allowing one step either side for clock
 * drift, or null. Steps at or before `lastStep` are refused, so a code that
 * was already used, or an older one, cannot be replayed.
 */
export function matchStep(secret: string, code: string, now: number, lastStep: number | null) {
  const typed = code.replace(/\s/g, "");

  if (!/^\d{6}$/.test(typed)) {
    return null;
  }

  const current = stepAt(now);

  for (const step of [current - 1, current, current + 1]) {
    if (lastStep !== null && step <= lastStep) {
      continue;
    }

    if (timingSafeEqual(Buffer.from(codeAt(secret, step)), Buffer.from(typed))) {
      return step;
    }
  }

  return null;
}

export function otpauthUri(secret: string, account: string, issuer = "Aurora") {
  const label = encodeURIComponent(`${issuer}:${account}`);

  const params = new URLSearchParams({
    secret,
    issuer,
    algorithm: "SHA1",
    digits: "6",
    period: "30",
  });

  return `otpauth://totp/${label}?${params}`;
}

/** Ten codes like `4f7k-2m9x`, for when the authenticator is lost. */
export function newRecoveryCodes(count = 10) {
  return Array.from({ length: count }, () => {
    const raw = base32Encode(randomBytes(5)).toLowerCase();

    return `${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
  });
}

export function hashRecoveryCode(code: string) {
  return createHash("sha256")
    .update(
      code
        .trim()
        .toLowerCase()
        .replace(/[^a-z2-7]/g, ""),
    )
    .digest("hex");
}
