import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const db = new PrismaClient();

const ACCOUNTS = {
  admin: { email: "admin@fusionbot.test", password: "Admin123!" },
  agency: { email: "agency@fusionbot.test", password: "Agency123!" },
} as const;

async function main() {
  const [adminHash, agencyHash] = await Promise.all([
    bcrypt.hash(ACCOUNTS.admin.password, 12),
    bcrypt.hash(ACCOUNTS.agency.password, 12),
  ]);

  await db.user.upsert({
    where: { email: ACCOUNTS.admin.email },
    update: {
      passwordHash: adminHash,
      role: "admin",
      plan: null,
      planSource: "seed",
    },
    create: {
      email: ACCOUNTS.admin.email,
      passwordHash: adminHash,
      role: "admin",
      planSource: "seed",
    },
  });

  await db.user.upsert({
    where: { email: ACCOUNTS.agency.email },
    update: {
      passwordHash: agencyHash,
      role: "agency",
      plan: "plan2",
      planSource: "seed",
      hostedAiUntil: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
    },
    create: {
      email: ACCOUNTS.agency.email,
      passwordHash: agencyHash,
      role: "agency",
      plan: "plan2",
      planSource: "seed",
      hostedAiUntil: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
    },
  });

  const botCount = await db.bot.count();

  console.log("\nSeed complete. Test accounts:\n");
  console.table([
    { role: "admin", ...ACCOUNTS.admin },
    { role: "agency (plan2)", ...ACCOUNTS.agency },
  ]);
  if (botCount === 0) {
    console.log("No chatbots yet — create one from the dashboard.\n");
  } else {
    console.log(`Chatbots in the database: ${botCount}.\n`);
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$disconnect();
  });
