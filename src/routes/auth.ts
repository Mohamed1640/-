import { Router } from "express";
import bcrypt from "bcryptjs";
import rateLimit from "express-rate-limit";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { prisma } from "../db";
import { authenticate, AuthenticatedRequest, createToken } from "../middleware/auth";
import { checkPasswordRecoveryCode, isSmsVerificationConfigured, normalizeEgyptianPhone, sendPasswordRecoveryCode } from "../smsVerification";

export const authRouter = Router();
const authLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 10, standardHeaders: "draft-8", legacyHeaders: false });
const recoveryRequestLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 3, standardHeaders: "draft-8", legacyHeaders: false });
const recoveryVerifyLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 8, standardHeaders: "draft-8", legacyHeaders: false });

authRouter.get("/me", authenticate, async (req: AuthenticatedRequest, res, next) => {
  if (!req.user) return;
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: { id: true, name: true, email: true, phone: true, role: true, isOnDuty: true }
    });
    if (!user) {
      res.status(401).json({ error: "الحساب غير موجود" });
      return;
    }
    res.json({ user });
  } catch (error) {
    next(error);
  }
});

const registerSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.email().transform((value) => value.toLowerCase()),
  password: z.string().min(10).max(128),
  phone: z.string().trim().min(7).max(25).refine((value) => normalizeEgyptianPhone(value) !== null, "أدخل رقم موبايل مصري صحيح لاستعادة الحساب")
});

const courierApplicationSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.email().transform((value) => value.toLowerCase()),
  password: z.string().min(10).max(128),
  phone: z.string().trim().min(7).max(25).refine((value) => normalizeEgyptianPhone(value) !== null, "أدخل رقم موبايل مصري صحيح")
});

authRouter.post("/courier-applications", authLimiter, async (req, res, next) => {
  const parsed = courierApplicationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "أكمل بيانات طلب الانضمام وأدخل رقم موبايل مصريًا صحيحًا وكلمة مرور من ١٠ أحرف على الأقل" });
    return;
  }

  try {
    const existingUser = await prisma.user.findUnique({ where: { email: parsed.data.email }, select: { id: true } });
    if (existingUser) {
      res.status(409).json({ error: "لا يمكن إرسال الطلب بهذا البريد؛ استخدم بريدًا آخر أو سجّل الدخول إذا كان لديك حساب مندوب" });
      return;
    }
    const phone = normalizeEgyptianPhone(parsed.data.phone);
    if (!phone) {
      res.status(400).json({ error: "أدخل رقم موبايل مصري صحيح" });
      return;
    }
    const passwordHash = await bcrypt.hash(parsed.data.password, 12);
    await prisma.courierApplication.create({
      data: { name: parsed.data.name, email: parsed.data.email, phone, passwordHash }
    });
    res.status(201).json({ message: "تم إرسال طلبك للإدارة للمراجعة. يمكنك تسجيل الدخول بعد الموافقة." });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
      res.status(409).json({ error: "لديك طلب انضمام قيد المراجعة بالفعل" });
      return;
    }
    next(error);
  }
});

function phoneSearchValues(value: string): string[] {
  const normalized = normalizeEgyptianPhone(value);
  if (!normalized) return [];
  return [...new Set([normalized, normalized.slice(1), `0${normalized.slice(3)}`, `00${normalized.slice(1)}`])];
}

async function findUserByIdentifier(identifier: string) {
  const value = identifier.trim();
  if (value.includes("@")) return prisma.user.findUnique({ where: { email: value.toLowerCase() } });
  const phones = phoneSearchValues(value);
  if (!phones.length) return null;
  const matches = await prisma.user.findMany({ where: { phone: { in: phones } }, take: 2 });
  return matches.length === 1 ? matches[0] : null;
}

authRouter.post("/register", authLimiter, async (req, res, next) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "بيانات التسجيل غير مكتملة أو غير صالحة", details: parsed.error.flatten() });
    return;
  }

  try {
    const passwordHash = await bcrypt.hash(parsed.data.password, 12);
    const { password: _password, ...profile } = parsed.data;
    const normalizedPhone = normalizeEgyptianPhone(profile.phone);
    if (!normalizedPhone) {
      res.status(400).json({ error: "أدخل رقم موبايل مصري صحيح" });
      return;
    }
    const user = await prisma.user.create({
      data: { ...profile, passwordHash, phone: normalizedPhone },
      select: { id: true, name: true, email: true, phone: true, role: true, isOnDuty: true }
    });
    res.status(201).json({ user, token: createToken(user) });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
      res.status(409).json({ error: "البريد الإلكتروني مستخدم بالفعل" });
      return;
    }
    next(error);
  }
});

const loginSchema = z.object({ identifier: z.string().trim().min(3).max(254), password: z.string().min(1).max(128) });

authRouter.post("/login", authLimiter, async (req, res, next) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "أدخل البريد الإلكتروني أو رقم الهاتف وكلمة المرور" });
    return;
  }

  try {
    const user = await findUserByIdentifier(parsed.data.identifier);
    if (!user || !(await bcrypt.compare(parsed.data.password, user.passwordHash))) {
      res.status(401).json({ error: "بيانات الدخول غير صحيحة" });
      return;
    }
    res.json({
      user: { id: user.id, name: user.name, email: user.email, phone: user.phone, role: user.role, isOnDuty: user.isOnDuty },
      token: createToken(user)
    });
  } catch (error) {
    next(error);
  }
});

const recoveryRequestSchema = z.object({ identifier: z.string().trim().min(3).max(254) });
const recoveryVerifySchema = z.object({
  challengeId: z.string().min(40).max(100),
  code: z.string().regex(/^\d{4,10}$/),
  newPassword: z.string().min(10).max(128)
});

authRouter.post("/recovery/request", recoveryRequestLimiter, async (req, res, next) => {
  const parsed = recoveryRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "أدخل البريد الإلكتروني أو رقم الهاتف المسجل بالحساب" });
    return;
  }
  if (!isSmsVerificationConfigured()) {
    res.status(503).json({ error: "استعادة الحساب عبر SMS غير مفعلة على الخادم بعد" });
    return;
  }

  try {
    const now = new Date();
    const challengeId = randomBytes(32).toString("base64url");
    await prisma.passwordRecoveryChallenge.deleteMany({ where: { expiresAt: { lt: now } } });
    const user = await findUserByIdentifier(parsed.data.identifier);
    const phone = user?.phone ? normalizeEgyptianPhone(user.phone) : null;
    if (user && phone) {
      const challenge = await prisma.passwordRecoveryChallenge.create({
        data: { token: challengeId, userId: user.id, expiresAt: new Date(now.getTime() + 10 * 60_000) }
      });
      try {
        const sent = await sendPasswordRecoveryCode(phone);
        if (!sent) await prisma.passwordRecoveryChallenge.delete({ where: { id: challenge.id } });
      } catch {
        await prisma.passwordRecoveryChallenge.deleteMany({ where: { id: challenge.id } });
        console.warn("SMS provider could not start a password recovery verification");
      }
      res.json({ challengeId, message: "إذا كانت بيانات الحساب مطابقة وله رقم مصري مسجل، سيصلك كود SMS على هذا الرقم." });
      return;
    }
    res.json({ challengeId, message: "إذا كانت بيانات الحساب مطابقة وله رقم مصري مسجل، سيصلك كود SMS على هذا الرقم." });
  } catch (error) {
    next(error);
  }
});

authRouter.post("/recovery/verify", recoveryVerifyLimiter, async (req, res, next) => {
  const parsed = recoveryVerifySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "أدخل البريد أو الهاتف وكود SMS وكلمة مرور جديدة (١٠ أحرف على الأقل)" });
    return;
  }
  if (!isSmsVerificationConfigured()) {
    res.status(503).json({ error: "استعادة الحساب عبر SMS غير مفعلة على الخادم بعد" });
    return;
  }

  try {
    const challenge = await prisma.passwordRecoveryChallenge.findUnique({
      where: { token: parsed.data.challengeId },
      include: { user: { select: { id: true, phone: true } } }
    });
    const phone = challenge?.user.phone ? normalizeEgyptianPhone(challenge.user.phone) : null;
    if (!challenge || challenge.expiresAt <= new Date() || challenge.attempts >= 8 || !phone) {
      res.status(400).json({ error: "الكود غير صحيح أو انتهت صلاحيته" });
      return;
    }

    const attempt = await prisma.passwordRecoveryChallenge.updateMany({
      where: { id: challenge.id, expiresAt: { gt: new Date() }, attempts: { lt: 8 } },
      data: { attempts: { increment: 1 } }
    });
    if (attempt.count !== 1) {
      res.status(400).json({ error: "الكود غير صحيح أو انتهت صلاحيته" });
      return;
    }

    let approved = false;
    try {
      approved = await checkPasswordRecoveryCode(phone, parsed.data.code);
    } catch {
      res.status(503).json({ error: "تعذر الاتصال بخدمة SMS؛ حاول مرة أخرى" });
      return;
    }
    if (!approved) {
      res.status(400).json({ error: "الكود غير صحيح أو انتهت صلاحيته" });
      return;
    }

    const passwordHash = await bcrypt.hash(parsed.data.newPassword, 12);
    const updatedUser = await prisma.$transaction(async (tx) => {
      const consumed = await tx.passwordRecoveryChallenge.deleteMany({
        where: { id: challenge.id, expiresAt: { gt: new Date() } }
      });
      if (consumed.count !== 1) return null;
      return tx.user.update({
        where: { id: challenge.user.id },
        data: { passwordHash, authVersion: { increment: 1 } },
        select: { id: true, name: true, email: true, phone: true, role: true, isOnDuty: true, authVersion: true }
      });
    });
    if (!updatedUser) {
      res.status(400).json({ error: "الكود غير صحيح أو انتهت صلاحيته" });
      return;
    }
    const { authVersion: _authVersion, ...profile } = updatedUser;
    res.json({ user: profile, token: createToken(updatedUser), message: "تم تحديث كلمة المرور وتسجيل الدخول" });
  } catch (error) {
    next(error);
  }
});
