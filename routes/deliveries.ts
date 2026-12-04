import { OrderStatus, Prisma, Role } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db";
import { allowRoles, authenticate, AuthenticatedRequest } from "../middleware/auth";

export const deliveriesRouter = Router();
deliveriesRouter.use(authenticate, allowRoles(Role.COURIER));

deliveriesRouter.patch("/availability", async (req: AuthenticatedRequest, res, next) => {
  const parsed = z.object({ isOnDuty: z.boolean() }).safeParse(req.body);
  if (!parsed.success || !req.user) {
    res.status(400).json({ error: "حالة التوفر غير صالحة" });
    return;
  }
  try {
    const user = await prisma.user.update({
      where: { id: req.user.id },
      data: { isOnDuty: parsed.data.isOnDuty },
      select: { id: true, name: true, role: true, isOnDuty: true }
    });
    res.json({ user });
  } catch (error) {
    next(error);
  }
});

deliveriesRouter.get("/mine", async (req: AuthenticatedRequest, res, next) => {
  if (!req.user) return;
  try {
    const deliveries = await prisma.delivery.findMany({
      where: { courierId: req.user.id, order: { status: { in: [OrderStatus.READY_FOR_PICKUP, OrderStatus.PICKED_UP] } } },
      orderBy: { assignedAt: "asc" },
      select: {
        id: true,
        orderId: true,
        assignedAt: true,
        pickedUpAt: true,
        deliveredAt: true,
        order: {
          select: {
            id: true,
            status: true,
            recipientName: true,
            phone: true,
            city: true,
            area: true,
            street: true,
            building: true,
            addressDetails: true
          }
        }
      }
    });
    res.json({ deliveries });
  } catch (error) {
    next(error);
  }
});

deliveriesRouter.patch("/:orderId/status", async (req: AuthenticatedRequest, res, next) => {
  const orderId = z.string().uuid().safeParse(req.params.orderId);
  const input = z.object({ status: z.enum([OrderStatus.PICKED_UP, OrderStatus.DELIVERED]), note: z.string().trim().max(300).optional() }).safeParse(req.body);
  if (!orderId.success || !input.success || !req.user) {
    res.status(400).json({ error: "حالة الطلب أو رقمه غير صالح" });
    return;
  }

  try {
    const order = await prisma.$transaction(async (tx) => {
      const delivery = await tx.delivery.findUnique({ where: { orderId: orderId.data }, include: { order: true } });
      if (!delivery || delivery.courierId !== req.user!.id) throw new Error("DELIVERY_NOT_FOUND");
      const expectedStatus = input.data.status === OrderStatus.PICKED_UP ? OrderStatus.READY_FOR_PICKUP : OrderStatus.PICKED_UP;
      if (delivery.order.status !== expectedStatus) throw new Error("INVALID_TRANSITION");

      const changed = await tx.order.updateMany({
        where: { id: orderId.data, status: expectedStatus },
        data: { status: input.data.status }
      });
      if (changed.count !== 1) throw new Error("INVALID_TRANSITION");

      await tx.orderStatusHistory.create({
        data: {
          orderId: orderId.data,
          changedById: req.user!.id,
          fromStatus: expectedStatus,
          toStatus: input.data.status,
          note: input.data.note
        }
      });
      await tx.delivery.update({
        where: { orderId: orderId.data },
        data: input.data.status === OrderStatus.PICKED_UP ? { pickedUpAt: new Date() } : { deliveredAt: new Date() }
      });
      return tx.order.findUniqueOrThrow({
        where: { id: orderId.data },
        select: { id: true, status: true, recipientName: true, city: true, area: true, street: true, building: true }
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
    res.json({ order });
  } catch (error) {
    if (error instanceof Error && error.message === "DELIVERY_NOT_FOUND") {
      res.status(404).json({ error: "طلب التوصيل غير موجود ضمن مهامك" });
      return;
    }
    if (error instanceof Error && error.message === "INVALID_TRANSITION") {
      res.status(409).json({ error: "لا يمكن تغيير حالة الطلب بهذا الترتيب" });
      return;
    }
    next(error);
  }
});
