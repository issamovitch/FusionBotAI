# FusionBot Flows Spec

Flows let a chatbot do more than answer from its own text: collect data, call APIs, take actions and
send rich replies. Agencies build everything visually, without code. Keep it simple: one place for
each job, no feature that isn't listed here.

## 1. How the bot works

Every typed visitor message goes to the AI. The AI receives the bot's system instructions,
the last 20 messages (including button clicks shown as messages) and the bot's triggers as
tools (function calling).

The AI either answers normally using the system instructions, or calls a trigger.
If a trigger has parameters, the AI asks the visitor for the missing ones in natural
conversation, in any language, and never guesses. Each value is validated by its type and
saved to its variable. Then the trigger runs its flow.

A flow runs from start to finish. It never waits for typed input: collecting data is the trigger's
job.
A flow never pauses. Branching between paths is done with buttons that run other flows. If
the visitor types instead of clicking, it is a normal message to the AI, which sees the buttons
in the history.
The AI only decides. Code does the work: saving values, calling APIs, sending messages,
running flows.
Messages sync live between the widget and the dashboard contact page (Centrifugo).

## 2. Triggers

Each flow has a Start node, created automatically with the flow, that can't be deleted. The Start
node holds the flow's trigger and shows it on the canvas. Flow settings hold the name and the
on/off switch. The name and trigger settings are part of the draft and only go live on Publish; the
on/off switch is not part of the draft and applies immediately.

Trigger types:

- **None:** the flow runs only from a button or another flow.
- **Conversation start:** runs on the visitor's first message. Only one active flow per bot can
  use this trigger.
- **AI:** a name, a description of when to use it, and parameters if the flow needs data (a trigger
  can have none). Every parameter is required. Sent to the AI as a tool.

Parameters (AI triggers):

Each has a name, a description, a type (text, name, email, phone, number, date) and a
variable to save to. A small + button next to the variable picker creates a new variable on the
spot.
The AI asks for missing ones and never invents values. Values are validated by type.

Rules:

- Trigger names are natural, in any language, with spaces, and unique per bot. Code sends the
  AI a hidden internal ID; the AI understands the trigger from its name and description.
- The internal ID never changes on rename.
- Deleting a flow used by a button or another flow shows a warning first.
- Maximum 30 triggers per bot, set in one config value.

## 3. Nodes

A flow is a chain of nodes run in order from the Start node.

### Content nodes

Each sends one thing to the visitor; output only, no form inputs; they render the same in the widget
and on the contact page.

| Node | What it sends |
|---|---|
| Text | Text with markdown and variables |
| Image | An image (upload or URL) |
| GIF | A GIF picked from Giphy search |
| Video | A video (upload, URL or YouTube/Vimeo) |
| Audio | An audio file (upload or URL) |
| File | A downloadable file (upload or URL); shows `.fb-file` with original name and size |
| Link | A link with preview |
| Buttons | Text plus buttons (see below) |
| Quick replies | Short reply chips (see below) |
| Card | One card with image, title, text and buttons |
| Carousel | Several cards side by side |
| List | A list of items with title, text and optional image |
| Embed | Iframe or custom HTML, sandboxed |
| Typing delay | A pause with the typing indicator |

Consecutive node messages in the same chat turn are always shown at least 0.4 seconds apart by
default; a Typing delay node overrides that default for the next message.

### Logic nodes

| Node | What it does |
|---|---|
| Condition | Branches by comparing a variable to a value or another variable, with an operator picked from a select: equals, not equals, contains, does not contain, starts with, ends with, greater than, less than, is empty, is not empty. Several branches plus an else |
| AI | Runs a prompt (with variables). Returns either natural text saved to one variable, or structured output: a list of fields, each with a type or a fixed list of allowed values, each saved to a variable. Includes recent conversation by default (last 20 messages). Has Success and Error outputs. Use it for natural replies from API data and for smart decisions, then branch with Condition |
| Set Variable | Sets a variable to a value, another variable or a simple formula |
| API Request | Calls an API (method, URL, headers, body, all with variables). A Test button runs it once with sample values and shows the response as a field tree. Fields are mapped to variables, and later nodes drag fields in. Adding nodes after it is never blocked; before a test, the field picker says to test the request first. Outputs: Success and Error |
| Run flow | Runs another flow of the same bot |

### Action nodes

| Node | What it does |
|---|---|
| Update contact | Sets contact fields, custom attributes and tags |
| Send email | Emails the bot owner, a fixed address or the contact, with variables |
| Handoff to human | Pauses the bot for this conversation and notifies the owner, who replies from the contact page and can hand back to the bot. The widget stays usable so visitor messages are still saved and shown live |
| Stripe checkout | Creates a Stripe checkout for chosen EUR products, sends the pay button, and optionally runs flows after payment or cancellation |

### Stripe checkout confirmation

- **Connections:** each bot saves its own Stripe secret key (validated, encrypted, masked). When
  the key is saved, a webhook endpoint is created through the Stripe API at
  `{APP_URL}/api/stripe/webhook/{botId}` for `checkout.session.completed`,
  `checkout.session.async_payment_succeeded` and `checkout.session.async_payment_failed`. The
  returned signing secret (`whsec_...`) is stored encrypted and never shown. Connections shows
  **Webhook connected**; if `APP_URL` is not https it shows a warning that webhooks need a public
  https URL. Changing or removing the key deletes the old Stripe webhook endpoint first.
- **Checkout session:** every session carries metadata `botId`, `contactId`, `flowId` and
  `nodeKey`. `success_url` is `{APP_URL}/pay/success?session_id={CHECKOUT_SESSION_ID}` and
  `cancel_url` is `{APP_URL}/pay/cancel?session_id={CHECKOUT_SESSION_ID}`. Both pages show a short
  message and let the visitor close or return to the chat. All URLs are built from `APP_URL`.
- **Node settings:** optional **After payment, run flow** and **If cancelled, run flow** pickers.
  Each lists **Don't run a flow**, the other nodes of this flow (`Node: ...`, starting the run at
  that node) and the bot's other flows (`Flow: ...`).
- **Canvas:** Stripe checkout shows **Next**, a green dot with **Success**, and a red dot with
  **Cancelled**. Success/Cancelled targets appear as edges after the node (or can be wired by
  dragging from the handles); a target in another flow shows a dashed violet **Flow: name**
  indicator after the node. Condition flow targets use the same canvas indicator.
- **Webhook:** `POST /api/stripe/webhook/{botId}` verifies the `Stripe-Signature` with that bot's
  signing secret and rejects invalid signatures. Each Stripe event id is processed only once.
  When a session is completed and paid (or `async_payment_succeeded`), it saves
  `{payment_status}` (`paid`), `{payment_amount}` (major units, e.g. `10.00`) and
  `{payment_currency}` (e.g. `EUR`) as flow variables for the run, then runs the After payment
  target (another flow or a node of the same flow) in that contact's conversation; messages are
  stored and broadcast live (Centrifugo). On `async_payment_failed`, it sets `{payment_status}`
  to `failed` and runs the If cancelled target.
- **Cancel page:** verifies the session belongs to the recorded bot with its Stripe key, then runs
  the If cancelled flow once with `{payment_status}` = `cancelled` (plus the amount and currency).
- **Test chat:** keeps refusing to create real checkouts.

### Voice (ElevenLabs)

- **Connections:** per-bot ElevenLabs API key validated on save, encrypted with `ENCRYPTION_KEY`, masked in
  the UI and never sent to the browser. Voice dropdown loads `GET /v1/voices` server-side (premade +
  account voices), sorted by name. **Test** plays the selected voice's `preview_url` directly (free,
  no generation). Two switches enable **Voice replies (TTS)** and **Voice messages (STT)**.
  Disconnecting clears the key, selected voice and both switches.
- **STT (Voice messages):** when enabled, the widget shows a record button next to send. Max 30
  seconds with a visible timer and automatic stop. Duration is measured while recording and stored
  with the message (Chrome WebM otherwise shows 0:00); the custom player also probes older visitor
  audio messages for their duration. Audio is uploaded and saved under
  `public/uploads/<botId>/` like other uploads, then transcribed server-side with ElevenLabs Scribe.
  The transcript goes through the exact same pipeline as a typed message (AI routing, triggers,
  flows). The widget shows the audio player for the visitor's message; the contact page shows the
  audio player plus the transcript. If transcription fails, the bot replies
  “Couldn't understand the audio, please try again or type.” and no AI call is made. The free AI
  limit is unchanged: only the AI reply counts, exactly as for a typed message.
- **TTS (Voice replies):** only normal AI text replies are converted. Flow nodes (Text or any other),
  AI node output, structured data, button labels, system messages and human agent replies during
  handoff are never converted. The audio is generated once with the selected voice, saved under the
  bot's uploads, and attached to the message so reloads reuse the file. The widget shows the reply
  text plus an audio player; only the newest audio autoplays when it arrives (older players stay
  normal), and blocked autoplay simply leaves the player. The contact page shows text plus player.
  On TTS failure the text is sent alone and the error is logged.
- **Costs:** every ElevenLabs call uses the bot's own saved key, never a platform key.

### Buttons and quick replies

- Each one opens a URL or runs another flow (e.g. Yes runs flow A, No runs flow B).
- On click, each can also save a value to a variable or the contact, e.g. `{plan} = Pro`.
- A click shows as the visitor's message in the widget and in the contact page chat (live), and
  is saved in the history.
- Clicks are handled by code directly, with no AI call. If the flow a button runs has a trigger
  with missing parameters, the AI asks for them.

## 4. Variables

All variables are used the same way: `{name}`.

| Type | Lifetime | Examples |
|---|---|---|
| Contact fields and custom attributes | Permanent, per contact | `{name}`, `{email}`, `{company}` |
| Flow variables | One flow run | `{order_status}`, `{payment_status}`, `{payment_amount}`, `{payment_currency}` |
| Bot variables | Permanent, same for every visitor, set by the agency | `{support_email}`, `{opening_hours}` |
| System variables | Read only, filled automatically | `{bot_name}`, `{today}`, `{visitor_country}`, `{is_open}` |

Where each type is stored:

- **Contact fields:** the existing columns of the contacts table (name, email, phone, avatar).
  `{name}` reads and writes the contact's name. They are built in and can't be deleted.
- **Custom attributes:** defined per bot (name, type) in their own table, with one value per
  contact in a values table (contact, attribute, value). Shown on the contact page under the
  built-in fields.
- **Flow variables:** kept in memory during one flow run only, not saved. Stripe checkout
  confirmation flows receive `{payment_status}`, `{payment_amount}` and `{payment_currency}`
  automatically; these reserved names cannot be used by other variables.
- **Bot variables:** defined per bot with one value each, in their own table.
- **System variables:** computed on the fly, never stored. `{is_open}` is `yes` while the current
  time is inside the bot's business hours and `no` outside them (including holidays); when business
  hours are disabled it is always `yes`.
- One variable picker lists all types together, grouped by type.

Variables tab (a page in each chatbot, next to Flows):

- Contact fields: listed, read only.
- Custom attributes: create (name, type), rename, delete.
- Bot variables: create (name, value), edit the value, rename, delete.
- System variables: listed, read only, with what each one contains.
- Every variable picker in the builder has a small + button to create a new variable on the spot.
- Deleting one that a flow uses shows a warning first.

When the AI uses API results, it only sees mapped fields, never the raw response.

## 5. Builder

- Visual canvas (React Flow): drag nodes, connect them, auto layout, undo and redo.
- **Drafts:** every change in the builder autosaves to a draft copy of the flow (debounced), with a
  small "Saving… / Draft saved" indicator. Visitors always use the live version.
- **Publish:** replaces Save. Publish runs the existing validation and, if it passes, copies the
  draft to live. Errors show on the nodes. There are no version numbers and no history: one live
  copy and one draft per flow.
- **Unpublished changes:** shown when the draft differs from live. **Discard** resets the draft to
  the live version (with a confirmation).
- The flows list shows a red mark on every flow that has unpublished changes.
- Trigger settings and the flow name are part of the draft and only go live on Publish.
- The **Active** switch is not part of the draft: turning a flow on or off applies immediately.
- Existing flows: their current state becomes both live and draft.
- **Test chat:** beside the canvas, runs the draft and shows which trigger ran and why.
- Warn about unsaved changes when leaving the page while a draft change is still pending.
- Desktop only; small screens show a friendly message.

## 6. AI models and usage

| Option | Key | Limit |
|---|---|---|
| Free (included): OpenAI GPT-6 Luna | Platform OpenAI key | 300 AI calls per bot per month |
| OpenAI GPT-6 Luna (your key) | Agency's own key | Unlimited |
| Gemini Flash-Lite (your key) | Agency's own key | Unlimited |
| GLM Flash (your key, free) | Agency's own Z.ai key | Unlimited, for testing |

- Every typed message and every AI node run is one AI call and counts toward the free limit.
- Clicks do not count.
- When the limit is reached, AI replies show the bot's fallback message.
- If an agency's own key fails, the bot never switches to the platform key.
- Test chat never counts toward the free limit.

## 7. Widget style (Style tab)

Each bot has a Style tab with a simple theme form on the left and a live preview of the real widget
on the right. The form replaces the old per-property style controls; everything is saved per bot.

Theme fields:

- **Brand color:** header, visitor bubbles, buttons, send button and launcher.
- **Mode:** light or dark.
- **Font:** self-hosted, no Google Fonts/CDN requests (GDPR). System, Inter, Roboto, Open Sans,
  Lato, Nunito, Poppins, Montserrat, DM Sans, Manrope, Quicksand, Rubik, Playfair Display,
  Merriweather, Cairo, Tajawal and Noto Sans Arabic (the last three include Arabic + Latin).
  The list lives in one config file, `src/lib/widget-fonts.ts`, with files in `public/fonts/`.
  The Style tab uses a keyboard-accessible custom dropdown grouped as Clean, Friendly, Elegant
  and Arabic + Latin, with each font name shown in its own font. The widget's theme stylesheet
  includes `@font-face` rules only for the selected font, so it loads only that font from our
  server.
- **Avatar:** upload or remove; this is the only place to change the bot's picture (single `Bot.avatarUrl`
  field, used by the widget header, dashboard bot list, contact page and preview).
- **Bot name:** read-only text with an **Edit in Configurations** link; the preview reads the name from
  the bot.
- **Header subtitle** (e.g. "Online", "Replies in a few minutes").
- **Launcher icon** (default, bot avatar or uploaded image) and **position** (bottom right or
  bottom left).
- **Corner style:** rounded or square.
- **Widget size:** compact, normal or large.
- **Reset to default style** (visible at the top of the page and bottom of the form) opens a
  confirmation dialog (“This resets all theme settings and removes your custom CSS”), restores every
  style setting to its default, clears custom CSS, saves and updates the preview. Bot name and avatar
  are kept (name is edited only in Configurations; avatar only here). **Save** persists edits.

Live preview: the real `/chatbot/[publicId]?preview=1` page in an iframe, showing sample messages
(bot text, visitor text, buttons, a card, and a playable audio message served from
`/uploads/preview/sample-voice.mp3`) and updating instantly as the form changes. Preview mode makes
no history, realtime or AI calls and simulates replies locally. The single preview frame matches the
selected widget size.

Custom CSS:

- Collapsed **Advanced** section with one CSS editor box, saved per bot.
- Injected inside the widget iframe after the theme styles so it can override everything.
- Limit: 20 KB. Non-CSS is stripped (`</style>`, script tags/HTML, external `@import`).
- The documented class list is shown next to the box. These class names are stable and never
  renamed: `fb-container`, `fb-header`, `fb-avatar`, `fb-body`, `fb-bubble-bot`,
  `fb-bubble-visitor`, `fb-button`, `fb-file`, `fb-quick-reply`, `fb-card`, `fb-carousel`,
  `fb-audio`, `fb-input`, `fb-send`, `fb-record`, `fb-launcher`, `fb-greeting` (plus helpers
  `fb-title`, `fb-subtitle`, `fb-bubble-text`, `fb-card-title`, `fb-card-text`, `fb-caption`,
  `fb-list`).
- File messages use `.fb-file` with a neutral default style (file icon, original name, size) and
  download using the original uploaded file name, not the generated storage UUID.
- Launcher position, panel size, corners, dark panel background, launcher icon and proactive
  greeting are applied by `public/widget.js` from the public widget config. Custom CSS stays inside
  the iframe except `.fb-launcher` and `.fb-greeting` rules, which are sanitized, scoped under
  `#fb-widget` and applied to the host-page embed shell so they never affect the client's website.

## 8. Tools tab

Each chatbot's Tools tab has eight sections: Magic Link, QR Code, Chatbot Menu, Allowed Domains,
Business Hours, Proactive Greeting, Export and Logs. Products are not stored in FusionBot; Stripe
remains the source of products.

- **Magic Link:** enter an `http`/`https` website URL and generate a signed link using **`DEMO_URL`**
  (separate origin, e.g. `http://127.0.0.1:3000` locally / `https://demo.fusionbotai.com` in
  production). The demo origin is restricted by `src/proxy.ts` to `/demo/*` and public widget
  endpoints only (no dashboard, auth or private APIs), and the dashboard session cookie is host-only.
  The token is signed over the link id, bot id and URL (HMAC-SHA256 with `SESSION_SECRET`) and checked
  against the stored `MagicLink` row, so it can't be edited to show another bot and deleting it
  revokes it. If the site allows framing, it is shown full-screen in a normal iframe with the widget
  injected on top. The probe and proxy fetch are plain server requests (generic `GuzzleHttp/7`
  User-Agent, no cookies, no `Accept-Language`, redirects followed) through the SSRF-guarded public
  fetcher. Blocking matches the 2024 demo: any `X-Frame-Options` header or a `Content-Security-Policy`
  header containing `frame-ancestors`. When blocked, the server fetches the page HTML (http/https, 10 s
  timeout, 5 MB cap, max 3 redirects) and renders the body as-is (no `<base href>` insertion, no meta
  tag removal) in `<div id="content" style="width:100%;height:100%;overflow:auto">…</div>` on a page
  with `html,body{height:100%;margin:0;overflow:hidden}`, with the dismissible top banner ("Demo
  preview of {site} with {bot name}. Some parts of the site may not work in preview.") and the bot
  widget script loaded after the content. Fetched HTML is cached for 10 minutes per URL. If the
  proxied fetch fails (site down, blocked, not HTML, too large, timed out), the friendly fallback card
  with the site name, "This site can't be previewed live" and an open-in-new-tab button is shown. The
  list supports copy, open and delete.
- **QR Code:** choose the target (widget page `/widget/[publicId]` or full-screen chatbot
  `/chatbot/[publicId]`), size (128/256/384/512 px), foreground and background colors, and preview.
  Download PNG or SVG. Encoding is local in `src/lib/qr.ts` (no dependency).
- **Chatbot Menu:** widget header menu stored in `Bot.menuConfig`. Built-in switches: Restart
  conversation (clears older messages + handoff) and Talk to a human (sets handoff). Custom items
  have a label and an action (open URL or run flow), drag to reorder, max 8. The menu icon is hidden
  when nothing is enabled. Menu clicks appear as visitor messages like button clicks; built-ins use
  `/api/chat/menu`, custom items reuse `/api/chat/click`.
- **Allowed Domains:** per-bot hostname list (`example.com`, `*.example.com`) stored in
  `Bot.allowedDomains`. Empty list = allowed everywhere, with a warning recommending configuration.
  Enforced server-side on every widget request (config load, visit, logo/icon, chat history/message,
  click, menu, realtime token, audio upload) using the embedding page origin plus `Origin`/`Referer`.
  Blocked requests return a clear error and the widget renders nothing. localhost, preview, magic link
  and QR pages are always allowed. Not copied on duplicate.
- **Business Hours:** timezone, opening ranges per weekday (multiple ranges, overnight supported),
  holiday dates and an optional offline message, stored in `Bot.businessHours`. Outside hours the
  widget header shows "Away" with a grey dot (inside hours: "Online" with a green dot) and updates
  live while the widget is open; the optional offline message is shown as a notice only when set
  (otherwise no banner). Talk to a human / Handoff tells the visitor the team will reply when open
  while still recording handoff and notifying the owner. `{is_open}` (yes/no) is available to
  Condition nodes. Business hours only affect the displayed status and human availability/handoff
  wording; the AI keeps answering 24/7.
- **Proactive Greeting:** short bubble above the launcher after X seconds (default 8), stored in
  `Bot.proactiveGreeting`, optional URL contains/equals rules. Shows once per visitor per day; close
  hides it, click opens the widget. Styled with the theme; class `.fb-greeting`.
- **Export:** server-generated CSV downloads for Contacts (all fields, tags, created date, custom
  attributes) and Conversations (contact, date, sender, message text, voice transcript, optional date
  range), restricted to the bot owner/admin.
- **Logs:** one plain-language list of errors/warnings per bot: failed API Request nodes, invalid or
  out-of-credit AI/ElevenLabs/Stripe keys, free AI limit reached, failed emails, failed webhooks and
  failed transcriptions. Rows show date, type, message, flow/node when relevant and a conversation
  link when relevant; secrets are never shown. Filter by type and date, refresh, or clear all. Entries
  are kept for 30 days; test chat is not logged.

### Duplicate bot (Chatbots list)

- **Duplicate** on each bot in the Chatbots list creates `<name> (copy)` with `Bot.active = false`
  (inactive; toggle **Chatbot active** in Configurations to enable public widget/chat access).
- Copies configuration, style/custom CSS, flows with triggers/nodes and drafts (flow references
  remapped), custom attributes, bot variables with values, chatbot menu, business hours, proactive
  greeting and uploaded files (files copied under the new bot and upload URLs rewritten).
- Never copies contacts, conversations/messages, logs, AI/ElevenLabs/Stripe keys, Stripe webhook,
  magic links or allowed domains.

## 9. Not included

Ask node, AI Agent node, keyword triggers, Google Sheets (later), image generation, voice, Wait, Code
step, Random, MCP, templates, analytics, other channels.
