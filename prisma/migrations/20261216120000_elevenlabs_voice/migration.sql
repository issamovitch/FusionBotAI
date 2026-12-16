-- Per-chatbot ElevenLabs voice settings (API key stored encrypted by the app).
ALTER TABLE "Bot" ADD COLUMN "elevenlabsApiKey" TEXT;
ALTER TABLE "Bot" ADD COLUMN "elevenlabsVoiceId" TEXT;
ALTER TABLE "Bot" ADD COLUMN "elevenlabsTtsEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Bot" ADD COLUMN "elevenlabsSttEnabled" BOOLEAN NOT NULL DEFAULT false;
