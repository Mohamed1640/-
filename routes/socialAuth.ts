import { SocialProvider, Role } from "@prisma/client";
import { Router } from "express";
import bcrypt from "bcryptjs";
import rateLimit from "express-rate-limit";
import jwt from "jsonwebtoken";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { prisma } from "../db";
import { createToken } from "../middleware/auth";
import { SocialIdentityError, SocialProviderName, verifySocialIdentity } from "../socialTokens";
import { isSmsVerificationConfigured } from "../smsVerification";

export const socialAuthRouter = Router();
const socialLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 15, standardHeaders: "draft-8", legacyHeaders: false });
const challengeLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 30, standardHeaders: "draft-8", legacyHeaders: false });

class SocialAuthError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

function appleConfiguration() {
  const { APPLE_CLIENT_ID, APPLE_REDIRECT_URI, APPLE_TEAM_ID, APPLE_KEY_ID, APPLE_PRIVATE_KEY } = process.env;
  if (!APPLE_CLIENT_ID || !APPLE_REDIRECT_URI || !APPLE_TEAM_ID || !APPLE_KEY_ID || !APPLE_PRIVATE_KEY) return null;
  return { clientId: APPLE_CLIENT_ID, redirectUri: APPLE_REDIRECT_URI, teamId: APPLE_TEAM_ID, keyId: APPLE_KEY_ID, privateKey: APPLE_PRIVATE_KEY.replace(/\\n/g, "\n") };
}

socialAuthRouter.get("/providers", (_req, res) => {
  const apple = appleConfiguration();
  res.setHeader("Cache-Control", "no-store");
  res.json({
    google: process.env.GOOGLE_CLIENT_ID ? { clientId: process.env.GOOGLE_CLIENT_ID } : null,
    apple: apple ? { clientId: apple.clientId, redirectUri: apple.redirectUri } : null,
    passwordRecoveryAvailable: isSmsVerificationConfigured()
  });
});

socialAuthRouter.post("/challenge", challengeLimiter, async (req, res, next) => {
  const parsed = z.object({ provider: z.enum(SocialProvider) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "مزود تسجيل الدخول غير صالح" });
    return;
  }
  if (parsed.data.provider === SocialProvider.GOOGLE && !process.env.GOOGLE_CLIENT_ID ||
      parsed.data.provider === SocialProvider.APPLE && !appleConfiguration()) {
    res.status(503).json({ error: "تسجيل الدخول بهذا المزود غير مُعدّ بعد" });
    return;
  }
  try {
    const now = new Date();
    await prisma.socialAuthChallenge.deleteMany({ where: { expiresAt: { lt: now } } });
    const challenge = await prisma.socialAuthChallenge.create({
      data: {
        provider: parsed.data.provider,
        state: randomBytes(32).toString("base64url"),
        nonce: randomBytes(32).toString("base64url"),
        expiresAt: new Date(now.getTime() + 10 * 60_000)
      },
      select: { state: true, nonce: true, expiresAt: true }
    });
    res.json({ challenge });
  } catch (error) {
    next(error);
  }
});

const googleSchema = z.object({ credential: z.string().min(100).max(8192), state: z.string().min(30).max(100) });
const appleSchema = z.object({
  code: z.string().min(10).max(2048),
  state: z.string().min(30).max(100),
  name: z.string().trim().min(2).max(100).optional()
});

socialAuthRouter.post("/google", socialLimiter, async (req, res, next) => {
  const parsed = googleSchema.safeParse(req.body);
  if (!parsed.success || !process.env.GOOGLE_CLIENT_ID) {
    res.status(parsed.success ? 503 : 400).json({ error: parsed.success ? "تسجيل Google غير مُعدّ بعد" : "بيانات Google غير صالحة" });
    return;
  }
  await completeSocialLogin({
    provider: SocialProvider.GOOGLE,
    credential: parsed.data.credential,
    state: parsed.data.state,
    audience: process.env.GOOGLE_CLIENT_ID,
    res,
    next
  });
});

socialAuthRouter.post("/apple", socialLimiter, async (req, res, next) => {
  const parsed = appleSchema.safeParse(req.body);
  const apple = appleConfiguration();
  if (!parsed.success || !apple) {
    res.status(parsed.success ? 503 : 400).json({ error: parsed.success ? "تسجيل Apple غير مُعدّ بعد" : "بيانات Apple غير صالحة" });
    return;
  }
  await completeSocialLogin({
    provider: SocialProvider.APPLE,
    credential: parsed.data.code,
    state: parsed.data.state,
    audience: apple.clientId,
    appleName: parsed.data.name,
    res,
    next
  });
});

async function exchangeAppleCode(code: string): Promise<string> {
  const apple = appleConfiguration();
  if (!apple) throw new SocialAuthError("تسجيل Apple غير مُعدّ بعد", 503);
  const clientSecret = jwt.sign({}, apple.privateKey, {
    algorithm: "ES256",
    expiresIn: "5m",
    issuer: apple.teamId,
    subject: apple.clientId,
    audience: "https://appleid.apple.com",
    keyid: apple.keyId
  });
  let response: Response;
  try {
    response = await fetch("https://appleid.apple.com/auth/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({
        client_id: apple.clientId,
        client_secret: clientSecret,
        code,
        grant_type: "authorization_code",
        redirect_uri: apple.redirectUri
      }),
      signal: AbortSignal.timeout(7000)
    });
  } catch {
    throw new SocialIdentityError("تعذر الاتصال بخدمة Apple", true);
  }
  const body = await response.json().catch(() => ({})) as { id_token?: unknown };
  if (!response.ok || typeof body.id_token !== "string") throw new SocialAuthError("تعذر إكمال التحقق من Apple؛ حاول تسجيل الدخول مرة أخرى", 401);
  return body.id_token;
}

async function completeSocialLogin(args: {
  provider: SocialProviderName;
  credential: string;
  state: string;
  audience: string;
  appleName?: string;
  res: import("express").Response;
  next: import("express").NextFunction;
}) {
  try {
    const challenge = await prisma.socialAuthChallenge.findUnique({ where: { state: args.state } });
    if (!challenge || challenge.provider !== args.provider || challenge.expiresAt <= new Date()) {
      throw new SocialAuthError("انتهت جلسة تسجيل الدخول؛ أعد المحاولة", 401);
    }

    const identityToken = args.provider === SocialProvider.APPLE
      ? await exchangeAppleCode(args.credential)
      : args.credential;
    const identity = await verifySocialIdentity(args.provider, identityToken, args.audience, challenge.nonce);
    const socialUser = await prisma.$transaction(async (tx) => {
      const consumed = await tx.socialAuthChallenge.deleteMany({
        where: { id: challenge.id, provider: args.provider, expiresAt: { gt: new Date() } }
      });
      if (consumed.count !== 1) throw new SocialAuthError("انتهت جلسة تسجيل الدخول؛ أعد المحاولة", 401);

      const linkedAccount = await tx.socialAccount.findUnique({
        where: { provider_subject: { provider: args.provider, subject: identity.subject } },
        include: { user: true }
      });
      if (linkedAccount) {
        if (linkedAccount.user.role !== Role.CUSTOMER) throw new SocialAuthError("استخدم تسجيل الدخول المخصص لحساب العمل", 403);
        return linkedAccount.user;
      }
      if (!identity.email || !identity.emailVerified) throw new SocialAuthError("المزود لم يرجع بريدًا إلكترونيًا موثّقًا لإنشاء الحساب", 400);

      let user = await tx.user.findUnique({ where: { email: identity.email } });
      if (user && user.role !== Role.CUSTOMER) throw new SocialAuthError("استخدم تسجيل الدخول المخصص لحساب العمل", 403);
      if (!user) {
        const passwordHash = await bcrypt.hash(randomBytes(48).toString("base64url"), 12);
        const name = identity.name || args.appleName || "عميل جديد";
        user = await tx.user.create({ data: { email: identity.email, name: name.slice(0, 100), passwordHash } });
      }
      await tx.socialAccount.create({ data: { provider: args.provider, subject: identity.subject, userId: user.id } });
      return user;
    });

    args.res.json({
      user: { id: socialUser.id, name: socialUser.name, email: socialUser.email, phone: socialUser.phone, role: socialUser.role, isOnDuty: socialUser.isOnDuty },
      token: createToken(socialUser)
    });
  } catch (error) {
    if (error instanceof SocialAuthError) {
      args.res.status(error.status).json({ error: error.message });
      return;
    }
    if (error instanceof SocialIdentityError) {
      args.res.status(error.unavailable ? 503 : 401).json({ error: error.message });
      return;
    }
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
      args.res.status(409).json({ error: "الحساب مرتبط أو مستخدم بالفعل؛ جرّب طريقة تسجيل الدخول المعتادة" });
      return;
    }
    args.next(error);
  }
}
