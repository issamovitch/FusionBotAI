-- Admin replies from the dashboard.
ALTER TYPE "MessageRole" ADD VALUE IF NOT EXISTS 'admin';

ALTER TABLE "Message" ADD COLUMN "senderName" TEXT;
