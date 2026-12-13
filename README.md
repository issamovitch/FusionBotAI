# FusionBot AI

AI chatbot SaaS for local businesses. This repo follows `SPEC.md` and is being
built one feature at a time.

**Current status: Features 1-4 complete** (auth, JVZoo IPN, bot from
a website URL).

---

## Stack

- **Next.js 16** (App Router, Turbopack) + **TypeScript**
- **Tailwind CSS v4**
- **Prisma ORM** + **PostgreSQL**
- **JWT sessions** (`jose`) in an httpOnly cookie, bcrypt password hashing
- **SMTP** email via `nodemailer`
- Crawl + embedding work runs inside the Next.js server via `after()` (no
  separate worker or job queue)
- **pgvector** for chunk embeddings (`vector(1536)`), sized by `EMBED_DIM`

> The `pgvector` extension must be installed for your PostgreSQL server (the
> SQL migration creates the extension itself). See **pgvector on Windows** under
> Local setup.

---

## Local setup

Requirements: Node 20.9+ and PostgreSQL 16+ with the **pgvector** extension
available (PostgreSQL 18 on this machine).

```bash
# 1. Install dependencies
npm install

# 2. Environment
copy .env.example .env      # Windows
# cp .env.example .env      # macOS/Linux
# then fill DATABASE_URL, SESSION_SECRET, ENCRYPTION_KEY, one of GEMINI_API_KEY
# / OPENAI_API_KEY (see AI providers below) and the LLM_* embedding vars

# 3. Create the database (if it does not exist)
#    psql -U postgres -c "CREATE DATABASE fusionbot;"

# 4. Apply migrations and seed test accounts
#    (the migration runs CREATE EXTENSION IF NOT EXISTS vector)
npm run db:migrate
npm run db:seed

# 5. Run the app
npm run dev
```

App: <http://localhost:3000>

### AI providers

Every LLM call in the app goes through one interface
(`src/lib/ai/types.ts`): normal knowledge-base answers, intent routing with
workflow tools, the escape/cancel check and embeddings.

| Variable | Default | Purpose |
|---|---|---|
| `AI_PROVIDER` | `gemini` | Legacy app-wide provider (chatbots choose per bot) |
| `GEMINI_API_KEY` | — | Gemini API key |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Legacy app-wide Gemini model id |
| `OPENAI_API_KEY` | — | OpenAI API key (powers Free mode) |
| `OPENAI_MODEL` | `gpt-6-luna` | Legacy app-wide OpenAI model id |
| `AI_FREE_REPLIES_MONTHLY_CAP` | `300` | Free AI replies per chatbot per month |

Chatbots ignore the `*_MODEL` variables: every bot picks an access option from
the dashboard catalog (see below), and the API key of its provider is what
matters.

**The Model dropdown has four access options, in this order:**

| Option | Model | Key | Counted against the free quota |
|---|---|---|---|
| Free (included) | `gpt-6-luna` | Platform `OPENAI_API_KEY` | Yes |
| OpenAI GPT-6 Luna (your key) | `gpt-6-luna` | The agency's own key | No — Unlimited |
| Gemini Flash-Lite (your key) | `gemini-3.5-flash-lite` | The agency's own key | No — Unlimited |
| GLM Flash (your key, free) | `glm-4.7-flash` | The agency's own Z.ai key | No — Unlimited |

New bots start on **Free (included)**, the default. Free mode never falls back
to another provider.

**Free replies:** every free bot gets `AI_FREE_REPLIES_MONTHLY_CAP` AI-generated
replies per rolling month (default 300). The month is anchored to the bot's
creation day, so a bot created on the 14th resets on the 14th. Only
AI-generated answers count: workflow messages, keyword routes and visitor
messages never touch the quota, and free replies are capped at
`FREE_REPLY_MAX_OUTPUT_TOKENS` output tokens each. At 80% and at 100% the owner
gets a dashboard alert and an email. At the cap, workflows and keyword replies
keep working; the AI path returns the bot's fallback message, and the dashboard
shows “Free limit reached. Add your own API key for unlimited replies.” The
dashboard reports usage as `112 / 300 free AI replies this month · resets 14 Jan`.

**Own-key options:** the key is required, checked with a cheap test call before
saving, encrypted with `ENCRYPTION_KEY` (AES-256-GCM), and only a `••••1234`
mask is ever sent back to the browser. A `429` (quota/rate limit) does not block
saving: it proves the key was accepted, and Z.ai never reports remaining quota.
Own-key bots show **Unlimited** and are billed by the provider. If the key fails,
there is **no** fallback to a platform key: the failure is recorded in the
dashboard and emailed to the owner, and visitors get the bot's fallback message.

**Switching a bot's access:** open its Configurations tab, choose the option and
save. No rebuild or migration is needed; the workflow engine only sees
provider-neutral decisions.

**Identical behaviour:** all providers receive the same routing instructions,
workflow tool schemas and escape-check JSON schema from
`src/lib/ai/routing.ts`, and their output is parsed by the same zod validators.
Routing decisions, extracted fields and `tokensIn` / `tokensOut` stored on
messages are therefore the same.

**Embeddings are fixed:** the knowledge base always uses `EMBED_MODEL` through
`LLM_BASE_URL` / `LLM_API_KEY`, independently of `AI_PROVIDER`. Switching chat
providers never invalidates the stored `vector(1536)` chunks.

**Model prices:** `gpt-6-luna` costs **$0.10 / 1M input and $0.50 / 1M output**
(standard, short context; cached input $0.01), and ground Gemini Flash-Lite
(`gemini-3.5-flash-lite`) costs **$0.30 / 1M input and $2.50 / 1M output**
(standard). Both support function calling. Z.ai's `glm-4.7-flash` is free with a
Z.ai key, with daily limits and variable latency. Prices checked on 2026-12-12 at
<https://developers.openai.com/api/docs/pricing> and
<https://ai.google.dev/gemini-api/docs/pricing>. Change the offering in
`src/lib/ai/models.ts` (and run the bot-resolution tests).

The provider-agnostic routing paths are covered by `npm test` with mocked
clients (chat, intent tool calls, extracted fields, escape JSON, fallback
chain, per-bot key usage and key validation).

### Workflow builder

The **Flows** page (`/dashboard/chatbots/[id]/flows`) lists every workflow with
its trigger in one short label (`Keyword · demo`, `AI intent · “…”`,
`Conversation start`), active state, step count and last edit time, plus
duplicate and delete actions. A **Trigger conflict** badge appears when two
active flows would compete: the same keyword, two conversation-start flows, or
very similar AI intent descriptions.

Opening one shows a React Flow canvas (`@xyflow/react`):

- add steps from the palette (drag or click): message, ask, condition, go-to,
  end; connect handles, move nodes, zoom, minimap and **Auto layout**;
- every flow starts from a virtual **Start** node. Clicking it edits the
  trigger: type (conversation start / AI intent / keyword), the intent
  description, keywords and matching mode, and the required fields collected
  before the first step;
- the right panel edits the selected step. Messages support every Phase 2 block
  with drag reordering and a live preview through the shared renderer; Ask
  supports text/name/email/phone/number/custom-regex, error and retry prompts
  and saving to a variable, contact field or custom attribute; Condition
  branches are variable + operator + value with an `else` port; Go-to picks a
  workflow of the same bot.

There are no drafts or versions: one **Save** button stores the flow and it is
live immediately. Save validates the graph first — unreachable steps, dead ends,
missing config, invalid regex, go-to loops and trigger conflicts — and blocks
with the errors shown on the nodes when something is wrong. The header shows
"Saved" briefly after a successful save and warns about unsaved changes when you
leave the builder, switch tabs or close the page.

Visitors already inside a flow continue with the updated steps; if the step they
are on was deleted, the run ends safely (cancelled, reason `step_removed`) and
their next message is handled normally.

The workflow name and the active toggle live in the builder's **Settings**
panel (click the canvas). Custom attributes are managed in the **Variables**
tab; a delete warns with the workflows that use the attribute and removes the
stored values from every contact of the bot.

Every API route is scoped with `findOwnedBot`, so only the bot's agency (or an
admin) can read or edit a workflow. Canvas positions are stored on
`WorkflowStep.x/y`; migration `20261213120000_workflow_single_save` collapses
drafts/snapshots into one saved copy per flow and keeps the latest edited graph.

### Test chat and run logs

A **Test chat** is available from the chatbot header (floating panel) and inside
the builder's canvas (overlay), for the bot owner and admins only. It runs the
real engine and the bot's AI settings against the **saved flow**, exactly like a
visitor; save your changes before testing them. **Reset** starts a fresh
conversation.

Test conversations use one reusable contact per bot (`channel = "test"`,
`visitorId = "dashboard-test"`). They are marked as test: no free-reply metering,
no alerts or emails, no realtime broadcasts, and they never appear in Contacts,
contact counts or stats. The public `/api/chat` and `/api/chat/workflow` routes
reject the reserved `test` channel.

Every bot reply has a small **Why** disclosure: whether a workflow ran, which
one, the trigger (keyword, conversation start, AI intent, button,
cancel/re-route), the matched keyword or the AI's reason, extracted and missing
fields, each step's input/output, the model and the routing tokens. Replies are
rendered with the same rich-block renderer as the widget, so buttons and cards
are clickable in the test panel. While a test runs inside the builder, the
current step and the path taken are highlighted on the canvas (emerald nodes and
edges, **Running** badge on the waiting step).

The Flows tab has a **Workflows / Run logs** switch. Run logs list each run with
contact, workflow, status, start time and duration, filtered by
workflow, status and date range. Clicking a run opens a timeline with the routing
decision, each step's input/output/variables and errors, and a link to the
conversation on the contact page. The contact page lists that contact's workflow
runs with links back to the timelines (`?runs=1&run=<id>`). Test runs are
excluded from run logs.

Logs are kept for `WORKFLOW_RUN_LOG_RETENTION_DAYS` (default 30, clamped 1–365).
A single fire-and-forget cleanup runs at most once per day from the chat, test
chat and run-log routes: it deletes older runs (cascading their step logs) and
older test-chat messages.

### pgvector on Windows (PostgreSQL 18, no Docker)

Windows has no pgvector binaries: compile it once per PostgreSQL install.

```powershell
# 1. C++ build tools (Administrator)
winget install --id Microsoft.VisualStudio.2022.BuildTools -e --source winget `
  --override "--wait --passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"

# 2. In "x64 Native Tools Command Prompt for VS 2022" as Administrator
set "PGROOT=C:\Program Files\PostgreSQL\18"
cd %TEMP%
git clone --branch v0.8.7 https://github.com/pgvector/pgvector.git
cd pgvector
nmake /F Makefile.win
nmake /F Makefile.win install
```

Then enable it in the app database (no server restart needed):

```powershell
& "C:\Program Files\PostgreSQL\18\bin\psql.exe" -U postgres -d fusionbot `
  -c "CREATE EXTENSION IF NOT EXISTS vector;"
```

`EMBED_DIM` must stay `1536` to match the `Chunk.embedding` column; changing it
requires altering the column first (the error message includes the SQL).

### Test accounts (created by `npm run db:seed`)

| Role | Email | Password | Plan |
|---|---|---|---|
| Admin | `admin@fusionbot.test` | `Admin123!` | — |
| Agency | `agency@fusionbot.test` | `Agency123!` | plan2 |

The login page shows a **Test accounts** panel in development. Click a row to
fill the form.

---

## What Feature 1 includes

### Auth flows

- Email + password sign-in, bcrypt (cost 12), generic error messages, timing
  equalised for unknown emails.
- Signed JWT session (`HS256`, 7 days) stored in an `fb_session` cookie:
  `httpOnly`, `SameSite=Lax`, `Secure` in production.
- Role-based access (`admin`, `agency`):
  - `src/proxy.ts` performs optimistic redirects (Next 16's replacement for
    middleware). It only gates `/dashboard/*`.
  - `/login` and `/forgot-password` check the session against the database
    themselves, so a revoked or stale cookie can never bounce a visitor
    between `/login` and `/dashboard`.
  - `requireUser` / `requireRole` re-check the database on the server.
  - API routes use `apiUser(...)` and return `401` / `403`.
- Forgot-password email with a single-use, SHA-256-hashed token that expires
  after 1 hour.
- Resetting a password bumps `User.sessionVersion`, revoking every existing
  session for that user.
- Login rate limit: 10 attempts / 15 min / IP. Forgot: 5 / 15 min. Reset:
  10 / 15 min. Register: 10 / 15 min. (In-memory, single process.)
- JVZoo buyers sign up at `/register` with the email from their purchase; the
  API rejects it unless a verified, processed `SALE` exists for that email.
- Any signed-in user can change their password at `/dashboard/password`; the
  current password is required and every other session is revoked.
- Dashboard shell: a fixed dark sidebar with role-aware navigation, quick
  actions and the signed-in account, a sticky topbar with the current page and
  a link to the public site, and a mobile drawer. Content keeps its cards and
  tables.

### Routes

| Route | Description |
|---|---|
| `/login` | Sign in |
| `/register` | JVZoo buyer sign-up (requires a paid SALE) |
| `/forgot-password` | Request a reset link |
| `/reset-password?token=…` | Set a new password |
| `/dashboard` | Session + account overview (all roles) |
| `/dashboard/users` | Admin-only user management (create, edit, delete) |
| `/dashboard/password` | Change password (any signed-in user) |
| `POST /api/auth/login` | Sign in, sets the cookie |
| `POST /api/auth/register` | Claim a JVZoo purchase, sets the cookie |
| `POST /api/auth/logout` | Clears the cookie |
| `GET /api/auth/me` | Current session as JSON |
| `GET/POST /api/users` | Admin: list accounts / create an account |
| `PATCH/DELETE /api/users/[id]` | Admin: edit / delete an account |
| `POST /api/auth/forgot-password` | Sends the reset email |
| `POST /api/auth/reset-password` | Consumes the token, updates password |
| `POST /api/auth/change-password` | Verify current password, set a new one |
| `GET /api/health` | DB connectivity check |
| `POST /api/jvzoo/ipn` | JVZoo JVZIPN listener (Feature 2) |
| `/dev/jvzoo` | Dev-only IPN simulator (404 in production) |
| `/dashboard/chatbots` | Chatbots: admin sees all, agency sees its own. Create/edit in a modal |
| `/dashboard/chatbots/[id]` | Chatbot settings: name, welcome message, logo, language/dialect, model, API key, system instructions, fallback, advanced |
| `/dashboard/chatbots/[id]/contacts` | Visitors (contacts) of one chatbot: show, delete, refresh |
| `/dashboard/chatbots/[id]/contacts/[contactId]` | Contact profile (name, email, phone, language, gender, notes, browser metadata) + its messages |
| `/chatbot/[publicId]` | Public chat page (standalone, also loaded in the widget iframe) |
| `/widget.js` | Embeddable launcher: circular button + lazy iframe, state in localStorage |
| `/api/widget/[publicId]` | Public widget config (no auth, CORS `*`) |
| `/api/widget/[publicId]/logo` | Public chatbot logo (data URL served as an image) |
| `/api/widget/[publicId]/visit` | Visitor tracking: upserts a `Contact` (`botId` + `channel` + `visitorId`) |
| `POST /api/chat` | Public chat: `{ botId, visitorId, message, channel }` → Gemini reply (server-side key) |
| `/dashboard/bots` | Agency's bots: create from URL, retrain |
| `GET/POST /api/chatbots` | List chatbots / create one |
| `PATCH/DELETE /api/chatbots/[id]` | Edit a chatbot (short form or full settings) / delete it |
| `GET /api/chatbots/[id]/contacts` | List a chatbot's visitor contacts |
| `PATCH/DELETE /api/chatbots/[id]/contacts/[contactId]` | Edit name/email or delete a contact |
| `GET/POST /api/bots` | List the agency's bots / create one + start the crawl |
| `POST /api/bots/[id]/retrain` | Re-queue the crawl for one bot (agency) |

### Admin user management

- `/dashboard/users` (admin only; the old `/dashboard/admin` redirects there)
  lists every account with role, plan, bot count, join date and last sign-in.
  The role chips and search box filter the table.
- **New user** creates an account with role `admin` or `agency` and an optional
  plan (`planSource: admin`).
- **Edit** changes email, role and plan, and optionally sets a new password for
  another account. Password and role changes bump `sessionVersion`, signing that
  user out of other devices. Admins cannot change their own role or password
  from this page (use **Change password**).
- **Delete** asks for confirmation and removes the account. Deleting an agency
  also removes its bots, chats and leads (schema cascades); the dialog spells
  this out. Admins cannot delete their own account.
- `/api/users` (`GET`, `POST`) and `/api/users/[id]` (`PATCH`, `DELETE`) check the
  admin role server-side; the table updates from the API responses.

### Manual test checklist

1. Open `/dashboard` while signed out → redirected to
   `/login?next=%2Fdashboard`.
2. Sign in as **agency** → lands on `/dashboard`; `/dashboard/users` redirects
   back to `/dashboard`.
3. Sign out. Sign in as **admin** → `/dashboard/users` lists all accounts. Create
   a user, edit its role/plan, then delete it.
4. Sign out. Open `/forgot-password`, submit the agency email.
   With no SMTP configured, the UI shows a **Dev shortcut** link.
5. Open the link, set a new password → sign in with it. The old password fails
   and any previous session now returns `401` from `/api/auth/me`.
6. Submit a valid reset token twice → the second use is rejected.
7. Open `/register` with an email that has no JVZoo SALE → rejected. Send a
   `SALE` from `/dev/jvzoo` for another email, then register with it → the plan
   is applied and you land on `/dashboard`.

> **Dev email fallback:** when `SMTP_HOST` is empty, reset emails are logged to
> the server console and the API returns `devResetUrl` in non-production. Set
> the SMTP vars in `.env` to send real email.

---

## What Feature 2 includes

### JVZoo IPN — `POST /api/jvzoo/ipn`

Configure in `.env` (JVZoo: My Account → Seller Information for the secret,
product editor → Advanced Settings → External Program Integration for the URL):

| Variable | Meaning |
|---|---|
| `JVZ_SECRET` | JVZIPN secret key |
| `JVZ_PLAN1_ID` | JVZoo product id → `plan1` |
| `JVZ_PLAN2_ID` | JVZoo product id → `plan2` |
| `JVZ_PLAN3_ID` | JVZoo product id → `plan3` |

Local dev defaults are `1001`, `1002`, `1003` and `dev-jvzoo-secret-change-me`.

**Signature** — official JVZIPN cipher: drop `cverify`, sort the remaining field
names, concatenate every value followed by `|`, append `JVZ_SECRET`, SHA-1 the
result and compare the first 8 uppercase hex characters. Unverified calls get
`401` (JVZoo retries non-200s for 72h) and are still logged.

**Events**

| `ctransaction` | Effect |
|---|---|
| `SALE` | Creates an `agency` user (or upgrades an existing one) with the plan from `cproditem`. No email is sent; the buyer registers at `/register` with the same email. Existing agencies are never downgraded. |
| `BILL` | Keeps/updates `plan3` and extends hosted AI; does not sign the buyer out. |
| `CANCEL-REBILL` | Disables `plan3` (account and data are kept). |
| `RFND` / `CGBK` / `INSF` | Clears the plan and hosted-AI date; account and data are kept. |
| `UNCANCEL-REBILL` | Re-applies the product's plan. |

`hostedAiUntil` is 12 months for `plan1`/`plan2` and rolls forward 35 days per
`plan3` rebill. Plan changes bump `sessionVersion`, so stale sessions get fresh
claims (or are revoked on a downgrade).

**Idempotency** — every call is written to `JvzooTxn` with a unique `eventKey`
(SHA-256 of the payload without `cverify`). JVZoo retries the identical POST, so
a repeat returns `200 { duplicate: true }` with no side effects. Rows left as
`received` or `failed` are retried, so a fixed configuration recovers.

**Simulator** — open `http://localhost:3000/dev/jvzoo`, pick an event and
product, then send (optionally twice) to test processing and idempotency.
Inspect rows with `npm run db:studio` → `JvzooTxn`.

**Registration** — a `SALE` only stores the buyer email, plan and hosted-AI
window (the stored password is random and never disclosed). The buyer then
opens `/register`, enters that email and a password, and the API checks for a
verified, processed `SALE` before applying the plan and signing them in. A
second registration for an account that has already signed in returns `409`;
so does a purchase whose plan was refunded or cancelled.

---

## What Feature 3 includes

### Agency workspace

- Every bot belongs directly to an agency account; there is no separate
  business entity or business login.
- `/dashboard/bots` lists the agency's bots with a create form and retrain.
- Admins use `/dashboard/users`; agencies use `/dashboard/bots`.
- Agency queries always filter `agencyId = session.user.id`, so another
  agency's bot returns **404**, never 403.

### Manual test checklist

1. Sign in as **agency** → **Bots** → create a bot from a URL.
2. Sign in as **admin** → `/dashboard/bots` redirects away; the Users page is
   the admin workspace.
3. As one agency, another agency's bot id returns **404** on retrain.

---

## What Feature 4 includes

### Create a bot from a URL

- The **Bots** page has a create form: bot name plus the website URL.
- `POST /api/bots` (agency only) normalizes the URL, runs the SSRF guard,
  creates the bot with `status: crawling` and schedules the crawl with `after()`
  from `next/server`. The response returns immediately. The plan's bot limit is
  enforced server-side before anything is written (`plan1` 3, `plan2` 10,
  `plan3` unlimited, no plan = 0).
- `GET /api/bots` returns the agency's bots for polling.

### Crawl → chunk → embed (inside the server)

`src/lib/bots/crawl-bot.ts` runs after the response is sent:

1. crawls the start URL and same-domain links: max 30 pages, robots.txt
   respected, 15s per page, 3 pages in parallel;
2. strips scripts/nav/footer and extracts readable text plus the page `<title>`;
3. chunks at ~800 tokens with ~100-token overlap (4 chars/token estimate) and
   prefixes every chunk with the page title;
4. requests embeddings from `${LLM_BASE_URL}/embeddings` with `EMBED_MODEL` and
   `dimensions: EMBED_DIM`, 16 inputs per request, retrying 429/5xx;
5. swaps the bot's chunks inside one transaction (`vector(1536)` rows), then
   sets `status: ready` with page/chunk counts.

Errors set `status: failed` and `lastError` (shown on the page); click
**Retrain** to try again. Old chunks stay in place until a retrain fully
succeeds.

### Status + retrain

- States: **crawling**, **ready**, **failed** (with the error). `queued` remains
  only for pre-upgrade rows and is shown as waiting.
- The page polls every 3 seconds while a crawl is in flight and stops once it
  settles. Progress shows pages read while crawling.
- **Retrain** starts a new crawl (`POST /api/bots/[id]/retrain`). Only one crawl
  per bot can run: the status change is an atomic claim, so repeated clicks
  return `alreadyCrawling: true` and do not start a second crawl.
- On server start, `src/instrumentation.ts` marks bots left in `crawling` (or
  legacy `queued`) as **failed** with `Interrupted, click Retrain`.

### SSRF protection

`src/lib/crawl/ssrf.ts` rejects non-http(s) URLs, URLs with credentials,
`localhost`/`.local`/`.internal`, and any hostname that resolves to loopback,
private, CGNAT, link-local/metadata, multicast or reserved addresses —
including IPv4-mapped IPv6 (`::ffff:127.0.0.1`). Each redirect hop is validated
again and capped at 5 redirects.

### Manual test checklist

1. Sign in as **agency** → **Bots** → create a bot for
   `https://example.com`; it starts as **crawling** and the request returns
   immediately.
2. Wait (no worker or second terminal needed): it becomes **ready** with page
   and chunk counts.
3. Try `http://localhost:3000`, `http://169.254.169.254` and `file:///...`:
   each returns `400` and no bot is created.
4. Press **Retrain** and click it again while the crawl runs: the second call
   reports `alreadyCrawling`, and the chunk count stays the same after the
   crawl finishes (no duplicates).
5. Sign in as **admin**: `/dashboard/bots` redirects away (agency-only).

---

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start the dashboard + API |
| `npm run build` | Production build |
| `npm start` | Start the production server |
| `npm run db:migrate` | Create/apply a dev migration |
| `npm run db:deploy` | Apply migrations in production |
| `npm run db:seed` | Seed the test accounts |
| `npm run db:studio` | Prisma Studio |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint |

---

## Project layout

```
prisma/
  schema.prisma        # User, Bot, Contact, Message, Lead, ...
  seed.ts              # test accounts
  migrations/
src/
  app/
    (auth)/            # login, register, forgot-password, reset-password
    api/auth/...       # auth route handlers
    api/bots/...       # list/create + retrain
    api/chatbots/...   # chatbot management CRUD
    api/dev/...        # dev-only simulator endpoints
    api/health/
    api/jvzoo/ipn/     # JVZoo JVZIPN listener
    api/users/         # admin user CRUD
    dashboard/         # protected shell, overview, chatbots, bots, users
    dev/jvzoo/         # dev-only IPN simulator page
    page.tsx           # public landing page
  components/          # logo, auth forms, landing, bots, users, dev tools
  lib/
    ai/embeddings.ts   # OpenAI-compatible embeddings (EMBED_DIM, no key logging)
    bots/crawl-bot.ts  # after() crawl task: crawl, chunk, embed, swap chunks
    crawl/             # ssrf, robots, extract, chunk, crawlSite
    auth-guard.ts      # requireUser / requireRole / apiUser
    db.ts              # Prisma singleton (server-only)
    email.ts           # SMTP + dev console fallback
    jvzoo.ts           # cverify, event key, product → plan mapping
    password.ts        # bcrypt
    password-reset.ts  # single-use reset tokens + reset URLs
    plans.ts           # plan1/plan2/plan3 limits
    request.ts         # client IP + rate limiter
    session.ts         # DB-verified session (React cache)
    users.ts           # admin user row shape + Prisma select
    session-token.ts   # JWT sign/verify + cookie options
  proxy.ts             # optimistic route protection (Next 16)
  instrumentation.ts   # startup: fail interrupted crawls
```

### Schema note

Bots belong directly to an agency (`Bot.agencyId`). The old `Business` model,
`User.agencyId` / `User.businessId`, and the `business` role were removed in
`20261208180000_remove_business_entity`.

`Chunk.embedding` is `Unsupported("vector(1536)")`: Prisma cannot type it, so
all `Chunk` reads/writes use raw SQL (`::vector`) in the crawl task. No HNSW
index is declared yet — add it when retrieval (Feature 6) needs it, in a
migration so Prisma does not report drift.

The old `Job` table and `JobStatus` enum were removed in
`20261128235500_drop_job_queue`; crawls no longer go through a queue.

---

## Production notes

- Set a strong `SESSION_SECRET` and `ENCRYPTION_KEY` (never commit `.env`).
- Install pgvector **before** `npm run db:deploy`: the Feature 4 migration runs
  `CREATE EXTENSION IF NOT EXISTS vector` and fails without
  `vector.control`/`vector.dll` in the PostgreSQL install.
- Run `next start` under PM2 behind Apache + HTTPS:
  `pm2 start ecosystem.config.cjs && pm2 save`. Crawls run in the same process
  via `after()`, so there is no separate worker to start.
- Upgrading an existing VPS: remove the old worker process with
  `pm2 delete fusionbot-worker` (then `pm2 save`); it is no longer used.
- PM2 sends `SIGINT` on restart/redeploy and waits up to 30 seconds
  (`kill_timeout`) for in-flight `after()` crawls to finish. If the process is
  killed harder, the next server start marks the interrupted bot as failed.
- `EMBED_DIM` must match the `Chunk` column (1536). Changing the embedding
  provider/model is fine as long as it can return that dimension.
- `APP_URL` must be the public origin so reset links point to
  `https://app.fusionbotai.com`.
- `npm audit` currently reports advisories in Prisma **CLI** dev dependencies
  (`@prisma/config` → `effect`, `deepmerge-ts`). The generated
  `@prisma/client` runtime used by the app is unaffected; fixing them requires
  the Prisma 7/8 major upgrade.

---

## Next up

Feature 5: **Chat API** — `POST /api/chat/:publicId` retrieves the top 4 chunks
with pgvector cosine distance, builds a facts-only prompt, calls the LLM, saves
the messages, counts usage and rate limits by IP (20 messages / 10 minutes).
