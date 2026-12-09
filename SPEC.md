# FusionBot AI: MVP Spec (v1)

Agency chatbot SaaS for local businesses. Sold on JVZoo. Build one feature at a time, test each before the next.

## 1. Stack
- App: Next.js (App Router) + TypeScript, one project for dashboard + API (Route Handlers under `app/api/...`), Tailwind v4, Prisma ORM
- Long jobs (site crawl + embeddings): run outside the request, via a simple DB job table + a worker script (`npm run worker`, run by PM2), so requests never time out
- DB: PostgreSQL 16 + pgvector extension
- Widget: vanilla JS, single file `public/widget.js` (no framework, under 30 KB)
- AI: OpenAI-compatible API via env vars (`LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`, `EMBED_MODEL`), so the model can be switched without code changes
- Email: SMTP via env vars (lead alerts, password set links)
- Hosting: existing VPS, `next start` + worker under PM2, Apache reverse proxy, HTTPS (certbot)
- Domains: `app.fusionbotai.com` (dashboard + API), widget served from `app.fusionbotai.com/widget.js`

## 2. Roles
- `admin` (me): sees everything
- `agency` (JVZoo buyer): creates bots and business logins, sees all its businesses
- `business` (agency's client): read-only, sees only its own bots' chats and leads

## 3. Plans (enforced server-side)
| Plan | Source | Bots | AI replies/month | Notes |
|---|---|---|---|---|
| plan1 | JVZoo FE $27 one-time | 3 | 500 (12 months, then own key) | lifetime account |
| plan2 | JVZoo downsell $47 one-time | 10 | 2,000 (12 months, then own key) | lifetime account |
| plan3 | JVZoo OTO1 $37/month | unlimited | 5,000, or own key | active while subscribed |

Own key: agency can save its own OpenAI-compatible key (encrypted at rest); when set, replies use it and are not counted.
Reply counter resets on the 1st of each month. When limit is reached, the bot answers with a polite fallback and shows the contact form.

## 4. Database (Prisma models, short)
- `User` id, email, passwordHash, role, agencyId (null unless business), plan, planSource, hostedAiUntil (date), ownApiKeyEnc, createdAt
- `Business` id, agencyId, name, website, email (lead alerts), createdAt
- `Bot` id, agencyId, businessId, name, welcomeMessage, color, avatarUrl, sourceUrl, systemPrompt, publicId (for embed), demoExpiresAt, status
- `Chunk` id, botId, content, embedding vector(1536), sourceUrl
- `Conversation` id, botId, visitorId, startedAt
- `Message` id, conversationId, role (user/assistant), content, createdAt
- `Lead` id, botId, conversationId, name, email, phone, note, createdAt
- `UsageMonth` id, agencyId, month (YYYY-MM), replies
- `JvzooTxn` id, ctransaction, cproditem, ccustemail, raw JSON, createdAt (idempotency + audit)

## 5. Features (build in this order)
1. **Auth**: email + password, JWT in httpOnly cookie, password reset by email. Roles middleware.
2. **JVZoo IPN** `POST /api/jvzoo/ipn`:
   - Verify `cverify` with the JVZoo secret key (check exact algorithm in JVZoo IPN docs).
   - `SALE`: create user if new (role agency), set plan by `cproditem`, email a "set your password" link.
   - `BILL` (rebill): keep plan3 active. `CANCEL-REBILL`, `RFND`, `CGBK`: downgrade or disable.
   - Idempotent on transaction id. Map product IDs via env: `JVZ_PLAN1_ID`, `JVZ_PLAN2_ID`, `JVZ_PLAN3_ID`.
3. **Businesses**: agency CRUD; create a business login (role business) and email the invite.
4. **Create bot from URL**: crawl up to 30 same-domain pages (respect robots.txt, 15s timeout per page), extract text, chunk (~800 tokens, 100 overlap), embed, store in `Chunk`. Show progress. Enforce bot limit by plan.
5. **Chat API** `POST /api/chat/:publicId`: retrieve top 4 chunks (pgvector cosine), build prompt (business facts only, short answers, collect name + email/phone when the visitor shows intent), call LLM, save messages, count usage, rate limit by IP (20 msgs / 10 min).
6. **Lead capture**: detect contact details (form inside widget + extraction from chat), save `Lead`, email the business instantly.
7. **Widget**: `<script src="https://app.fusionbotai.com/widget.js" data-bot="PUBLIC_ID" async></script>`. Chat bubble, color/avatar/welcome from bot settings, mobile friendly, "Powered by FusionBot AI".
8. **Demo link**: `/demo/:publicId` page showing the bot over a screenshot/mock of the business site, expires after 7 days (`demoExpiresAt`).
9. **Dashboards**:
   - Agency: businesses, bots (create/edit/delete, embed code, demo link), chats, leads (all its businesses), usage bar, plan, own API key field.
   - Business: its chats and leads only, CSV export of its leads.
   - Admin: users list, plan override, usage.
10. **Locked features shown as upgrade prompts** (not built yet): RAG on PDFs, CRM webhooks, booking, follow-up, team, white label, languages.

## 6. Security
- Every query scoped by agencyId / businessId from the session, never from request body.
- 404 (not 403) for resources of other agencies.
- Encrypt own API keys (AES-256-GCM, key from env).
- Widget endpoint: CORS open, but only `publicId` exposed; no internal IDs.
- Crawl only http/https public URLs (block private IPs, SSRF).

## 7. Done when
- A JVZoo test purchase creates an account and the right plan.
- Agency creates a bot from a real local business URL in under 2 minutes.
- Bot answers questions from that site, captures a lead, business gets the email.
- Business login sees only its own data.
- Limits block bot #4 on plan1 and stop replies at the monthly cap.
