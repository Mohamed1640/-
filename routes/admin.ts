import { CourierApplicationStatus, OrderStatus, Prisma, Role } from "@prisma/client";
import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../db";
import { allowRoles, authenticate, AuthenticatedRequest } from "../middleware/auth";
import { normalizeEgyptianPhone } from "../smsVerification";

export const adminRouter = Router();
adminRouter.use(authenticate, allowRoles(Role.ADMIN));

adminRouter.get("/couriers/available", async (_req, res, next) => {
  try {
    const couriers = await prisma.user.findMany({
      where: {
        role: Role.COURIER,
        isOnDuty: true,
        courierDeliveries: {
          none: { order: { status: { in: [OrderStatus.CONFIRMED, OrderStatus.PREPARING, OrderStatus.READY_FOR_PICKUP, OrderStatus.PICKED_UP] } } }
        }
      },
      orderBy: { name: "asc" },
      select: { id: true, name: true, phone: true }
    });
    res.json({ couriers });
  } catch (error) {
    next(error);
  }
});

const courierSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.email().transform((value) => value.toLowerCase()),
  password: z.string().min(10).max(128),
  phone: z.string().trim().min(7).max(25).refine((value) => normalizeEgyptianPhone(value) !== null, "أدخل رقم موبايل مصري صحيح")
});

adminRouter.post("/couriers", async (req, res, next) => {
  const parsed = courierSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "بيانات المندوب غير صالحة", details: parsed.error.flatten() });
    return;
  }
  try {
    const passwordHash = await bcrypt.hash(parsed.data.password, 12);
    const phone = normalizeEgyptianPhone(parsed.data.phone);
    if (!phone) {
      res.status(400).json({ error: "أدخل رقم موبايل مصري صحيح" });
      return;
    }
    const courier = await prisma.user.create({
      data: { name: parsed.data.name, email: parsed.data.email, passwordHash, phone, role: Role.COURIER },
      select: { id: true, name: true, email: true, phone: true, role: true, isOnDuty: true }
    });
    res.status(201).json({ courier });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
      res.status(409).json({ error: "البريد الإلكتروني مستخدم بالفعل" });
      return;
    }
    next(error);
  }
});

adminRouter.get("/courier-applications", async (_req, res, next) => {
  try {
    const applications = await prisma.courierApplication.findMany({
      where: { status: CourierApplicationStatus.PENDING },
      orderBy: { createdAt: "asc" },
      select: { id: true, name: true, email: true, phone: true, createdAt: true }
    });
    res.json({ applications });
  } catch (error) {
    next(error);
  }
});

adminRouter.post("/courier-applications/:id/approve", async (req: AuthenticatedRequest, res, next) => {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success || !req.user) {
    res.status(400).json({ error: "طلب الانضمام غير صالح" });
    return;
  }
  try {
    const courier = await prisma.$transaction(async (tx) => {
      const application = await tx.courierApplication.findUnique({ where: { id: id.data } });
      if (!application) throw new Error("COURIER_APPLICATION_NOT_FOUND");
      if (application.status !== CourierApplicationStatus.PENDING || !application.passwordHash) throw new Error("COURIER_APPLICATION_NOT_PENDING");

      const created = await tx.user.create({
        data: { name: application.name, email: application.email, phone: application.phone, passwordHash: application.passwordHash, role: Role.COURIER },
        select: { id: true, name: true, email: true, phone: true, role: true, isOnDuty: true }
      });
      const reviewed = await tx.courierApplication.updateMany({
        where: { id: application.id, status: CourierApplicationStatus.PENDING },
        data: { status: CourierApplicationStatus.APPROVED, passwordHash: null, reviewedAt: new Date(), reviewedById: req.user!.id }
      });
      if (reviewed.count !== 1) throw new Error("COURIER_APPLICATION_NOT_PENDING");
      return created;
    });
    res.json({ courier });
  } catch (error) {
    if (error instanceof Error && error.message === "COURIER_APPLICATION_NOT_FOUND") {
      res.status(404).json({ error: "طلب الانضمام غير موجود" });
      return;
    }
    if (error instanceof Error && error.message === "COURIER_APPLICATION_NOT_PENDING") {
      res.status(409).json({ error: "تمت مراجعة هذا الطلب بالفعل" });
      return;
    }
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
      res.status(409).json({ error: "لا يمكن إنشاء الحساب؛ البريد الإلكتروني مستخدم بالفعل" });
      return;
    }
    next(error);
  }
});

adminRouter.post("/courier-applications/:id/reject", async (req: AuthenticatedRequest, res, next) => {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success || !req.user) {
    res.status(400).json({ error: "طلب الانضمام غير صالح" });
    return;
  }
  try {
    const result = await prisma.courierApplication.updateMany({
      where: { id: id.data, status: CourierApplicationStatus.PENDING },
      data: { status: CourierApplicationStatus.REJECTED, passwordHash: null, reviewedAt: new Date(), reviewedById: req.user.id }
    });
    if (result.count !== 1) {
      res.status(409).json({ error: "تمت مراجعة هذا الطلب بالفعل أو أنه غير موجود" });
      return;
    }
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
});

adminRouter.get("/dashboard", async (_req, res, next) => {
  try {
    const [ordersByStatus, sales, productCount, lowStock] = await prisma.$transaction([
      prisma.order.groupBy({ by: ["status"], orderBy: { status: "asc" }, _count: { _all: true } }),
      prisma.order.aggregate({ where: { status: OrderStatus.DELIVERED, paymentStatus: "PAID" }, _sum: { total: true } }),
      prisma.product.count({ where: { active: true } }),
      prisma.product.count({ where: { active: true, stock: { lte: 5 } } })
    ]);
    res.json({
      ordersByStatus: ordersByStatus.map((entry) => ({ status: entry.status, count: (entry._count as any)?._all ?? 0 })),
      deliveredPaidSales: sales._sum.total ?? new Prisma.Decimal(0),
      activeProducts: productCount,
      lowStockProducts: lowStock
    });
  } catch (error) {
    next(error);
  }
});

const productSchema = z.object({
  categoryId: z.string().uuid(),
  name: z.string().trim().min(2).max(150),
  description: z.string().trim().max(1000).optional(),
  sku: z.string().trim().min(2).max(80),
  price: z.number().finite().min(0).max(1000000),
  stock: z.number().int().min(0).max(1000000).default(0)
});

adminRouter.post("/products", async (req: AuthenticatedRequest, res, next) => {
  const parsed = productSchema.safeParse(req.body);
  if (!parsed.success || !req.user) {
    res.status(400).json({ error: "بيانات المنتج غير صالحة", details: parsed.success ? undefined : parsed.error.flatten() });
    return;
  }
  try {
    const product = await prisma.product.create({
      data: { ...parsed.data, price: new Prisma.Decimal(parsed.data.price), createdById: req.user.id },
      include: { category: { select: { id: true, name: true } } }
    });
    res.status(201).json({ product });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
      res.status(409).json({ error: "رمز المنتج SKU مستخدم بالفعل" });
      return;
    }
    next(error);
  }
});

adminRouter.patch("/orders/:id/quote", async (req, res, next) => {
  const orderId = z.string().uuid().safeParse(req.params.id);
  const input = z.object({ amount: z.number().finite().min(0).max(1000000) }).safeParse(req.body);
  if (!orderId.success || !input.success) {
    res.status(400).json({ error: "قيمة الطلب غير صالحة" });
    return;
  }
  try {
    const order = await prisma.$transaction(async (tx) => {
      const current = await tx.order.findUnique({ where: { id: orderId.data } });
      if (!current || !current.requestCategory || current.status !== OrderStatus.PENDING) throw new Error("ORDER_NOT_QUOTABLE");
      const subtotal = new Prisma.Decimal(input.data.amount);
      const total = subtotal.plus(current.deliveryFee).plus(current.tax);
      const updated = await tx.order.updateMany({
        where: { id: current.id, status: OrderStatus.PENDING },
        data: { subtotal, total, quotedAt: new Date() }
      });
      if (updated.count !== 1) throw new Error("ORDER_NOT_QUOTABLE");
      return tx.order.findUniqueOrThrow({ where: { id: current.id }, include: { items: true } });
    });
    res.json({ order });
  } catch (error) {
    if (error instanceof Error && error.message === "ORDER_NOT_QUOTABLE") {
      res.status(409).json({ error: "هذا الطلب غير قابل للتسعير في حالته الحالية" });
      return;
    }
    next(error);
  }
});

adminRouter.post("/orders/:id/assign", async (req, res, next) => {
  const orderId = z.string().uuid().safeParse(req.params.id);
  const input = z.object({ courierId: z.string().uuid() }).safeParse(req.body);
  if (!orderId.success || !input.success) {
    res.status(400).json({ error: "رقم الطلب أو المندوب غير صالح" });
    return;
  }
  try {
    const delivery = await prisma.$transaction(async (tx) => {
      const courierLock = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "User" WHERE "id" = ${input.data.courierId}::uuid FOR UPDATE`;
      if (!courierLock.length) throw new Error("COURIER_NOT_FOUND");
      const orderLock = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Order" WHERE "id" = ${orderId.data}::uuid FOR UPDATE`;
      if (!orderLock.length) throw new Error("ORDER_NOT_ASSIGNABLE");
      const courier = await tx.user.findUnique({ where: { id: input.data.courierId }, select: { id: true, role: true, isOnDuty: true } });
      const order = await tx.order.findUnique({ where: { id: orderId.data } });
      if (!courier || courier.role !== Role.COURIER) throw new Error("COURIER_NOT_FOUND");
      if (!order || ![OrderStatus.CONFIRMED, OrderStatus.PREPARING].includes(order.status as any)) throw new Error("ORDER_NOT_ASSIGNABLE");
      if (await tx.delivery.findUnique({ where: { orderId: order.id } })) throw new Error("ORDER_ALREADY_ASSIGNED");
      const activeAssignments = await tx.delivery.count({
        where: {
          courierId: courier.id,
          orderId: { not: order.id },
          order: { status: { in: [OrderStatus.CONFIRMED, OrderStatus.PREPARING, OrderStatus.READY_FOR_PICKUP, OrderStatus.PICKED_UP] } }
        }
      });
      if (!courier.isOnDuty || activeAssignments > 0) throw new Error("COURIER_NOT_AVAILABLE");
      return tx.delivery.upsert({
        where: { orderId: order.id },
        create: { orderId: order.id, courierId: courier.id },
        update: { courierId: courier.id, assignedAt: new Date(), pickedUpAt: null, deliveredAt: null }
      });
    });
    res.json({ delivery });
  } catch (error) {
    if (error instanceof Error && error.message === "COURIER_NOT_FOUND") {
      res.status(404).json({ error: "حساب المندوب غير موجود" });
      return;
    }
    if (error instanceof Error && error.message === "COURIER_NOT_AVAILABLE") {
      res.status(409).json({ error: "المندوب غير متاح الآن أو لديه طلب جارٍ" });
      return;
    }
    if (error instanceof Error && error.message === "ORDER_ALREADY_ASSIGNED") {
      res.status(409).json({ error: "تم إسناد هذا الطلب بالفعل" });
      return;
    }
    if (error instanceof Error && error.message === "ORDER_NOT_ASSIGNABLE") {
      res.status(409).json({ error: "لا يمكن تعيين مندوب لهذا الطلب في حالته الحالية" });
      return;
    }
    next(error);
  }
});

const transitions: Partial<Record<OrderStatus, OrderStatus[]>> = {
  [OrderStatus.PENDING]: [OrderStatus.CONFIRMED, OrderStatus.CANCELLED],
  [OrderStatus.CONFIRMED]: [OrderStatus.PREPARING, OrderStatus.CANCELLED],
  [OrderStatus.PREPARING]: [OrderStatus.READY_FOR_PICKUP],
  [OrderStatus.READY_FOR_PICKUP]: [OrderStatus.PICKED_UP],
  [OrderStatus.PICKED_UP]: [OrderStatus.DELIVERED]
};

adminRouter.patch("/orders/:id/status", async (req: AuthenticatedRequest, res, next) => {
  const orderId = z.string().uuid().safeParse(req.params.id);
  const input = z.object({ status: z.enum(OrderStatus), note: z.string().trim().max(300).optional() }).safeParse(req.body);
  if (!orderId.success || !input.success || !req.user) {
    res.status(400).json({ error: "حالة الطلب أو رقمه غير صالح" });
    return;
  }
  try {
    const order = await prisma.$transaction(async (tx) => {
      const current = await tx.order.findUnique({ where: { id: orderId.data }, include: { delivery: true, items: true } });
      if (!current) throw new Error("ORDER_NOT_FOUND");
      if (!transitions[current.status]?.includes(input.data.status)) throw new Error("INVALID_TRANSITION");
      if (current.requestCategory && !current.quotedAt && input.data.status === OrderStatus.CONFIRMED) throw new Error("QUOTE_REQUIRED");
       {if ([OrderStatus.READY_FOR_PICKUP, OrderStatus.PICKED_UP, OrderStatus.DELIVERED].includes(input.data.status as any) && !current.delivery) {
        throw new Error("DELIVERY_NOT_ASSIGNED");
      }
      const changed = await tx.order.updateMany({
        where: { id: current.id, status: current.status },
        data: { status: input.data.status }
      });
      if (changed.count !== 1) throw new Error("INVALID_TRANSITION");
      await tx.orderStatusHistory.create({
        data: { orderId: current.id, changedById: req.user!.id, fromStatus: current.status, toStatus: input.data.status, note: input.data.note }
      });
      if (input.data.status === OrderStatus.PICKED_UP) {
        await tx.delivery.update({ where: { orderId: current.id }, data: { pickedUpAt: new Date() } });
      }
      if (input.data.status === OrderStatus.DELIVERED) {
        await tx.delivery.update({ where: { orderId: current.id }, data: { deliveredAt: new Date() } });
      }
      if (input.data.status === OrderStatus.CANCELLED) {
        for (const item of current.items) {
          await tx.product.update({ where: { id: item.productId }, data: { stock: { increment: item.quantity } } });
        }
        if (current.delivery) await tx.delivery.delete({ where: { orderId: current.id } });
      }
      return tx.order.findUniqueOrThrow({ where: { id: current.id } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
    res.json({ order });
  } catch (error) {
    if (error instanceof Error && error.message === "ORDER_NOT_FOUND") {
      res.status(404).json({ error: "الطلب غير موجود" });
      return;
    }
    if (error instanceof Error && error.message === "DELIVERY_NOT_ASSIGNED") {
      res.status(409).json({ error: "عيّن مندوبًا قبل تجهيز الطلب للاستلام" });
      return;
    }
    if (error instanceof Error && error.message === "QUOTE_REQUIRED") {
      res.status(409).json({ error: "حدد السعر النهائي للطلب الخاص قبل تأكيده" });
      return;
    }
    if (error instanceof Error && error.message === "INVALID_TRANSITION") {
      res.status(409).json({ error: "لا يسمح بالانتقال إلى هذه الحالة من الحالة الحالية" });
      return;
    }
    next(error);
  }
});
