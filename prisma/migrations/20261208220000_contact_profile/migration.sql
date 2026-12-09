-- Contact profile + parsed user-agent metadata; per-message token usage.
ALTER TABLE "Contact"
  DROP COLUMN "name",
  ADD COLUMN "firstName" TEXT,
  ADD COLUMN "lastName" TEXT,
  ADD COLUMN "phone" TEXT,
  ADD COLUMN "language" TEXT NOT NULL DEFAULT 'en',
  ADD COLUMN "gender" TEXT,
  ADD COLUMN "notes" TEXT,
  ADD COLUMN "browser" TEXT,
  ADD COLUMN "browserVersion" TEXT,
  ADD COLUMN "platform" TEXT,
  ADD COLUMN "platformVersion" TEXT,
  ADD COLUMN "device" TEXT,
  ADD COLUMN "isMobile" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "isTablet" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "isDesktop" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "Message"
  ADD COLUMN "tokensIn" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "tokensOut" INTEGER NOT NULL DEFAULT 0;
