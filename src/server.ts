import "dotenv/config";
import cors from "cors";
import express, { ErrorRequestHandler } from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import path from "node:path";
import { prisma } from "./db";
import { authRouter } from "./routes/auth";
import { catalogRouter } from "./routes/catalog";
import { ordersRouter } from "./routes/orders";
import { adminRouter } from "./routes/admin";
import { deliveriesRouter } from "./routes/deliveries";
import { socialAuthRouter } from "./routes/socialAuth";

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  throw new Error("Set JWT_SECRET to a random value with at least 32 characters");
}

const app = express();
app.disable("x-powered-by");
if (process.env.TRUST_PROXY === "1") app.set("trust proxy", 1);
app.use(helmet());
app.use(cors({ origin: process.env.CLIENT_ORIGIN?.split(",") ?? false }));
app.use(express.json({ limit: "100kb" }));
app.use("/api", rateLimit({ windowMs: 60_000, limit: 300, standardHeaders: "draft-8", legacyHeaders: false }));

app.get("/health", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: "ok", database: "connected" });
  } catch {
    res.status(503).json({ status: "unavailable", database: "disconnected" });
  }
});

app.use("/api/auth", authRouter);
app.use("/api/auth/social", socialAuthRouter);
app.use("/api/catalog", catalogRouter);
app.use("/api/orders", ordersRouter);
app.use("/api/deliveries", deliveriesRouter);
app.use("/api/admin", adminRouter);
app.use(express.static(path.resolve(process.cwd(), "demo"), { index: "index.html" }));
app.use((_req, res) => res.status(404).json({ error: "المسار غير موجود" }));

const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  console.error(error);
  if (typeof error === "object" && error !== null && "code" in error && error.code === "P2034") {
    res.status(409).json({ error: "تعارضت العملية مع تحديث آخر؛ أعد المحاولة" });
    return;
  }
  res.status(500).json({ error: "حدث خطأ داخلي في الخادم" });
};
app.use(errorHandler);

const port = Number(process.env.PORT ?? 4000);
const server = app.listen(port, () => console.log(`API listening on port ${port}`));

async function shutdown() {
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
