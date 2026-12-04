import { OrderRequestCategory, OrderStatus, PaymentMethod, Prisma, Role } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db";
import { allowRoles, authenticate, AuthenticatedRequest } from "../middleware/auth";

export const ordersRouter = Router();
ordersRouter.use(authenticate, allowRoles(Role.CUSTOMER, Role.ADMIN));

const createOrderSchema = z.object({
  items: z.array(z.object({ productId: z.string().uuid(), quantity: z.number().int().min(1).max(99) })).max(30).default([]),
  requestCategory: z.enum(OrderRequestCategory).optional(),
  requestDetails: z.string().trim().min(3).max(1000).optional(),
  paymentMethod: z.enum([PaymentMethod.CASH, PaymentMethod.CARD]).default(PaymentMethod.CASH),
  address: z.object({
    recipientName: z.string().trim().min(2).max(100),
    phone: z.string().trim().min(7).max(25),
    city: z.string().trim().min(2).max(80),
    area: z.string().trim().min(2).max(100),
    street: z.string().trim().min(2).max(150),
    building: z.string().trim().min(1).max(100),
    details: z.string().trim().max(300).optional()
  }),
  notes: z.string().trim().max(500).optional()
}).superRefine((data, context) => {
  if (data.requestCategory && (!data.requestDetails || data.requestDetails.length < 3)) {
    context.addIssue({ code: "custom", path: ["requestDetails"], message: "اكتب تفاصيل الطلب الخاص في ٣ أحرف على الأقل" });
  }
  if (!data.items.length && !data.requestDetails) {
    context.addIssue({ code: "custom", path: ["items"], message: "أضف صنفًا أو اكتب طلبًا خاصًا" });
  }
  if (!data.items.length && !data.requestCategory && data.requestDetails) {
    context.addIssue({ code: "custom", path: ["requestCategory"], message: "حدد نوع الطلب الخاص" });
  }
});

ordersRouter.post("/", async (req: AuthenticatedRequest, res, next) => {
  const parsed = createOrderSchema.safeParse(req.body);
  if (!parsed.success || !req.user) {
    res.status(400).json({ error: "بيانات الطلب غير صالحة", details: parsed.success ? undefined : parsed.error.flatten() });
    return;
  }
  const requestCategory = parsed.data.requestCategory ?? (parsed.data.requestDetails ? OrderRequestCategory.OTHER : undefined);

  const userId = req.user.id;
  const idempotencyKey = req.header("idempotency-key")?.trim().slice(0, 100) || undefined;
  const quantities = new Map<string, number>();
  for (const item of parsed.data.items) {
    quantities.set(item.productId, (quantities.get(item.productId) ?? 0) + item.quantity);
  }
  if ([...quantities.values()].some((quantity) => quantity > 99)) {
    res.status(400).json({ error: "إجمالي كمية المنتج الواحد يجب ألا يتجاوز 99" });
    return;
  }

  try {
    const order = await prisma.$transaction(async (tx) => {
      if (idempotencyKey) {
        const existing = await tx.order.findUnique({ where: { userId_idempotencyKey: { userId, idempotencyKey } }, include: { items: true } });
        if (existing) return existing;
      }

      const productIds = [...quantities.keys()].sort((left, right) => left.localeCompare(right));
      const products = await tx.product.findMany({ where: { id: { in: productIds }, active: true }, orderBy: { id: "asc" } });
      if (products.length !== quantities.size) throw new Error("PRODUCT_UNAVAILABLE");

      const orderItems = [];
      let subtotal = new Prisma.Decimal(0);
      for (const product of products) {
        const quantity = quantities.get(product.id)!;
        const lineTotal = product.price.mul(quantity);
        subtotal = subtotal.plus(lineTotal);
        orderItems.push({
          productId: product.id,
          productName: product.name,
          sku: product.sku,
          quantity,
          unitPrice: product.price,
          lineTotal
        });
      }

      for (const productId of productIds) {
        const quantity = quantities.get(productId)!;
        const changed = await tx.product.updateMany({
          where: { id: productId, active: true, stock: { gte: quantity } },
          data: { stock: { decrement: quantity } }
        });
        if (changed.count !== 1) throw new Error("INSUFFICIENT_STOCK");
      }

      const fee = new Prisma.Decimal(process.env.DELIVERY_FEE_EGP ?? "25");
      const orderTotal = subtotal.plus(fee);
      return tx.order.create({
        data: {
          userId,
          idempotencyKey,
          paymentMethod: parsed.data.paymentMethod,
          subtotal,
          deliveryFee: fee,
          tax: new Prisma.Decimal(0),
          total: orderTotal,
          recipientName: parsed.data.address.recipientName,
          phone: parsed.data.address.phone,
          city: parsed.data.address.city,
          area: parsed.data.address.area,
          street: parsed.data.address.street,
          building: parsed.data.address.building,
          addressDetails: parsed.data.address.details,
          notes: parsed.data.notes,
          requestCategory,
          requestDetails: parsed.data.requestDetails,
          items: { create: orderItems },
          history: { create: { toStatus: OrderStatus.PENDING, note: "تم إنشاء الطلب" } }
        },
        include: { items: true, history: true }
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });

    res.status(201).json({ order });
  } catch (error) {
    if (idempotencyKey && typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
      const existing = await prisma.order.findUnique({ where: { userId_idempotencyKey: { userId, idempotencyKey } }, include: { items: true } });
      if (existing) {
        res.status(200).json({ order: existing });
        return;
      }
    }
    if (error instanceof Error && error.message === "PRODUCT_UNAVAILABLE") {
      res.status(400).json({ error: "يوجد منتج غير متاح" });
      return;
    }
    if (error instanceof Error && error.message === "INSUFFICIENT_STOCK") {
      res.status(409).json({ error: "الكمية المطلوبة غير متوفرة في المخزون" });
      return;
    }
    next(error);
  }
});

ordersRouter.get("/", async (req: AuthenticatedRequest, res, next) => {
  if (!req.user) return;
  try {
    const orders = await prisma.order.findMany({
      where: req.user.role === Role.ADMIN ? {} : { userId: req.user.id },
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { items: true, history: { orderBy: { createdAt: "asc" } }, delivery: { include: { courier: { select: { id: true, name: true, phone: true } } } } }
    });
    res.json({ orders });
  } catch (error) {
    next(error);
  }
});

ordersRouter.get("/:id", async (req: AuthenticatedRequest, res, next) => {
  if (!req.user) return;
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) {
    res.status(400).json({ error: "رقم الطلب غير صالح" });
    return;
  }
  try {
    const order = await prisma.order.findUnique({
      where: { id: id.data },
      include: { items: true, history: { orderBy: { createdAt: "asc" } }, delivery: { include: { courier: { select: { id: true, name: true, phone: true } } } } }
    });
    if (!order || (req.user.role !== Role.ADMIN && order.userId !== req.user.id)) {
      res.status(404).json({ error: "الطلب غير موجود" });
      return;
    }
    res.json({ order });
  } catch (error) {
    next(error);
  }
});

ordersRouter.post("/:id/cancel", async (req: AuthenticatedRequest, res, next) => {
  if (!req.user) return;
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) {
    res.status(400).json({ error: "رقم الطلب غير صالح" });
    return;
  }
  try {
    const order = await prisma.$transaction(async (tx) => {
      const current = await tx.order.findUnique({ where: { id: id.data }, include: { items: true } });
      if (!current || (req.user!.role !== Role.ADMIN && current.userId !== req.user!.id)) throw new Error("ORDER_NOT_FOUND");
      if (current.status !== OrderStatus.PENDING) throw new Error("ORDER_NOT_CANCELLABLE");
      const changed = await tx.order.updateMany({ where: { id: current.id, status: OrderStatus.PENDING }, data: { status: OrderStatus.CANCELLED } });
      if (changed.count !== 1) throw new Error("ORDER_NOT_CANCELLABLE");
      for (const item of current.items) {
        await tx.product.update({ where: { id: item.productId }, data: { stock: { increment: item.quantity } } });
      }
      await tx.orderStatusHistory.create({ data: { orderId: current.id, changedById: req.user!.id, fromStatus: current.status, toStatus: OrderStatus.CANCELLED, note: "تم إلغاء الطلب" } });
      return tx.order.findUniqueOrThrow({ where: { id: current.id } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
    res.json({ order });
  } catch (error) {
    if (error instanceof Error && error.message === "ORDER_NOT_FOUND") {
      res.status(404).json({ error: "الطلب غير موجود" });
      return;
    }
    if (error instanceof Error && error.message === "ORDER_NOT_CANCELLABLE") {
      res.status(409).json({ error: "يمكن إلغاء الطلب قبل تأكيده فقط" });
      return;
    }
    next(error);
  }
});
