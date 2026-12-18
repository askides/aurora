import { createHmac } from "node:crypto";

/**
 * RFC 6238 codes, written out here rather than imported from the app, so the
 * suite plays the part of an independent authenticator app: a mistake in
 * Aurora's own implementation would fail these tests rather than agree with
 * itself.
 */
function base32Decode(text: string) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const clean = text.replace(/[\s=]/g, "").toUpperCase();
  const bytes: number[] = [];
  let bits = 0;
  let value = 0;

  for (const char of clean) {
    value = (value << 5) | alphabet.indexOf(char);
    bits += 5;

    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }

  return Buffer.from(bytes);
}

/** The six-digit code for the 30-second step `offset` steps from now. */
export function totp(secret: string, offset = 0) {
  const counter = Buffer.alloc(8);

  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + offset));

  const digest = createHmac("sha1", base32Decode(secret)).update(counter).digest();
  const start = digest[digest.length - 1] & 15;

  return String((digest.readUInt32BE(start) & 0x7f_ff_ff_ff) % 1_000_000).padStart(6, "0");
}
