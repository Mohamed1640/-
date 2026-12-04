import { Role } from "@prisma/client";
import { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { prisma } from "../db";

export type AuthUser = { id: string; role: Role; authVersion?: number };
export type AuthenticatedRequest = Request & { user?: AuthUser };

function jwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) throw new Error("JWT_SECRET must contain at least 32 characters");
  return secret;
}

export function createToken(user: AuthUser): string {
  return jwt.sign({ role: user.role, authVersion: user.authVersion ?? 0 }, jwtSecret(), { subject: user.id, expiresIn: "2h" });
}

export async function authenticate(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  const authorization = req.header("authorization");
  const token = authorization?.startsWith("Bearer ") ? authorization.slice(7) : undefined;
  if (!token) {
    res.status(401).json({ error: "تسجيل الدخول مطلوب" });
    return;
  }

  let payload: ReturnType<typeof jwt.verify>;
  try {
    payload = jwt.verify(token, jwtSecret());
  } catch {
    res.status(401).json({ error: "رمز الدخول منتهي أو غير صالح" });
    return;
  }
  if (typeof payload === "string" || typeof payload.sub !== "string" || typeof payload.role !== "string" || !Object.values(Role).includes(payload.role as Role)) {
    res.status(401).json({ error: "رمز الدخول غير صالح" });
    return;
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      select: { role: true, authVersion: true }
    });
    const tokenVersion = typeof payload.authVersion === "number" ? payload.authVersion : 0;
    if (!user || user.role !== payload.role || user.authVersion !== tokenVersion) {
      res.status(401).json({ error: "الجلسة انتهت؛ سجّل الدخول مرة أخرى" });
      return;
    }
    req.user = { id: payload.sub, role: user.role, authVersion: user.authVersion };
    next();
  } catch (error) {
    next(error);
  }
}

export function allowRoles(...roles: Role[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user || !roles.includes(req.user.role)) {
      res.status(403).json({ error: "ليس لديك صلاحية لتنفيذ هذا الإجراء" });
      return;
    }
    next();
  };
}
