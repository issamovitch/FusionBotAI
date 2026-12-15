# Flows audit

## Source

The spec was originally read from `C:\Users\issam\Downloads\FLOWS_SPEC.md.pdf`
(`docs/FLOWS_SPEC.md` was not present in the workspace). Every numbered section
of the PDF was checked against the implementation. `docs/FLOWS_SPEC.md` now
contains the same spec updated with the draft/Publish system; the draft
requirements were verified separately (builder autosave, Publish validation and
copy, Discard, unpublished label/list red dot, draft-aware test chat, trigger
and name in draft, Active immediate) and are implemented as specified.

Legend: **M** = mismatch, **P** = partial / implementation different, **OK** =
implemented as specified, **U** = unverified without a live provider/key.

---

## Mismatches found

| # | Spec reference | Spec requirement | Build behaviour | Status |
|---|---|---|---|---|
| M1 | §1 How the bot works | Every typed visitor message goes to the AI. | An active Conversation-start flow on the first message returns the flow output and does **not** call the AI router/answer. This follows the earlier build decision, but differs from the literal spec. | M |
| M2 | §1 How the bot works | The AI receives the last 20 messages. | Main chat routing/answers receive 20 messages. AI **nodes** only include them when "Include recent conversation" is enabled (default on, added by a later correction). Turning it off violates the literal rule. | P |
| M3 | §3 Text node | Text with markdown and variables. | Variables are interpolated. Markdown is rendered as plain text (`whitespace-pre-wrap`); headings, bold, lists and links are not formatted. | M |
| M4 | §3 API Request | Later nodes drag fields in. | Mapped fields become flow variables and appear in later node variable pickers, but there is no drag-and-drop from the response field tree into later nodes. | P |
| M5 | §3 API Request | Before a test, the field picker says to test the request first. | The message appears in the API Request node's mapping area. Later nodes' variable pickers do not show it, and manual dot-path mapping remains available at all times (explicit later requirement). | P |
| M6 | §3 Stripe checkout | Creates a checkout for chosen **products** (prices in euros) and sends the pay button. | The node selects one price; the Checkout Session has one line item with quantity 1. Multiple products/quantities are not supported. The price picker filters to EUR, but the manual Price ID fallback can point to a non-EUR price. | P |
| M7 | §3 Update contact | Sets contact fields, custom attributes and tags. | Tags and contact fields/attributes work. The target picker also lists bot and flow variables, and validation does not restrict targets to contact fields/attributes, so a node can write a bot/flow variable through "Update contact". | P |
| M8 | §4 Variables (contact fields) | `{name}` reads and writes the contact's `name` column directly. | There is no `name` column. `{name}` reads first + last name joined and writes by splitting on the first space, per the explicit later correction. | M (spec wording) |
| M9 | §4 Variables (custom attributes) | Custom attributes are shown on the contact page under the built-in fields. | Definitions and values are stored and editable via the Variables tab/flow runtime, but the contact detail page does not display custom attribute fields. Tags are displayed/editable; custom attributes are not. | M |
| M10 | §4 Variables (pickers) | Every variable picker in the builder has a small + button to create a new variable on the spot. | Most pickers have the + dialog. The Update contact target picker sets `allowCreate={false}`. | P |
| M11 | §4 Variables (AI + API) | When the AI uses API results, it only sees mapped fields, never the raw response. | API Request has an optional raw-response variable and an empty dot-path mapping can store the whole body; both are exposed as variables and can be referenced in AI prompts. | M |
| M12 | §6 AI models and usage | Clicks do not count toward the free limit. | A click that triggers a flow with missing AI-trigger parameters records one free call (`result.aiUsed` in `/api/chat/click`), following the earlier build decision. This differs from the spec. | M |
| M13 | §6 AI models and usage | When the limit is reached, AI replies show the bot's fallback message. | Typed-message fallback uses the bot fallback. A click-triggered missing-parameter question at the cap uses a generated `fallbackQuestion`, not the bot fallback. Conversation-start flows still run at the cap and AI nodes follow their Error output (both explicit earlier corrections). | P |

---

## Line-by-line audit

### 1. How the bot works

| Requirement | Status | Notes |
|---|---|---|
| Every typed message reaches AI with system instructions, last 20 messages and triggers as tools | P | M1 first-message conversation start bypass; M2 AI-node history toggle. Main chat path uses the last 20 and function tools. |
| AI answers normally or calls a trigger | OK | `runTypedMessage` + `ai.route`. |
| Missing trigger parameters are asked naturally, in any language, never guessed; values validated by type and saved | OK | `askForParameters`, `validateParameterValue`, `writeRuntimeVariable`. Not live-tested against a real model (U). |
| Flow runs start to finish, never waits for typed input | OK | Engine loops nodes synchronously; parameter collection happens before the flow. |
| Flow never pauses; branching via buttons that run other flows | OK | Condition branches and Run flow/buttons execute without suspending; Handoff only pauses bot replies as specified in the action section. |
| Typing instead of clicking is a normal AI message; AI sees buttons in history | OK | Button/quick-reply/card/carousel/pay-button labels are now appended to `Message.content` for history; button clicks are stored as visitor messages. |
| AI only decides; code saves values, calls APIs, sends messages, runs flows | OK | Engine/chat runtime does all writes/API/email/Stripe work. |
| Live sync between widget and contact page | OK | `broadcastMessage`, `useRealtime`, live contact refresh. |

### 2. Triggers

| Requirement | Status | Notes |
|---|---|---|
| Start node created automatically, cannot be deleted, holds trigger and shows it | OK | Virtual Start node in the builder; always present, non-deletable, shows trigger summary. Stored as flow fields rather than a step row (implementation detail). |
| Flow settings only name and on/off | OK | Start/trigger is separate from settings. |
| Trigger types None / Conversation start / AI | OK | All three supported. |
| AI trigger: name, description, optional parameters; every parameter required | OK | `validateTrigger` and trigger editor. |
| Parameters: name, description, type (text/name/email/phone/number/date), variable; + creates variable | OK | `FlowTriggerParameter`, `VariablePicker` with create. |
| AI asks missing, never invents, validates type | OK | `askForParameters`, `validateParameterValue`. U live model phrasing. |
| Trigger names natural, any language, unique per bot; hidden stable internal ID | OK | Tool name is stable flow id; trigger name/description are tool description; unique case-insensitive check. |
| Deleting a flow used by a button/another flow warns first | OK | Delete API returns `usedBy`; panel confirmation; force option. |
| Max 30 triggers per bot, one config value | OK | `FLOWS_MAX_TRIGGERS_PER_BOT` default 30, max 1000. |

### 3. Nodes

#### Content nodes

| Node | Status | Notes |
|---|---|---|
| Text (markdown + variables) | M | Variables OK; markdown not rendered (M3). |
| Image (upload or URL) | OK | Upload + URL, caption, shared renderer. |
| GIF (Giphy search) | OK | Server-side Giphy Search API; picker with default results, no GIF upload. |
| Video (upload, URL, YouTube/Vimeo) | OK | Direct video or YouTube-nocookie/Vimeo embed. |
| Audio (upload or URL) | OK | Audio player. |
| File (upload or URL) | OK | Download link. |
| Link with preview | OK | OG metadata cache + editable preview fields. |
| Buttons (text + buttons) | OK | URL/flow actions, optional save value; clicks persisted. |
| Quick replies (short chips) | OK | Same actions, chip renderer. |
| Card (image/title/text/buttons) | OK | Card payload. |
| Carousel (several cards) | OK | 1–10 cards, scrollable. |
| List (items with title, text, optional image) | OK | 1–10 items. |
| Embed (iframe or custom HTML, sandboxed) | OK | `sandbox` without same-origin. |
| Typing delay (pause with typing indicator) | OK (P implementation) | Reveal metadata with widget typing indicator; messages before delay appear immediately, history instant. Server does not literally sleep. |
| Content nodes render same in widget and contact page | P | Shared `FlowMessage`; contact page buttons are disabled/read-only while widget buttons are interactive. |

#### Logic nodes

| Node | Status | Notes |
|---|---|---|
| Condition: compare variable to value/another variable; operators list; several branches + else | OK | Operators match the spec list; up to 20 rules + else; canvas handles and target selects. |
| AI: prompt with variables; text or structured fields with type/fixed list, each saved to variable | OK | Types: text/number/yes-no/fixed list; structured output schema/enum; fields saved to variables. U live provider calls. |
| AI: "use for natural replies from API data and smart decisions, then branch with Condition" | OK | AI node follows Success/Error then any Condition via next connections. |
| Set Variable: value, another variable, simple formula | OK | Value/template, variable copy, arithmetic `+ - * / %` with parentheses. |
| API Request: method, URL, headers, body with variables | OK | All supported; SSRF-guarded; 512 KB response cap. |
| API Request: Test button with sample values, field tree, clickable mapping | OK | `POST /api/chatbots/[id]/api-test`; heuristic samples; clickable tree; variable picker with +; manual dot-paths. |
| API Request: later nodes drag fields in | P | Later pickers receive variables; no drag gesture (M4). |
| API Request: adding nodes after never blocked; before a test picker says test first | P | No Save block; message shown in API node only (M5). |
| API Request: Success and Error outputs | OK | Branch handles, runtime follows both HTTP and network error. |
| Run flow: another flow of same bot | OK | Runs target to completion then continues; 5-run chain cap. |

#### Action nodes

| Node | Status | Notes |
|---|---|---|
| Update contact: fields, custom attributes, tags | P | Works; target picker is over-permissive (M7). |
| Send email: owner, fixed address, or contact, with variables | OK | Variable interpolation in subject/body/custom email; test chat skips; SMTP failure logs and continues. U live SMTP. |
| Handoff to human: pauses bot, notifies owner; owner replies and can hand back | OK | `handoffAt`, owner email, widget input remains enabled with note, visitor messages saved/live, admin reply does not clear, Hand back button clears. Test chat does not simulate pause. |
| Stripe checkout: chosen products (EUR) + pay button | P | One EUR price + Checkout Session + pay button; no multi-product/quantity (M6). U live Stripe. |

#### Buttons and quick replies

| Requirement | Status | Notes |
|---|---|---|
| Each opens a URL or runs another flow | OK | `FlowButtonAction` URL/flow; nested chain limit. |
| On click can save a value to a variable or contact | OK | `FlowClickSave` variable/contact_field, interpolated. |
| Click shows as visitor message live and in history | OK | `/api/chat/click` stores role=user and broadcasts. |
| Clicks handled by code, no AI call | OK | Unless target AI trigger needs parameter collection, then AI asks. |
| Click flow with missing trigger params -> AI asks | OK | `runButtonAction` parameter check + `askForParameters`. |

### 4. Variables

| Requirement | Status | Notes |
|---|---|---|
| All variables use `{name}` | OK | Shared `VARIABLE_TOKEN` and interpolation. |
| Contact fields and attributes permanent per contact | OK | DB columns / attribute value table. |
| `{name}` reads/writes contact name column directly | M | No `name` column; join/split first/last per later correction (M8). |
| Flow variables one run, in memory, not saved | OK | `runtime.flowVariables`; not persisted. |
| Bot variables permanent, same all visitors | OK | `BotVariable` table. |
| System variables read-only, computed | OK | `bot_name`, `today`, `visitor_country`; write targets blocked/system read-only. |
| Custom attributes defined per bot (name, type), one value per contact in values table | OK | `ContactAttribute`/`ContactAttributeValue`. |
| Custom attributes shown on contact page under built-in fields | M | Not displayed on contact detail (M9); tags are displayed/editable. |
| One variable picker lists all types grouped | OK | `VariablePicker` groups contact/custom/bot/flow/system. |
| Variables tab: contact fields read-only | OK | `VariablesPanel`. |
| Variables tab: attributes create/rename/delete | OK | APIs + panel. |
| Variables tab: bot variables create/name/value/rename/delete | OK | APIs + panel. |
| Variables tab: system variables listed read-only with description | OK | Panel. |
| Every picker has + create button | P | Update contact target picker suppresses + (M10). |
| Deleting variable used by a flow warns first | OK | `flowsUsingVariable`, delete-used warning/force. |
| AI using API results only sees mapped fields, never raw response | M | Raw response variable and whole-body mappings exposed (M11). |
| Bot-wide variable name uniqueness (from build brief) | OK | Case-insensitive checks on Variables tab, trigger params and node write targets. |

### 5. Builder

| Requirement | Status | Notes |
|---|---|---|
| React Flow canvas: drag nodes, connect, auto layout, undo/redo | OK | Verified in builder implementation. |
| One Save; saved flow live immediately; no drafts/publishing/versions | OK | `PATCH` replaces flow and steps; no draft state. |
| Save checks errors (unconnected, missing settings, loops) and shows on nodes | OK | `validateFlowInput`, graph/node/trigger validation, issue click focus. |
| Warn unsaved changes when leaving | OK | `beforeunload`, tab-switch and close confirmations. |
| Test chat beside canvas runs saved flow and shows trigger/why | OK | Test-chat panel runs DB-saved flow, trace. |
| Desktop only; friendly message on small screens | OK | `lg:hidden` desktop notice and `hidden lg:block` builder. |

### 6. AI models and usage

| Requirement | Status | Notes |
|---|---|---|
| Free (included): platform OpenAI key, GPT-6 Luna, 300 calls/bot/month | OK | `resolveBotAi` free uses platform OpenAI; env cap default 300; usage anchored monthly to bot creation. |
| OpenAI/Gemini/Z.ai own key unlimited | OK | Own-key providers do not use platform fallback; usage recording limited to free bots. |
| Every typed message and every AI node run counts; clicks do not | M | Typed + AI nodes count; click parameter-collection turn also counts (M12). Test chat is free as required by earlier decision. |
| At limit AI replies show bot fallback | P | Typed fallback uses bot fallback; click parameter question uses generated fallback (M13); conversation-start/AI-node behaviour follows earlier corrections. |
| Agency key failure never falls back to platform key | OK | `resolveBotAi` ownKeyMode has no platform fallback. |

### 7. Not included

| Item | Status |
|---|---|
| Ask node / AI Agent / keyword triggers / Google Sheets / image generation / voice / Wait / Code / Random / MCP / templates / analytics / other channels | OK — none implemented as nodes/triggers. |
| Extras beyond the PDF requested later | API raw-response variable, AI recent-history toggle, AI Success/Error outputs, manual dot-path mappings, contact tags UI, handoff list badge/count, widget Delete conversation menu. These are user-requested additions and are noted here rather than hidden. |

---

## Unverified / manual QA (no live API calls)

- **U** AI routing, parameter asking, AI structured output, and model fallbacks were not live-tested. Fixed-list structured output uses provider schemas; Z.ai `json_schema` support is provider-dependent.
- **U** Stripe key validation, EUR price fetch and Checkout Session creation require a real key.
- **U** Send email requires real SMTP delivery to verify; test chat skips it.
- **U** Link preview only reads server-rendered HTML; JS-only pages can return empty metadata.
- **U** Test chat does not simulate handoff pause; hidden test contact remains test-only.
- **U** Uploads are removed on bot/agency delete but not per-flow delete.
- **U** Rate limiting is in-memory (single process).

## Checks run

- `npm run typecheck`
- `npm run lint`
- `npm test` (existing 41 tests)
- `npm run build`

All pass after the final changes. No temporary diagnostic bots, uploads, scripts or test data remain.
