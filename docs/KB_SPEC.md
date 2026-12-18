# FusionBot Knowledge Base spec

## Scope (first version)

Sources: file uploads only: PDF, DOCX, TXT.

Website URLs, plain text and Q&A pairs come later. Do not build them now.

## Who can use it

The Knowledge Base needs the bot to use the agency's own AI key (OpenAI, Gemini or
Z.ai).

Bots on the "Free (included)" model option cannot use it. The tab shows a short message
explaining this, with a link to Connections or the model setting.

Later it will be limited to higher plans. Keep a single check so plan gating can be added in
one place.

## Storage

Embeddings are stored in the existing Postgres database with the pgvector extension. No
separate vector server.

Keyword search uses Postgres full-text search on the same chunks. Each chunk has a
generated `tsvector` column using the `simple` configuration (language-neutral, no
language-specific word lists or stemming) with a GIN index.

Every provider embeds at 1024 dimensions, so one vector column works for all:

- OpenAI: `text-embedding-3-small` with dimensions 1024
- Gemini: `gemini-embedding-001` with output dimensionality 1024
- Z.ai: `embedding-3` with dimensions 1024

Each indexed file stores which provider and model embedded it.

## Limits

- Max 10 MB per file.
- Max 20 files per bot.
- Clear error messages when a limit is reached.

## Upload and processing

1. The agency uploads a file in the Knowledge Base tab.
2. The file is processed in the background: extract text, split into chunks, embed with the
   bot's provider and key, save.
3. Chunking targets about 350 tokens per chunk with about 50 tokens of overlap (estimated
   at 4 characters per token). Chunks split at paragraph and sentence boundaries, never
   mid-word or mid-sentence. A section heading is kept with the text under it and repeated
   on every chunk in a long section. The target size and overlap live in
   `src/lib/knowledge/config.ts`.
4. Each file shows a status: Processing, Ready, or Failed (with a plain-language reason,
   also written to the Logs tab).
5. Each file has Re-index and Delete buttons. Delete removes the file and all its chunks.
6. A scanned PDF with no extractable text fails with the reason "No text found in this file".

## Automatic re-index

- When the bot's AI provider or key changes, all its files are re-indexed automatically,
  because embeddings from different models can't be mixed.
- When the chunking or keyword index format changes, files indexed with an older format
  version are re-indexed automatically at server startup and when the Knowledge Base tab
  loads the bot's files. Files are marked Processing until the new chunks are saved.
- While re-indexing, files show Processing, and search uses only files that are Ready with
  the current provider.

## Hybrid search

On every visitor message, search runs two arms over the bot's searchable chunks (Ready
files embedded with the current provider and model):

1. **Vector search:** embed the message with the bot's provider and key, then take the top
   20 chunks by cosine similarity.
2. **Keyword search:** tokenize the visitor's words with the `simple` configuration and
   search chunks with OR between terms. Terms that appear in more than half of the bot's
   searchable chunks are ignored so common words do not match everything. The top 20
   chunks are ranked with `ts_rank_cd`.

The two ranked lists are merged with Reciprocal Rank Fusion (`1 / (60 + rank)`), and the
top 5 chunks are kept. All limits and constants live in `src/lib/knowledge/config.ts`.

### Threshold floor

The vector similarity threshold is only a low floor that removes clearly unrelated chunks.
It applies only to chunks found by vector search alone; any chunk that matched by keyword
skips the threshold. Each provider has a low default value in
`src/lib/knowledge/config.ts` (OpenAI 0.2, Gemini 0.25, Z.ai 0.2), calibrated with the test
panel.

## How the AI uses it

Only chunks that pass the threshold floor are added to the AI's context. A message like
"hi" should add nothing relevant, and the AI is instructed to ignore any excerpt that does
not answer the visitor's question.

Answer priority, written into the system prompt:

1. The bot's system instructions.
2. If they don't answer it, the Knowledge Base chunks.
3. If neither answers it, general knowledge.

This works together with flows and AI triggers (function calling). The Knowledge Base
never blocks or replaces triggers.

## System instructions limit

Lower the bot's system instructions limit to 10,000 characters. Show a counter and a hint:
long content belongs in the Knowledge Base.

## Test panel

In the Knowledge Base tab: type a question and see the top 5 chunks from hybrid search.
For each chunk show:

- file name and chunk text
- vector score (and vector list position, if in the top vector matches)
- keyword rank and keyword score, or "no keyword match"
- final merged rank after RRF (and the RRF score)
- whether it would be sent to the AI

No daily limit, since it uses the agency's own key. Use the panel to calibrate the
provider's threshold floor.

## Not in this version

Website crawling, sitemaps, plain text sources, Q&A pairs.

Citations shown to visitors.
