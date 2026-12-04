CREATE TABLE "PasswordRecoveryChallenge" (
    "id" UUID NOT NULL,
    "token" VARCHAR(100) NOT NULL,
    "userId" UUID NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PasswordRecoveryChallenge_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PasswordRecoveryChallenge_token_key" ON "PasswordRecoveryChallenge"("token");
CREATE INDEX "PasswordRecoveryChallenge_expiresAt_idx" ON "PasswordRecoveryChallenge"("expiresAt");

ALTER TABLE "PasswordRecoveryChallenge" ADD CONSTRAINT "PasswordRecoveryChallenge_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
