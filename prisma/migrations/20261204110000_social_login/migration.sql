CREATE TYPE "SocialProvider" AS ENUM ('GOOGLE', 'APPLE');

CREATE TABLE "SocialAccount" (
    "id" UUID NOT NULL,
    "provider" "SocialProvider" NOT NULL,
    "subject" VARCHAR(255) NOT NULL,
    "userId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SocialAccount_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SocialAuthChallenge" (
    "id" UUID NOT NULL,
    "state" VARCHAR(100) NOT NULL,
    "provider" "SocialProvider" NOT NULL,
    "nonce" VARCHAR(100) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SocialAuthChallenge_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SocialAccount_provider_subject_key" ON "SocialAccount"("provider", "subject");
CREATE INDEX "SocialAccount_userId_idx" ON "SocialAccount"("userId");
CREATE UNIQUE INDEX "SocialAuthChallenge_state_key" ON "SocialAuthChallenge"("state");
CREATE INDEX "SocialAuthChallenge_expiresAt_idx" ON "SocialAuthChallenge"("expiresAt");

ALTER TABLE "SocialAccount" ADD CONSTRAINT "SocialAccount_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
