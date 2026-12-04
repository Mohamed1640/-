import { createPublicKey, verify as verifySignature, type JsonWebKey } from "node:crypto";

export type SocialProviderName = "GOOGLE" | "APPLE";
export type VerifiedSocialIdentity = {
  subject: string;
  email?: string;
  emailVerified: boolean;
  name?: string;
};

type Jwk = JsonWebKey & { kid: string; alg?: string; use?: string };
type Claims = {
  iss?: unknown;
  aud?: unknown;
  azp?: unknown;
  sub?: unknown;
  exp?: unknown;
  iat?: unknown;
  nonce?: unknown;
  email?: unknown;
  email_verified?: unknown;
  name?: unknown;
};
type JwkCache = { keys: Jwk[]; expiresAt: number };

const jwksCache = new Map<SocialProviderName, JwkCache>();

export class SocialIdentityError extends Error {
  constructor(message: string, readonly unavailable = false) {
    super(message);
  }
}

const jwksEndpoints: Record<SocialProviderName, string> = {
  GOOGLE: "https://www.googleapis.com/oauth2/v3/certs",
  APPLE: "https://appleid.apple.com/auth/keys"
};

async function getJwks(provider: SocialProviderName, refresh = false): Promise<Jwk[]> {
  const cached = jwksCache.get(provider);
  if (!refresh && cached && cached.expiresAt > Date.now()) return cached.keys;

  let response: Response;
  try {
    response = await fetch(jwksEndpoints[provider], { signal: AbortSignal.timeout(5000) });
  } catch {
    throw new SocialIdentityError("تعذر الاتصال بمزود تسجيل الدخول", true);
  }
  if (!response.ok) throw new SocialIdentityError("تعذر التحقق من حساب مزود تسجيل الدخول", true);

  let body: { keys?: Jwk[] };
  try {
    body = await response.json() as { keys?: Jwk[] };
  } catch {
    throw new SocialIdentityError("استجابة مفاتيح التحقق غير صالحة", true);
  }
  if (!Array.isArray(body.keys)) throw new SocialIdentityError("قائمة مفاتيح التحقق غير صالحة", true);

  const maxAge = response.headers.get("cache-control")?.match(/max-age=(\d+)/i)?.[1];
  const ttlMs = Math.min(Number(maxAge || 3600), 3600) * 1000;
  jwksCache.set(provider, { keys: body.keys, expiresAt: Date.now() + ttlMs });
  return body.keys;
}

function decodeJsonPart<T>(part: string): T {
  try {
    return JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as T;
  } catch {
    throw new SocialIdentityError("رمز تسجيل الدخول غير صالح");
  }
}

export async function verifySocialIdentity(
  provider: SocialProviderName,
  token: string,
  audience: string,
  expectedNonce: string
): Promise<VerifiedSocialIdentity> {
  const parts = token.split(".");
  if (parts.length !== 3 || token.length > 8192) throw new SocialIdentityError("رمز تسجيل الدخول غير صالح");
  const header = decodeJsonPart<{ alg?: unknown; kid?: unknown }>(parts[0]);
  const expectedAlgorithm = provider === "GOOGLE" ? "RS256" : "ES256";
  if (header.alg !== expectedAlgorithm || typeof header.kid !== "string") throw new SocialIdentityError("خوارزمية رمز تسجيل الدخول غير صالحة");

  let key = (await getJwks(provider)).find((candidate) => candidate.kid === header.kid);
  if (!key) key = (await getJwks(provider, true)).find((candidate) => candidate.kid === header.kid);
  if (!key) throw new SocialIdentityError("مفتاح التحقق غير معروف", true);
  const expectedKeyType = provider === "GOOGLE" ? "RSA" : "EC";
  if (key.kty !== expectedKeyType || key.use && key.use !== "sig" || key.alg && key.alg !== expectedAlgorithm) {
    throw new SocialIdentityError("مفتاح التحقق غير صالح");
  }

  const publicKey = createPublicKey({ key, format: "jwk" });
  const signature = Buffer.from(parts[2], "base64url");
  const signedBytes = Buffer.from(`${parts[0]}.${parts[1]}`);
  const signatureIsValid = provider === "GOOGLE"
    ? verifySignature("RSA-SHA256", signedBytes, publicKey, signature)
    : verifySignature("sha256", signedBytes, { key: publicKey, dsaEncoding: "ieee-p1363" }, signature);
  if (!signatureIsValid) throw new SocialIdentityError("تعذر التحقق من توقيع مزود تسجيل الدخول");

  const claims = decodeJsonPart<Claims>(parts[1]);
  const validIssuer = provider === "GOOGLE"
    ? claims.iss === "https://accounts.google.com" || claims.iss === "accounts.google.com"
    : claims.iss === "https://appleid.apple.com";
  const validAudience = typeof claims.aud === "string"
    ? claims.aud === audience
    : Array.isArray(claims.aud) && claims.aud.includes(audience);
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (!validIssuer || !validAudience || typeof claims.sub !== "string" || !claims.sub ||
      typeof claims.exp !== "number" || claims.exp <= nowSeconds ||
      typeof claims.iat !== "number" || claims.iat > nowSeconds + 60 ||
      claims.nonce !== expectedNonce ||
      (Array.isArray(claims.aud) && claims.azp !== audience)) {
    throw new SocialIdentityError("رمز تسجيل الدخول منتهي أو لا يطابق هذا التطبيق");
  }

  const emailVerified = claims.email_verified === true || claims.email_verified === "true";
  const email = typeof claims.email === "string" ? claims.email.trim().toLowerCase() : undefined;
  const name = typeof claims.name === "string" ? claims.name.trim().slice(0, 100) : undefined;
  return { subject: claims.sub, email, emailVerified, name };
}
