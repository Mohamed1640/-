import "dotenv/config";
import bcrypt from "bcryptjs";
import { Role } from "@prisma/client";
import { prisma } from "../src/db";
import { normalizeEgyptianPhone } from "../src/smsVerification";

async function main() {
  const email = process.env.SHEBEEK_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SHEBEEK_ADMIN_PASSWORD;
  const phone = normalizeEgyptianPhone(process.env.SHEBEEK_ADMIN_PHONE || "");
  const name = process.env.SHEBEEK_ADMIN_NAME?.trim() || "إدارة شبيك لبيك";

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Set SHEBEEK_ADMIN_EMAIL to the single admin email address.");
  }
  if (!password || password.length < 12 || password.length > 128) {
    throw new Error("Set SHEBEEK_ADMIN_PASSWORD to a unique password of at least 12 characters.");
  }
  if (!phone) {
    throw new Error("Set SHEBEEK_ADMIN_PHONE to an Egyptian mobile number for sign-in and SMS recovery.");
  }

  const otherAdmins = await prisma.user.findMany({
    where: { role: Role.ADMIN, email: { not: email } },
    select: { email: true }
  });
  if (otherAdmins.length) {
    throw new Error(`Existing admin accounts found (${otherAdmins.map((user) => user.email).join(", ")}); resolve them before bootstrapping the single admin.`);
  }

  const passwordHash = await bcrypt.hash(password, 12);
  await prisma.user.upsert({
    where: { email },
    create: { email, passwordHash, name, phone, role: Role.ADMIN },
    update: { passwordHash, name, phone, role: Role.ADMIN }
  });
  console.log(`The single admin account is ready: ${email}`);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
