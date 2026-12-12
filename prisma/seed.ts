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

  const bots = await db.bot.findMany({
    select: { id: true, name: true, publicId: true },
    orderBy: { createdAt: "asc" },
  });

  const seededWorkflows: { bot: string; workflow: string }[] = [];
  for (const bot of bots) {
    const seeded = [
      await ensureGettingStartedWorkflow(bot.id),
      await ensureOrderStatusWorkflow(bot.id),
      await ensurePricingKeywordsWorkflow(bot.id),
    ];
    for (const workflow of seeded) {
      if (workflow) seededWorkflows.push({ bot: bot.name, workflow });
    }
  }

  console.log("\nSeed complete. Test accounts:\n");
  console.table([
    { role: "admin", ...ACCOUNTS.admin },
    { role: "agency (plan2)", ...ACCOUNTS.agency },
  ]);

  if (seededWorkflows.length > 0) {
    console.log("Workflow seeded:");
    console.table(seededWorkflows);
  } else if (bots.length === 0) {
    console.log("No chatbots yet — create one, then run `npm run db:seed` again.\n");
  } else {
    console.log("Every chatbot already has a conversation-start workflow.\n");
  }
  console.log("");
}

/**
 * Seeds the demo workflow used to test the engine and rich blocks:
 * message → ask name → ask email → ask phone → closing message with blocks.
 *
 * Idempotent: creates it when missing, and upgrades the older seeds to the
 * current version without touching custom workflows.
 */
async function ensureGettingStartedWorkflow(
  botId: string,
): Promise<string | null> {
  const existing = await db.workflow.findFirst({
    where: { botId, triggerType: "conversation_start" },
    select: { id: true, name: true, publishedVersion: true },
  });

  if (existing && existing.name !== "Getting started") return null;

  if (!existing) {
    await db.workflow.create({
      data: {
        botId,
        name: "Getting started",
        triggerType: "conversation_start",
        triggerDescription:
          "Runs when a visitor opens a new conversation, to collect their name, email and phone number.",
        requiredFields: ["name", "email", "phone"],
        active: true,
        version: 4,
        publishedVersion: 4,
        publishedAt: new Date(),
        steps: { create: gettingStartedSteps(4) },
      },
      select: { id: true },
    });
    return "Getting started (v4)";
  }

  if ((existing.publishedVersion ?? 0) >= 4) return null;

  // Keep older versions intact for runs already in flight, then publish
  // version 4 with contact save targets, short retry prompts and an
  // uncached link so the background preview update is visible.
  await db.workflowStep.createMany({
    data: gettingStartedSteps(4).map((step) => ({
      ...step,
      workflowId: existing.id,
    })),
  });
  await db.workflow.update({
    where: { id: existing.id },
    data: {
      version: 4,
      publishedVersion: 4,
      publishedAt: new Date(),
      active: true,
    },
  });

  return "Getting started (upgraded to v4)";
}

function gettingStartedSteps(version: number) {
  return [
    {
      version,
      key: "welcome",
      type: "message" as const,
      position: 0,
      config: {
        text: "Hi! I'd love to get to know you a little better. 👋",
      },
      nextKey: "ask_name",
    },
    {
      version,
      key: "ask_name",
      type: "ask" as const,
      position: 1,
      config: {
        field: "name",
        type: "name",
        label: "Name",
        prompt: "What's your name?",
        retryPrompt: "What's your name?",
        saveTo: { type: "contact_field", field: "firstName" },
      },
      nextKey: "ask_email",
    },
    {
      version,
      key: "ask_email",
      type: "ask" as const,
      position: 2,
      config: {
        field: "email",
        type: "email",
        label: "Email",
        prompt: "Thanks {name}! What's your email address?",
        retryPrompt: "What's your email address?",
        saveTo: { type: "contact_field", field: "email" },
      },
      nextKey: "ask_phone",
    },
    {
      version,
      key: "ask_phone",
      type: "ask" as const,
      position: 3,
      config: {
        field: "phone",
        type: "phone",
        label: "Phone",
        prompt: "Great — and your phone number?",
        retryPrompt: "What's your phone number?",
        saveTo: { type: "contact_field", field: "phone" },
      },
      nextKey: "thanks",
    },
    {
      version,
      key: "thanks",
      type: "end" as const,
      position: 4,
      config: {
        text: "Thanks {name}! We've saved your details and will be in touch soon. 🎉",
        reason: "details_collected",
        blocks: [
          {
            type: "text",
            text: "Thanks **{name}**! We've saved your details and will be in touch soon. 🎉",
          },
          {
            type: "image",
            url: "https://picsum.photos/seed/fusionbot/640/360",
            alt: "Welcome to FusionBot",
          },
          {
            type: "card",
            card: {
              title: "Your details",
              subtitle: "Saved successfully",
              text: "Name: {name}\nEmail: {email}\nPhone: {phone}",
              imageUrl: "https://picsum.photos/seed/fusionbot-card/480/240",
              buttons: [
                {
                  label: "Open our website",
                  action: "url",
                  url: "https://nextjs.org",
                },
                {
                  label: "See pricing",
                  action: "reply",
                  value: "Show me pricing",
                },
              ],
            },
          },
          {
            type: "link",
            url: "https://developer.mozilla.org/en-US/",
          },
          {
            type: "typing_delay",
            delayMs: 700,
          },
          {
            type: "quick_replies",
            text: "What would you like to do next?",
            replies: ["Book a demo", "Talk to a human", "Show me pricing"],
          },
        ],
      },
      nextKey: null,
    },
  ];
}

async function ensureOrderStatusWorkflow(botId: string): Promise<string | null> {
  const existing = await db.workflow.findFirst({
    where: { botId, name: "Order status" },
    select: { id: true },
  });
  if (existing) return null;

  await db.workflow.create({
    data: {
      botId,
      name: "Order status",
      triggerType: "intent",
      triggerDescription:
        "Visitor asks about the status, delivery or shipment of an order.",
      requiredFields: [
        {
          name: "order_id",
          description: "The customer's order number (4 to 10 digits).",
          type: "custom",
          pattern: "^\\d{4,10}$",
          prompt: "What's your order number?",
          retryPrompt: "Please type the 4 to 10 digit order number.",
        },
      ],
      active: true,
      version: 1,
      publishedVersion: 1,
      publishedAt: new Date(),
      steps: {
        create: [
          {
            version: 1,
            key: "status",
            type: "message",
            position: 0,
            config: {
              text: "Order {order_id} is on its way 🚚",
              blocks: [
                { type: "text", text: "Order {order_id} is on its way 🚚" },
                {
                  type: "card",
                  card: {
                    title: "Delivery update",
                    subtitle: "Order #{order_id}",
                    text: "Good news — your parcel has left our warehouse and is on its way to you.",
                    imageUrl:
                      "https://picsum.photos/seed/fusionbot-delivery/480/240",
                    buttons: [
                      {
                        label: "Talk to a human",
                        action: "reply",
                        value: "Talk to a human",
                      },
                    ],
                  },
                },
              ],
            },
            nextKey: "done",
          },
          {
            version: 1,
            key: "done",
            type: "end",
            position: 1,
            config: {},
            nextKey: null,
          },
        ],
      },
    },
  });

  return "Order status (intent)";
}

/**
 * Small keyword workflow so keyword routing can be tested without the builder.
 * "Show me pricing" (the seeded quick reply) matches it without any AI call.
 */
async function ensurePricingKeywordsWorkflow(
  botId: string,
): Promise<string | null> {
  const existing = await db.workflow.findFirst({
    where: { botId, name: "Pricing questions" },
    select: { id: true },
  });
  if (existing) return null;

  await db.workflow.create({
    data: {
      botId,
      name: "Pricing questions",
      triggerType: "keyword",
      triggerDescription: "Visitor asks how much the product or plans cost.",
      keywordMode: "contains",
      keywords: ["pricing", "price", "how much", "cost", "plans"],
      requiredFields: [],
      active: true,
      version: 1,
      publishedVersion: 1,
      publishedAt: new Date(),
      steps: {
        create: [
          {
            version: 1,
            key: "plans",
            type: "message",
            position: 0,
            config: {
              text: "Our plans start at €19/month.",
              blocks: [
                {
                  type: "text",
                  text: "Our plans start at **€19/month** — cancel anytime.",
                },
                {
                  type: "list",
                  items: [
                    {
                      title: "Starter",
                      description: "€19/month · 1 chatbot",
                      value: "Starter plan",
                    },
                    {
                      title: "Growth",
                      description: "€49/month · 5 chatbots",
                      value: "Growth plan",
                    },
                    {
                      title: "Agency",
                      description: "€99/month · unlimited",
                      value: "Agency plan",
                    },
                  ],
                },
                {
                  type: "quick_replies",
                  text: "Want a walkthrough?",
                  replies: ["Book a demo", "Talk to a human"],
                },
              ],
            },
            nextKey: "done",
          },
          {
            version: 1,
            key: "done",
            type: "end",
            position: 1,
            config: {},
            nextKey: null,
          },
        ],
      },
    },
  });

  return "Pricing questions (keyword)";
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$disconnect();
  });
