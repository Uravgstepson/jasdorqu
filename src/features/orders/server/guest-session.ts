import "server-only";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

const COOKIE_NAME = "jq_guest_session";
const COOKIE_AGE_SECONDS = 60 * 60 * 24 * 60;

function signingSecret() {
  const secret = process.env.GUEST_ORDER_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("GUEST_ORDER_SECRET harus berisi minimal 32 karakter.");
  }
  return secret;
}

function signature(id: string) {
  return createHmac("sha256", signingSecret()).update(`guest:${id}`).digest("base64url");
}

function verify(value: string | undefined): string | null {
  if (!value) return null;
  const [id, supplied] = value.split(".");
  if (!id || !supplied || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  const expected = Buffer.from(signature(id));
  const actual = Buffer.from(supplied);
  return expected.length === actual.length && timingSafeEqual(expected, actual) ? id : null;
}

export async function getGuestSession(createIfMissing = true): Promise<string | null> {
  const store = await cookies();
  const existing = verify(store.get(COOKIE_NAME)?.value);
  if (existing || !createIfMissing) return existing;

  const id = randomUUID();
  store.set(COOKIE_NAME, `${id}.${signature(id)}`, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: COOKIE_AGE_SECONDS,
  });
  return id;
}

export function signOrderQuote(payload: unknown): string {
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signedValue = `quote:${encoded}`;
  return `${encoded}.${createHmac("sha256", signingSecret()).update(signedValue).digest("base64url")}`;
}

export function verifyOrderQuote<T>(token: string): T | null {
  const [encoded, supplied, extra] = token.split(".");
  if (!encoded || !supplied || extra) return null;
  const expected = createHmac("sha256", signingSecret()).update(`quote:${encoded}`).digest("base64url");
  const left = Buffer.from(expected);
  const right = Buffer.from(supplied);
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null;
  try {
    return JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as T;
  } catch {
    return null;
  }
}
