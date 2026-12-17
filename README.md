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

**Magic Link demo origin:** set `DEMO_URL` to a separate origin that points to
the same Next.js app. Locally use `http://127.0.0.1:3000` (the browser treats
`127.0.0.1` as a different origin than `localhost`); in production use e.g.
`https://demo.fusionbotai.com`. Generated Magic Link URLs always use
`DEMO_URL`.

### AI providers

Every LLM call in the app goes through one interface
(`src/lib/ai/types.ts`): normal chat answers, a cheap key-validation call and
embeddings.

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
AI-generated answers count: visitor messages never touch the quota, and free
replies are capped at `FREE_REPLY_MAX_OUTPUT_TOKENS` output tokens each. At 80%
and at 100% the owner gets a dashboard alert and an email. At the cap the AI path
returns the bot's fallback message, and the dashboard shows “Free limit reached.
Add your own API key for unlimited replies.” The dashboard reports usage as
`112 / 300 free AI replies this month · resets 14 Jan`.

**Own-key options:** the key is required, checked with a cheap test call before
saving, encrypted with `ENCRYPTION_KEY` (AES-256-GCM), and only a `••••1234`
mask is ever sent back to the browser. A `429` (quota/rate limit) does not block
saving: it proves the key was accepted, and Z.ai never reports remaining quota.
Own-key bots show **Unlimited** and are billed by the provider. If the key fails,
there is **no** fallback to a platform key: the failure is recorded in the
dashboard and emailed to the owner, and visitors get the bot's fallback message.

**Switching a bot's access:** open its Configurations tab, choose the option and
save. No rebuild or migration is needed.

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

The provider paths are covered by `npm test` with mocked clients (chat text and
tokens, fallback chain, per-bot key usage and key validation).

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
    middleware). It gates `/dashboard/*`, restricts the separate `DEMO_URL`
    origin to demo pages and public widget endpoints, and redirects old
    `/demo/*` links from the main origin to `DEMO_URL`.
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
| `/dashboard/chatbots/[id]` | Chatbot settings: name, welcome message, language/dialect, model, API key, system instructions, fallback, advanced |
| `/dashboard/chatbots/[id]/style` | Style tab: widget theme form, live preview, custom CSS |
| `/dashboard/chatbots/[id]/contacts` | Visitors (contacts) of one chatbot: show, delete, refresh |
| `/dashboard/chatbots/[id]/contacts/[contactId]` | Contact profile (name, email, phone, language, gender, notes, browser metadata) + its messages |
| `/chatbot/[publicId]` | Public chat page (standalone, also loaded in the widget iframe); `?preview=1` renders the Style tab's sample thread |
| `/widget.js` | Embeddable launcher + lazy iframe, styled from the bot theme, state in localStorage |
| `/api/widget/[publicId]` | Public widget config incl. theme (no auth, CORS `*`) |
| `/api/widget/[publicId]/logo` | Public chatbot logo (data URL served as an image) |
| `/api/widget/[publicId]/launcher-icon` | Public custom launcher icon (data URL served as an image) |
| `/api/widget/[publicId]/visit` | Visitor tracking: upserts a `Contact` (`botId` + `channel` + `visitorId`) |
| `POST /api/chat` | Public chat: `{ botId, visitorId, message, channel }` → Gemini reply (server-side key) |
| `/dashboard/bots` | Agency's bots: create from URL, retrain |
| `GET/POST /api/chatbots` | List chatbots / create one |
| `PATCH/DELETE /api/chatbots/[id]` | Edit a chatbot (short form or full settings) / delete it |
| `PATCH /api/chatbots/[id]/style` | Save the Style tab: avatar, launcher icon, widget theme, custom CSS |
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

## What Feature 5 includes — Flows

The Flows system is the visual automation layer on every chatbot. It is reached
from a bot's **Flows** and **Variables** tabs.

### Variables

- One bot-wide namespace across contact fields (`first_name`, `last_name`,
  `name`, `email`, `phone`, `avatar`, `country`), system variables
  (`bot_name`, `today`, `visitor_country`), custom attributes, bot variables
  and flow variables.
- Names are unique **case-insensitively**, including display names. Creating or
  renaming a duplicate is blocked with the conflicting variable named.
- There is no precedence order: a name belongs to exactly one variable.
- `{name}` is not a database column. Reading joins first + last; writing splits
  on the first whitespace run. Renaming a variable keeps its stable `key`.
- Flow variables live only for one run. Contact fields, attributes and bot
  variables persist and refresh the contact page live.
- Every node that writes a variable (Set variable, AI outputs, API mappings,
  Update contact, button saves) is checked on Publish for the same uniqueness.

### Builder and triggers

- React Flow canvas: drag nodes from the palette, connect outputs, auto-layout,
  undo/redo, zoom/minimap and desktop-only editing.
- Start node: no trigger, **Conversation start**, or **AI trigger** with a
  natural name/description and typed parameters.
- Only **one active Conversation-start flow per bot**; a second one is blocked
  on Publish (or when switching an existing conversation-start flow on).
  Inactive conversation-start flows may coexist.
- AI triggers are exposed as function tools named by the stable flow id, so
  renaming a trigger never breaks routing. The trigger cap is 30 by default.
- Missing or invalid trigger parameters are never guessed: the visitor is asked
  in their language, and the flow runs after the values are supplied.
- **Draft system:** one live copy and one draft per flow, with no versions or
  history. Every builder change autosaves to the draft after a short debounce
  with a "Saving… / Draft saved" indicator; visitors only ever execute live.
  Existing flows have live and draft identical.
- **Publish** replaces Save. It runs the existing validation (flow name, trigger,
  entry connection, unreachable nodes, loops, deleted targets, node settings,
  variable conflicts, trigger cap) and copies the draft to live; errors show on
  the nodes. **Unpublished changes** appears whenever the draft differs from
  live, with a **Discard** button that resets the draft to live after a confirm.
  The Flows list shows a red dot on flows with unpublished changes.
- The flow name and trigger settings are part of the draft and only go live on
  Publish. **Active** is not part of the draft: toggling it applies immediately.
- **Test chat** runs the draft (or live when no draft exists) so changes can be
  tested before Publish.
- Node ends are optional: a node without an outgoing connection ends the flow.

### Nodes

| Category | Nodes |
|---|---|
| Content | Text, Image, GIF, Video, Audio, File, Link, Buttons, Quick replies, Card, Carousel, List, Embed, Typing delay |
| Logic | Condition, AI, Set variable, API request, Run flow |
| Actions | Update contact, Send email, Handoff to human, Stripe checkout |

- Condition rules use equals/not equals/contains/starts/ends/greater/less/
  empty/not empty, compare a literal or another variable, and each rule has its
  own target plus an Otherwise target.
- AI nodes support text output or typed fields (Text, Number, Yes/No, fixed
  list via provider structured output), recent-conversation inclusion (last 20
  messages, on by default), and **Success/Error** outputs. At the free cap or
  on failure the Error output is followed.
- API Request supports GET/POST/PUT/PATCH/DELETE, headers, JSON/text body,
  timeout, raw response saving, dot-path mappings and Success/Error outputs.
  Its **Test** button runs with sample variable values and shows a clickable
  field tree; clicking a field maps it to a variable, with a + button to create
  one. Mapped variables appear in later node pickers immediately.
- Run flow runs the target to completion, then continues the current flow.
  Up to **5 chained flow runs** are allowed per visitor message/click; the 6th is
  blocked safely and logged.
- Update contact sets contact fields/attributes and adds/removes tags.
- Send email goes to the owner, the contact or a fixed address; test chat never
  sends real mail.
- Handoff sets `handoffAt`, optionally messages the visitor and notifies the
  owner. The bot stops replying, but the widget stays usable: visitor messages
  are still saved and appear live on the contact page. Contacts needing a human
  show a **Needs human** badge in the contacts list and a live count on the
  chatbot's Contacts tab, and the contact page shows an editable Tags field.
  Only **Hand back to bot** on the contact page clears the handoff; admin
  replies do not.
- Stripe checkout uses the bot's own key, lists active EUR prices and sends a
  pay button for a Checkout Session. Sessions carry `botId`, `contactId`,
  `flowId` and `nodeKey` metadata and always return to the app's `/pay/success`
  or `/pay/cancel` pages built from `APP_URL`. Test chat never creates a real
  checkout.
- Saving a verified Stripe key in Connections automatically creates the bot's
  webhook endpoint at `{APP_URL}/api/stripe/webhook/{botId}` for
  `checkout.session.completed`, `checkout.session.async_payment_succeeded` and
  `checkout.session.async_payment_failed`. The signing secret is stored
  encrypted and never shown; Connections shows **Webhook connected**, or a
  warning that webhooks need a public https URL when `APP_URL` is not https.
  Changing or removing the key deletes the old endpoint first.
- The webhook verifies the signature with that bot's signing secret, rejects
  invalid signatures and processes each Stripe event id only once. A paid
  session (or `async_payment_succeeded`) runs the node's optional **After
  payment, run flow** target in the contact's conversation with
  `{payment_status}`, `{payment_amount}` and `{payment_currency}` flow
  variables; its messages are stored and broadcast live to the widget and
  contact page. Both target pickers list **Don't run a flow**, the other nodes
  of this flow (`Node: ...`) and the bot's other flows (`Flow: ...`). On the
  canvas the node shows **Next**, green **Success** and red **Cancelled**
  outputs; their targets appear as edges/nodes after it, and a flow target in
  another flow appears as a dashed violet `Flow: name` indicator (same for
  Condition flow targets). `async_payment_failed` sets `{payment_status}` =
  `failed` and runs the **If cancelled, run flow** target.
- The `/pay/cancel` page looks up the bot that created the session, verifies
  the session belongs to that bot with its Stripe key, and runs the **If
  cancelled, run flow** once with `{payment_status}` = `cancelled`. Both result
  pages show a short message and offer to close/return to the chat.

### Voice (ElevenLabs)

- Connections has a per-bot **ElevenLabs** section. The API key is validated on save, stored
  encrypted with `ENCRYPTION_KEY`, shown masked and never sent to the browser. The voice dropdown
  lists `GET /v1/voices` server-side (premade + account voices) sorted by name; **Test** plays the
  selected voice's `preview_url` directly without generating audio. Two switches control **Voice
  replies (TTS)** and **Voice messages (STT)**.
- **STT:** when enabled, the widget shows a record button next to send with a visible timer and
  30-second automatic stop. The recording duration is measured while recording and stored with the
  message so the player shows the right length (Chrome WebM files otherwise report 0:00); older
  visitor audio messages are probed on load. Recordings are saved as uploads under
  `public/uploads/<botId>/`, transcribed with ElevenLabs Scribe, and the transcript goes through the
  same pipeline as a typed message. The widget shows the audio player for that message; the contact
  page shows the player plus the transcript. Failed transcription replies exactly “Couldn't
  understand the audio, please try again or type.” without calling the AI. The free limit is
  unchanged (only the AI reply counts).
- **TTS:** only normal AI text replies are converted. Flow nodes, AI node output, structured data,
  button labels, system messages and human handoff replies are never converted. Audio is generated
  once with the selected voice, saved under the bot's uploads and attached to the message so reloads
  reuse the saved file. The widget shows text plus audio player; only the newest audio autoplays on
  arrival, and blocked autoplay just leaves the player. The contact page shows text plus player.
  TTS failure logs the error and sends the text alone.
- Every ElevenLabs call uses the bot's own key only; there is no platform ElevenLabs key.

### Media, uploads and link previews

- Media nodes accept an http(s) URL or an uploaded file. GIF nodes use the
  Giphy Search API picker instead: the panel shows default search results
  immediately, searches Giphy as you type/submit, and stores the chosen GIF
  URL; GIF upload is not offered. Searches go through the server-side proxy
  `GET /api/chatbots/:id/giphy` using `GIPHY_API_KEY` (Giphy's public beta key
  is used locally when the variable is empty).
- Uploads go to `public/uploads/<botId>/` with generated names, a size cap and
  a strict type allow list (HTML/SVG/JS are rejected; image magic bytes are
  checked). The original upload name/size/mime are kept in a hidden `.meta/`
  sidecar so the Files page and file messages show the original name (e.g.
  `Price list.pdf`) and use it as the download name. `GET /uploads/<botId>/<file>`
  streams them with `nosniff`, because files written after a production build
  are not in the public manifest.
- Deleting a bot (or its agency account) removes its upload folder.
- Link nodes fetch Open Graph metadata server-side through the SSRF guard and
  cache it for 7 days in `LinkPreview`; the builder can refresh the cache.
- Embeds run in a sandboxed iframe.

### Test chat and execution

- Chat pipeline for a typed message: active handoff check → Conversation start
  (first message) → AI routing/trigger → normal answer/fallback.
- AI routing tools are the stable flow ids; parameter collection asks naturally
  and still counts as the same typed-message call.
- Button/quick-reply clicks are saved as visitor messages and run their flow
  without AI unless parameter collection is needed.
- Test chat uses the hidden `channel="test"`, `visitorId="dashboard-test"`
  contact. It runs the flow's draft (or live when no draft) even when inactive,
  shows a "Why" trace (trigger, flow, steps, parameters, tokens, chain limit),
  and is excluded from Contacts, counts, stats, metering and alerts. Reset
  deletes its messages.
- Typing delays are reveal metadata on the response, not a server sleep: the
  widget shows messages before the delay immediately, then the typing indicator,
  then the next messages. Consecutive node messages also get a default 0.4 s
  stagger when no Typing delay node is set, without flashing the typing
  indicator. History always loads instantly. Delayed broadcasts keep other open
  clients in the same order.
- Rich messages are stored in `Message.payload`; `Message.content` stays plain
  text for history/AI context.
- The widget header has a three-line menu next to Close with **Delete
  conversation**: it deletes all stored messages for that visitor and resets
  the thread to the welcome message.

### Limits

| Limit | Value |
|---|---|
| AI triggers per bot | `FLOWS_MAX_TRIGGERS_PER_BOT` (default 30, max 1000) |
| Upload size | `FLOWS_UPLOAD_MAX_MB` (default 10, max 200) |
| Saved nodes per flow | 300 |
| Runtime steps per flow | 500 |
| Chained flow runs per visitor event | 5 |
| Typing delay per node | 0.5–10 s |
| Total typing delay per visitor event | 15 s |
| Condition rules per node | 20 |
| AI fields per node | 20 |
| Allowed values per field | 20 |
| API headers/mappings per node | 20 |
| API response read | 512 KB |
| API timeout | 1–20 s |
| Cards per carousel / items per list | 10 |
| Buttons / quick replies per node | 10 |
| Link preview cache | 7 days |
| Free AI replies | `AI_FREE_REPLIES_MONTHLY_CAP` (default 300) |
| Visitor chat rate limit | 10 messages / minute / visitor |
| Button click rate limit | 30 / minute / contact |

### Warnings (do not block Publish)

- A Button/Quick reply/Card/Carousel button or Run flow node targeting an
  **inactive** flow publishes, but the builder shows an amber "Published with
  warnings" panel naming the inactive flow.
- Stripe node editor warns when Stripe is not connected or no EUR prices exist.
- Link preview failures fall back to manual fields/dot-paths.
- Free usage emails are sent at 80% and 100% of the monthly cap.
- Uploaded files are not deleted when a single flow is deleted (only when the
  bot is deleted), and old upload folders are not garbage-collected.

### Manual test checklist

1. **Variables**: create a custom attribute and a bot variable; try a duplicate
   in another case → blocked and names the conflict.
2. **Drafts**: create a flow, add Text, connect Start → watch "Saving… / Draft
   saved" → Test chat shows the draft → Publish makes it live. Edit again: the
   Flows list shows a red dot and the builder shows "Unpublished changes";
   Discard resets to live. Switching Active applies immediately without changing
   the draft. Trigger and name changes only go live on Publish.
3. **Conversation start**: publish a second active conversation-start flow →
   blocked with the existing flow name.
4. **Buttons**: click a URL button and a Run-flow button; check the click is a
   visitor message and the target output appears.
5. **Typing delay**: Text → 2 s delay → Text in the widget: first text instantly,
   typing indicator, then second text; reload shows both instantly.
6. **Condition**: one true rule and Otherwise; verify each branch.
7. **AI**: fixed-list field + Include recent conversation + Success/Error edges;
   at the free cap the Error path runs without a model call.
8. **API**: Test with sample values, click a response field, create a variable,
   then confirm it appears in a later node's picker.
9. **Actions**: Update contact first name/tags → contact page; Handoff → input
   stays enabled, messages still arrive, admin reply does not resume; click
   **Hand back to bot** to resume.
10. **Stripe**: connect a test key in Connections; Connections shows
    **Webhook connected** (with an https `APP_URL`); the node lists EUR prices
    and has After payment / If cancelled node-or-flow pickers; test chat refuses real
    checkout; public flow sends a pay button and confirmed payment/cancellation
    messages appear live in the widget and contact page with the payment flow
    variables.
11. **Voice**: connect an ElevenLabs key in Connections, pick a voice and play
    its Test preview; enable TTS and check a normal AI text reply gets text + audio
    (flow nodes stay text-only); enable STT, record up to 30s in the widget and
    confirm the audio + transcript appear in the widget/contact page and follow
    the normal chat pipeline.
12. **Limits**: run an A → B → A button chain; it stops after 5 runs and logs
    the chain limit.

---

## Widget Style tab

Each chatbot's **Style** tab has a simple theme form on the left and a live
preview of the real widget on the right. Everything is saved per bot.

### Theme form

- **Brand color** — header, visitor bubbles, buttons, send button and launcher.
  A color picker, hex input and quick swatches; stored in the existing
  `Bot.color` column.
- **Mode** — light or dark (body, bubbles, cards, inputs, panel background).
- **Font** — self-hosted fonts (no Google Fonts or CDN requests, GDPR): System,
  Inter, Roboto, Open Sans, Lato, Nunito, Poppins, Montserrat, DM Sans, Manrope,
  Quicksand, Rubik, Playfair Display, Merriweather, Cairo, Tajawal and Noto Sans
  Arabic (Arabic + Latin). The catalog is one config file,
  `src/lib/widget-fonts.ts`; `.woff2` files live in `public/fonts/` and are
  referenced as `/fonts/...`. Add a font by dropping its files there and adding
  an entry to `WIDGET_FONT_OPTIONS`. The picker is a keyboard-accessible custom
  dropdown grouped Clean, Friendly, Elegant, Arabic + Latin, showing each font
  name in its own font. The widget only emits `@font-face` rules for the selected
  font, so it loads only that font from our server.
- **Avatar** — upload or remove. This is the only place to change the bot's
  picture; the widget header, dashboard bot list, contact page, launcher fallback
  and preview all read the single `Bot.avatarUrl` field.
- **Bot name** — read-only text with an **Edit in Configurations** link; the
  preview reads the name from the bot.
- **Header subtitle** (e.g. `Online`, `Replies in a few minutes`).
- **Launcher icon and position** — default icon, bot avatar (when no custom icon
  is set), or an uploaded image; bottom right or bottom left.
- **Corner style** — rounded or square.
- **Widget size** — compact (340×520), normal (400×620) or large (460×720).
- **Reset to default style** (top of the page and bottom of the form) opens a
  confirmation dialog (“This resets all theme settings and removes your custom
  CSS”), then restores every style setting, clears custom CSS, saves, and updates
  the preview. Bot name and avatar are kept. **Save** persists edits.

The theme is applied inside the widget iframe as one `<style>` block generated
by `src/lib/widget-theme.ts`: selected-font `@font-face` rules first, then CSS
variables, the `fb-` part classes, and the bot's custom CSS last.
`public/widget.js` applies the launcher position,
launcher icon, panel size, corners and dark panel background from the public
config (`/api/widget/[publicId]`). The launcher, proactive greeting bubble and
panel are styled from the bot's theme. Custom CSS stays inside the iframe except
rules targeting `.fb-launcher` or `.fb-greeting`: those are extracted, sanitized
and scoped under `#fb-widget` so they style only our embed shell on the host
page and never the client's site.

### Live preview

The preview is the real `/chatbot/[publicId]?preview=1` page in an iframe, with
sample messages: bot text, visitor text, buttons, a card and a playable spoken
audio message served from `/uploads/preview/sample-voice.mp3` (committed via a
`.gitignore` exception). The dashboard posts the unsaved form values to the iframe with
`postMessage` (`fusionbot:preview-theme`; the iframe announces
`fusionbot:preview-ready`), so every change applies instantly without saving.
Preview mode skips history, realtime and network calls; sending a message or
clicking a button is simulated locally. The single preview frame matches the
selected widget size.

### Custom CSS (Advanced)

- Collapsed **Advanced** section with one CSS editor, saved per bot and injected
  inside the widget iframe after the theme styles, so it can override anything.
- Maximum **20 KB** (UTF-8 bytes). Non-CSS is stripped server-side and before
  rendering: `</style>`, `<script>`, HTML tags, `@import` / `@charset` rules and
  script-ish CSS values (`javascript:`, `expression()`, `behavior:`).
- The class list is shown next to the editor. These class names are stable and
  must never be renamed:

| Class | Part |
|---|---|
| `fb-container` | The whole widget |
| `fb-header` | Top header bar |
| `fb-avatar` | Bot avatar in the header |
| `fb-body` | Scrollable message area |
| `fb-bubble-bot` | Bot message bubble |
| `fb-bubble-visitor` | Visitor message bubble |
| `fb-button` | Message button |
| `fb-file` | File download message |
| `fb-quick-reply` | Quick reply chip |
| `fb-card` | Card message |
| `fb-carousel` | Carousel of cards |
| `fb-audio` | Audio player |
| `fb-input` | Message input |
| `fb-send` | Send button |
| `fb-record` | Voice record button |
| `fb-launcher` | Floating launcher button (embed shell) |
| `fb-greeting` | Proactive greeting bubble above the launcher (embed shell) |

Additional stable helpers used by the renderer: `fb-title`, `fb-subtitle`,
`fb-bubble-text`, `fb-card-title`, `fb-card-text`, `fb-caption`, `fb-list`.

---

## Tools tab

Each chatbot's **Tools** tab has eight sections: Magic Link, QR Code, Chatbot
Menu, Allowed Domains, Business Hours, Proactive Greeting, Export and Logs.
Products are never stored here — Stripe is the source of products.

### Magic Link

- Enter a website URL (`http://` or `https://`) and click **Generate link**.
- Generated links use **`DEMO_URL`** (e.g. `https://demo.fusionbotai.com`, or
  `http://127.0.0.1:3000` locally), a separate origin from the dashboard's
  `APP_URL`. Both hostnames point at the same Next.js app; `src/proxy.ts`
  restricts the demo host to `/demo/*`, `/widget.js`, `/fonts/*`, `/uploads/*`,
  `/_next/static/*`, `/chatbot/*`, `/widget/*`, `/api/widget/*`, `/api/chat*`
  and `/api/realtime/visitor` — no dashboard, auth or private API routes.
- Dashboard session cookies are host-only (no `Domain` attribute), so the demo
  origin can never receive or read them. Old `/demo/...` links on the main
  origin redirect to `DEMO_URL`.
- Links are signed with HMAC-SHA256 over the link id, bot id and target URL
  (using `SESSION_SECRET`) and stored in `MagicLink`. The demo page looks up the
  exact token and verifies the signature, so a link can't be edited to show
  another bot, and deleting it revokes it immediately.
- The demo page is served as a raw HTML response so the site's scripts run
  normally. It probes the target with a plain server request (`GuzzleHttp/7`
  User-Agent, no cookies, no `Accept-Language`, redirects followed through the
  SSRF guard) via `fetchPublic` (`src/lib/embed-check.ts`). If the site allows
  framing, the target fills the page in a normal iframe with the widget
  injected on top using `/widget.js`.
- Blocking follows the original 2024 demo exactly: any `X-Frame-Options` header,
  or a `Content-Security-Policy` header containing `frame-ancestors`. When
  blocked, the server fetches the page HTML (`src/lib/magic-preview.ts`) with
  the same plain request options and SSRF guard, `http`/`https` only, 10 s
  timeout, 5 MB body cap and max 3 redirects. The fetched HTML body is rendered
  **as-is** (no `<base href>` insertion and no meta tag removal) inside
  `<div id="content" style="width:100%;height:100%;overflow:auto">…</div>` on a
  page with `html,body{height:100%;margin:0;overflow:hidden}`, plus the
  dismissible top banner **"Demo preview of {site} with {bot name}. Some parts
  of the site may not work in preview."** and the bot widget script loaded
  after the content. Successful HTML is cached in memory for 10 minutes per URL.
- If the proxied fetch fails (site down, blocked by SSRF guard, non-HTML, too
  large or timed out), the friendly placeholder shows the site name, the note
  **"This site can't be previewed live"**, an explanation, an **Open in a new
  tab** button, and the widget stays available.
- The generated links list shows each URL with copy, open and delete actions.

### QR Code

- Target choice: the **Widget page** (`/widget/[publicId]`, a public page with
  just the chat launcher) or the **Full-screen chatbot**
  (`/chatbot/[publicId]`).
- Options: size (128, 256, 384 or 512 px), foreground and background hex
  colors, and a live preview.
- Download as **PNG** (rendered on a canvas) or **SVG**. The encoder lives in
  `src/lib/qr.ts` with no external dependency (byte mode, versions 1–10,
  error correction M, fixed mask 0).

### Chatbot Menu (widget header menu)

- Built-in on/off switches: **Restart conversation** and **Talk to a human**
  (uses the existing handoff state).
  - Restart deletes the conversation's older messages, starts again from the
    welcome message and clears handoff.
  - Talk to a human pauses the bot and marks the conversation for handoff.
- Custom items: a label plus an action that either opens a URL or runs a flow.
  Drag the handle (or use the up/down arrows) to reorder, up to 8 items.
- The menu icon is hidden in the widget when no item is enabled. Menu clicks
  appear in the conversation as the visitor's message, like button clicks.
  Built-in actions post to `/api/chat/menu`; custom items reuse
  `/api/chat/click`.
- Saved per bot in `Bot.menuConfig`.

### Allowed Domains

- A per-bot list of hostnames where the widget may run (`example.com`,
  `*.example.com`). An empty list keeps the current behavior — allowed
  everywhere — and shows a warning recommending that domains be set.
- Enforced on the server for every widget request using the embedding page's
  origin: config load, visit tracking, logo/launcher icon, chat history, chat
  messages, button clicks, menu actions, realtime token and voice/audio uploads.
  The widget passes the embedding page origin from `widget.js` / the chat iframe;
  server-side `Origin`/`Referer` headers are checked too. Blocked requests return
  a clear JSON error, and `widget.js` shows nothing at all when the config is
  blocked.
- `localhost` and our own preview, magic link and QR pages are always allowed.
- Saved per bot in `Bot.allowedDomains`; not copied when duplicating a bot.

### Business Hours

- Time zone (IANA), opening hours per weekday with multiple ranges per day
  (overnight ranges are supported), specific holiday dates closed, and an
  optional offline message.
- Outside opening hours the widget header shows **Away** with a grey dot
  (instead of **Online** with a green dot) and the status updates live while the
  widget is open. If an offline message is configured in Business Hours, it is
  shown in the yellow notice; otherwise no banner is shown. **Talk to a human** /
  the Handoff node tells the visitor the team will reply when open. Handoff
  still records the request, sets handoff mode and notifies the owner (email
  includes an outside-hours note when applicable). Business hours never stop the
  AI from answering — they only affect the displayed status and human
  availability/handoff wording.
- `{is_open}` is a read-only system variable with value `yes` or `no`, so flows
  can branch with a Condition node.
- Saved per bot in `Bot.businessHours`; copied when duplicating a bot.

### Proactive Greeting

- Optional short message shown in a small bubble above the launcher after X
  seconds on the page (default 8), configured per bot in `Bot.proactiveGreeting`.
- Optional page URL rules with **Contains** or **Equals**; with no rules the
  greeting shows on every page, with rules it shows only when the current URL
  matches any rule.
- Shows once per visitor per day (stored in `localStorage` for that bot);
  closing it hides it, and clicking it opens the widget.
- Styled with the bot's theme and exposes the documented `.fb-greeting` class.
  Copied when duplicating a bot.

### Export

- **Contacts CSV** (server-side `/api/chatbots/[id]/export/contacts`): all
  contact fields, tags, created date, plus one column per custom attribute.
- **Conversations CSV** (`/api/chatbots/[id]/export/conversations`): contact,
  date, sender, message text and a transcript column for voice messages, with an
  optional from/to date range filter.
- Both downloads are generated on the server and only for the bot owner or an
  admin. Test-chat contacts/messages are excluded.

### Duplicate bot (Chatbots list)

- The **Duplicate** action on each bot in the Chatbots list creates
  `<name> (copy)` and starts it **inactive** (`Bot.active = false`; toggle
  **Chatbot active** in Configurations to enable it).
- Copies: configuration, style and custom CSS, flows with triggers/nodes and
  drafts (flow references remapped), custom attributes and bot variables with
  values, chatbot menu, business hours, proactive greeting and uploaded files
  (files are copied and upload URLs in flows are rewritten).
- Does not copy: contacts, conversations/messages, logs, API keys (AI,
  ElevenLabs, Stripe), Stripe webhook, magic links or allowed domains. Test chat
  and dashboard editing still work while inactive; public widget/chat requests
  are blocked until active.

### Logs

- One agency-readable list of errors and warnings for the bot: failed API
  Request nodes, invalid/out-of-credit AI, ElevenLabs and Stripe keys, free AI
  limit reached, failed emails, failed webhooks and failed transcriptions.
- Each row shows the date, level, type, a plain-language message, the flow and
  node when relevant, and a link to the conversation when one exists. Secrets
  are redacted and messages truncated before saving (`src/lib/bot-logs.ts`).
- Filter by type and date range, refresh, or clear all logs. Entries are kept
  for 30 days and pruned automatically when the list loads (up to 200 newest
  entries are returned). Test chat is not logged.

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
    api/chatbots/...   # chatbot management CRUD, Flows, Variables, uploads, Stripe
    api/chat/...       # public chat + button click
    api/uploads/...    # runtime-served flow uploads
    api/dev/...        # dev-only simulator endpoints
    api/health/
    api/jvzoo/ipn/     # JVZoo JVZIPN listener
    api/users/         # admin user CRUD
    dashboard/         # protected shell, overview, chatbots, bots, users
    dev/jvzoo/         # dev-only IPN simulator page
    page.tsx           # public landing page
  components/          # logo, auth forms, landing, bots, users, dev tools
  components/flows/    # canvas, node editors, variable picker, test chat, renderers
  lib/
    ai/embeddings.ts   # OpenAI-compatible embeddings (EMBED_DIM, no key logging)
    bots/crawl-bot.ts  # after() crawl task: crawl, chunk, embed, swap chunks
    crawl/             # ssrf, robots, extract, chunk, crawlSite
    auth-guard.ts      # requireUser / requireRole / apiUser
    db.ts              # Prisma singleton (server-only)
    email.ts           # SMTP + dev console fallback
    flows/             # engine, validation, content/logic/action configs, uploads, Stripe node glue
    widget-theme.ts    # widget theme types/defaults, fb- class list, CSS sanitizer and theme CSS generator
    widget-fonts.ts    # single font catalog (self-hosted /fonts/*.woff2, groups, stacks, @font-face CSS)
    elevenlabs.ts      # per-bot ElevenLabs voices, TTS synthesis and STT (Scribe) calls
    stripe.ts          # per-bot Stripe key, EUR prices, Checkout Sessions, webhook endpoints + signature verification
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

The Flows foundation was restored in `20261213203000_flows_foundation` and
`20261214090000_flow_entry`. Prisma now includes `Flow`/`FlowStep`/`FlowDraft`,
`ContactAttribute`/`ContactAttributeValue`, `BotVariable`, `LinkPreview`,
`Message.payload`, `Contact.tags`, `Contact.handoffAt`, `Flow.entryKey`,
`Bot.stripeSecretKey`, `Bot.stripeWebhookId`, `Bot.stripeWebhookSecret`,
`Bot.elevenlabsApiKey`, `Bot.elevenlabsVoiceId`, `Bot.elevenlabsTtsEnabled`,
`Bot.elevenlabsSttEnabled`, `StripeCheckoutSession` and `StripeWebhookEvent`. `StripeCheckoutSession` maps
a Checkout Session id to its bot/contact/node for `/pay/cancel` verification;
`StripeWebhookEvent` stores handled Stripe event ids for idempotency. A flow has
no `FlowDraft` row when its draft equals live. There are deliberately **no flow
run/log tables**; the test-chat trace is returned in memory only.
`Message.content` remains the plain text used by history and AI context, while
`Message.payload` renders rich flow messages.

Migration `20261216130000_widget_theme` adds the Style tab columns to `Bot`:
`themeMode`, `themeFont`, `themeSubtitle`, `launcherIconUrl`,
`launcherPosition`, `themeCorners`, `themeSize` and `customCss` (the brand color
reuses `Bot.color`).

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
- `APP_URL` must be the public origin so reset links and Stripe return URLs
  point to the app. Stripe webhooks require a public `https://` URL (ngrok in
  development or the production domain); with an `http://` `APP_URL`,
  Connections shows a warning and no webhook endpoint is created.
- `DEMO_URL` must be a separate origin pointing at the same Next.js app for
  Magic Link demo pages (production e.g. `https://demo.fusionbotai.com`, local
  `http://127.0.0.1:3000`). Point the subdomain through the same reverse proxy
  and keep `APP_URL` as the dashboard origin. Proxied demo pages execute the
  target site's scripts on this dedicated origin, which serves only demo pages
  and public widget endpoints; the dashboard session cookie is host-only and
  never sent to `DEMO_URL`.
- `npm audit` currently reports advisories in Prisma **CLI** dev dependencies
  (`@prisma/config` → `effect`, `deepmerge-ts`). The generated
  `@prisma/client` runtime used by the app is unaffected; fixing them requires
  the Prisma 7/8 major upgrade.

---

## Next up

The Flows system is built: variables, drafts/publish, builder, triggers, all 23
node types, AI routing, test chat, media uploads, link previews, actions,
handoff and Stripe checkout. The current spec lives in `docs/FLOWS_SPEC.md`;
`FLOWS_AUDIT.md` contains the audit and remaining mismatches.
