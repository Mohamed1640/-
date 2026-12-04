import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db";

export const catalogRouter = Router();

catalogRouter.get("/categories", async (_req, res, next) => {
  try {
    const categories = await prisma.category.findMany({
      where: { active: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true }
    });
    res.json({ categories });
  } catch (error) {
    next(error);
  }
});

catalogRouter.get("/products", async (req, res, next) => {
  const querySchema = z.object({
    categoryId: z.string().uuid().optional(),
    q: z.string().trim().max(100).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20)
  });
  const parsed = querySchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: "معاملات البحث غير صالحة" });
    return;
  }

  try {
    const { categoryId, q, page, limit } = parsed.data;
    const where = {
      active: true,
      ...(categoryId ? { categoryId } : {}),
      ...(q ? { name: { contains: q, mode: "insensitive" as const } } : {})
    };
    const [products, total] = await prisma.$transaction([
      prisma.product.findMany({
        where,
        orderBy: { name: "asc" },
        skip: (page - 1) * limit,
        take: limit,
        select: { id: true, name: true, description: true, sku: true, price: true, stock: true, category: { select: { id: true, name: true } } }
      }),
      prisma.product.count({ where })
    ]);
    res.json({ products, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  } catch (error) {
    next(error);
  }
});
