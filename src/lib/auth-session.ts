import { createHash, createHmac, timingSafeEqual } from "node:crypto";

// A new name invalidates every unsigned legacy session.
export const AUTH_SESSION_COOKIE = "ohyes_auth_v2";

export type AuthSession = {
  employeeId: string;
};

const SESSION_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

const getSessionSecret = () => {
  // The database connection credential already exists in every deployment.
  // Domain separation keeps this signing key distinct from its database use.
  const value = process.env.AUTH_SESSION_SECRET || process.env.DATABASE_URL;
  return value
    ? createHash("sha256").update("ohyes-auth-session-v2\0").update(value).digest()
    : null;
};

export function encodeAuthSession(session: AuthSession): string {
  const secret = getSessionSecret();
  if (!secret) throw new Error("Session signing secret is not configured");

  const payload = Buffer.from(
    JSON.stringify({ employeeId: session.employeeId, expiresAt: Date.now() + SESSION_LIFETIME_MS }),
  ).toString("base64url");
  const signature = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

export function decodeAuthSession(value: string): AuthSession | null {
  const secret = getSessionSecret();
  if (!secret || value.length > 2048) return null;

  const [payload, signature, extra] = value.split(".");
  if (!payload || !signature || extra) return null;
  const expected = createHmac("sha256", secret).update(payload).digest();
  const supplied = Buffer.from(signature, "base64url");
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      employeeId?: unknown;
      expiresAt?: unknown;
    };
    if (
      typeof parsed.employeeId !== "string" ||
      !parsed.employeeId ||
      typeof parsed.expiresAt !== "number" ||
      parsed.expiresAt <= Date.now() ||
      parsed.expiresAt > Date.now() + SESSION_LIFETIME_MS
    ) return null;
    return { employeeId: parsed.employeeId };
  } catch {
    return null;
  }
}

export function shouldUseSecureCookie(req: Request): boolean {
  const forwardedProto = req.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();

  if (forwardedProto) {
    return forwardedProto === "https";
  }

  try {
    return new URL(req.url).protocol === "https:";
  } catch {
    return false;
  }
}
