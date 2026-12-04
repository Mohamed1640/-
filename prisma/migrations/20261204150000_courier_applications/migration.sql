CREATE TYPE "CourierApplicationStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

CREATE TABLE "CourierApplication" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "passwordHash" TEXT,
    "status" "CourierApplicationStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),
    "reviewedById" UUID,
    CONSTRAINT "CourierApplication_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CourierApplication_status_createdAt_idx" ON "CourierApplication"("status", "createdAt");
CREATE INDEX "CourierApplication_email_status_idx" ON "CourierApplication"("email", "status");
CREATE UNIQUE INDEX "CourierApplication_pending_email_key" ON "CourierApplication"("email") WHERE "status" = 'PENDING';

ALTER TABLE "CourierApplication" ADD CONSTRAINT "CourierApplication_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
