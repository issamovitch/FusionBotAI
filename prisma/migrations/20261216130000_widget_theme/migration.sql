-- Per-chatbot widget appearance (Style tab) and custom CSS.
ALTER TABLE "Bot" ADD COLUMN "themeMode" TEXT NOT NULL DEFAULT 'light';
ALTER TABLE "Bot" ADD COLUMN "themeFont" TEXT NOT NULL DEFAULT 'system';
ALTER TABLE "Bot" ADD COLUMN "themeSubtitle" TEXT NOT NULL DEFAULT 'Online';
ALTER TABLE "Bot" ADD COLUMN "launcherIconUrl" TEXT;
ALTER TABLE "Bot" ADD COLUMN "launcherPosition" TEXT NOT NULL DEFAULT 'right';
ALTER TABLE "Bot" ADD COLUMN "themeCorners" TEXT NOT NULL DEFAULT 'rounded';
ALTER TABLE "Bot" ADD COLUMN "themeSize" TEXT NOT NULL DEFAULT 'normal';
ALTER TABLE "Bot" ADD COLUMN "customCss" TEXT;
