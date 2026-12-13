# Kur — local-first learning copilot

Kur is a local-first workspace built around a model running on the user's computer. The target architecture is **local Glimmer + searchable conversation memory + a controlled tool loop + tested self-improvement**. Kur does not need a paid AI API in local mode.

## Run Muse Glimmer locally on Windows

Requirements:
- Windows 10/11, recent GPU driver, and enough free disk space.
- For the published Q4_K_M text model, plan for about 16.8 GB for the model file alone. RAM/VRAM needs are higher once context and runtime memory are included. GPU details matter for speed.
- A current llama.cpp build with Muse Glimmer support (the model card specifies build b10353 or newer).

Install the official llama.cpp Windows package using WinGet:

\`\`\`powershell
winget install llama.cpp
\`\`\`

Start the local model server (the first run downloads the model, so it needs internet; later inference can run offline):

\`\`\`powershell
llama-server -hf meta-models/Muse-Glimmer-30B-GGUF:Q4_K_M --host 127.0.0.1 --port 8080
\`\`\`

Keep that terminal open. The model server should expose its local OpenAI-compatible endpoint at http://127.0.0.1:8080/v1/chat/completions. This is a local connection, not a paid provider API. If your installed llama.cpp package does not recognize llama-server or -hf, update it to a build that supports Muse Glimmer.

Official model repository: https://huggingface.co/meta-models/Muse-Glimmer-30B-GGUF
Official model instructions: https://dev.meta.ai/docs/muse-glimmer/get-the-model

## Start Kur

In a second PowerShell window, from the Kur project folder:

\`\`\`powershell
npm start
\`\`\`

Open http://localhost:3000.

Kur defaults to **local mode**. It sends chat messages only to the local model endpoint, then saves the exchange and tool trace to data/kur-records.jsonl. No external AI provider key is needed.

Optional local settings:
- KUR_LOCAL_MODEL_URL: defaults to http://127.0.0.1:8080/v1/chat/completions; must remain localhost.
- KUR_LOCAL_MODEL: defaults to muse-glimmer-30b.
- KUR_AGENT_MAX_STEPS: tool-loop limit, default 5, maximum 8.
- KUR_DATA_DIR: data directory, defaults to ./data.
- KUR_KNOWLEDGE_DIR: knowledge folder, defaults to ./knowledge.
- KUR_DEBUG=1: show local runtime error details in the chat response.

## What the first Learning Core does

- Uses the local model for the plan/answer cycle.
- Gives the model a small, explicit tool allowlist: search saved conversations, list local knowledge files, save a candidate lesson, and propose a new tool.
- Runs tool calls in a bounded loop and saves tool results.
- Stores conversations and lessons as JSON Lines records, so later tasks can retrieve relevant prior experience.
- Keeps candidate lessons marked **unverified**. Saving a lesson does not prove it is correct.
- New tools are saved as proposals with purpose, implementation, and test ideas. Kur does not execute arbitrary model-generated code. A later self-upgrade stage must add sandboxed tests, versioning, and rollback before activating generated tools.


### Auto-upgrade and Regrut Centar roadmap

The policy for the 24/7 autonomous improvement loop and the private Regrut Centar is maintained in [`config/kur-auto-upgrade-policy.json`](./config/kur-auto-upgrade-policy.json). The current worker generates reviewable proposals using the configured local model and stores them in the existing database. It rotates its objective across database integrity, knowledge retrieval, source ingestion, model orchestration, and regression-test coverage. Authorized external model API connectors, isolated patch/test/rollback, and measured evaluation remain future stages. These are not claims that 100,000 firms or models are already connected. Automatic code application and model-weight changes remain disabled until a safe, tested pipeline exists.

## Google Gmail and Drive connection

Kur now includes a **read-only Google OAuth connector**. It can import recent Gmail messages and selected text-based Google Drive files into Kur's existing local database as `external_knowledge` records. Imported data is marked `unverified`; importing it does not train or change model weights. The connector does not send emails, edit Drive files, or delete Google content.

### Configure Google OAuth

1. In Google Cloud Console, create/select a project and enable the Gmail API and Google Drive API.
2. Configure the OAuth consent screen and add your Google account as a test user if the app is in testing mode.
3. Create an OAuth client of type **Web application**. Add this authorized redirect URI exactly: `http://127.0.0.1:3000/api/google/callback`.
4. Set these environment variables in the terminal used to start Kur. Do not put credentials in Git:
   - `KUR_GOOGLE_CLIENT_ID` — OAuth client ID.
   - `KUR_GOOGLE_CLIENT_SECRET` — OAuth client secret.
   - `KUR_GOOGLE_REDIRECT_URI=http://127.0.0.1:3000/api/google/callback`
   - `KUR_TOKEN_ENCRYPTION_KEY` — a fresh base64-encoded 32-byte key (generate with `openssl rand -base64 32`).
5. Start Kur bound to localhost. Open `GET /api/google/connect` and visit the returned `auth_url` in your browser; approve read-only Gmail and Drive access.

### Endpoints

- `GET /api/google/status` — connector configuration and connection status.
- `GET /api/google/connect` — returns a Google OAuth authorization URL.
- `GET /api/google/callback` — OAuth callback.
- `POST /api/google/sync` — import up to 25 messages from `newer_than:7d` and up to 25 supported text/Google Docs/Sheets files by default. Optional JSON: `{"max_emails":25,"max_drive_files":25,"gmail_query":"newer_than:7d"}`.
- `POST /api/google/disconnect` — revoke the current access token when possible and delete Kur's local encrypted token file.

Refresh tokens are encrypted with AES-256-GCM and saved locally in `data/google-oauth.enc.json` (file mode 0600 where supported). Back up the encryption key separately; if it is lost, Kur cannot decrypt the saved token file. Keep the server on localhost and never expose these endpoints to the public internet without authentication and CSRF/access controls. OAuth consent and API availability depend on Google's current project configuration and policies. The initial connector is manually triggered; it does not yet use Gmail/Drive push notifications or continuous background sync.

Only supported text files, Google Docs, and Google Sheets are imported in this initial version. Other formats are skipped/not imported. Syncing can store sensitive email/document content locally, so connect only an account you control, review the selected scopes, and use the disconnect/Google Account permissions controls when finished.

## Android device activity (excluding calls)

Kur's web server cannot inspect Android app activity on its own. The native companion app is a separate future milestone. The proposed opt-in design covers selected-app notifications, app usage duration, and files/text the user deliberately shares to Kur, while excluding calls, call logs, microphones, keystrokes, passwords, and hidden screen capture. See [the Android companion roadmap](./docs/android-companion-roadmap.md). These device features are **not implemented yet**.

## Important limitations

- The model file is not included in this Git repository; download it separately from the official model repository.
- The initial memory search is simple text matching, not semantic/vector search.
- The initial tool loop depends on the local runtime supporting OpenAI-compatible tool calls. If tool calls are not supported by the selected build, ordinary chat may work while tool use fails.
- Conversation history is saved locally; this first version is not yet a multi-model browser chat client. Websites and other AI chat interfaces require internet and must permit the interaction.
- Local mode is the default. The previous provider-proxy mode is available only when explicitly setting KUR_MODE=provider and configuring provider credentials.
- Do not expose this development server directly to the public internet without authentication and access controls.

## Current project files

- agent/kur-core.mjs — local model adapter, bounded tool loop, memory search, lesson saving.
- database/store.mjs — persistent JSONL records.
- browser/kur-browser.mjs — curated public-web fetch prototype.
- server.mjs and index.html — local dashboard and HTTP server.

## Unified dictionary and fast prefix search

Kur now includes a local dictionary/tokenizer module in `agent/kur-tokenizer.mjs`. It uses two-character base units and stores grouped chunks of 2, 4, 6, 8, 10, 12, and 14 characters. A final single character is preserved as its own unit. Learned entries and token IDs are persisted in `data/kur-dictionary.json` by default.

The dictionary endpoints are available while Kur is running:

- `GET /api/dictionary/status` — word and token counts.
- `GET /api/dictionary/search?q=mak&limit=20` — quick prefix search (for incremental input such as M → MA → MAK).
- `POST /api/dictionary/learn` — add or update a word. Example JSON: `{"word":"македонски","language":"mk","note":"user-provided word"}`.

The dictionary is a local lookup and memory layer. It does **not** replace the tokenizer bundled with Muse Glimmer/Spark and does not train or alter model weights. The dashboard includes a basic word-entry and prefix-search panel. The automated tests are included; run `npm test` locally to execute them. Runtime behavior has not yet been verified in this environment.

## Curated source catalog and dashboard

The dashboard reads `config/kur-source-catalog.json` through `GET /api/sources/catalog`. It groups approved reference sites into AI companies/models, sports results, F1/football news, sports-betting information, and sports-analysis video pages. Users can filter categories and open source links.

A catalog entry is a reference, not proof that Kur can automatically extract its content. The current RSS collector remains limited to the approved Node.js and GitHub feeds described below. Sports scores and bookmaker odds need a working data provider/API and appropriate credentials; this catalog does not imply live scores or live odds are connected. The dashboard's Sync button triggers the existing RSS collector only.

## Automatic public-source collection

Kur can periodically collect titles and short summaries from two pre-approved official software feeds: the Node.js blog and GitHub Changelog. It does not read private chats or scrape other users. New records are saved as `external_knowledge` with status `unverified`; collection is not the same as fact-checking or model training.

- `GET /api/sources/status` — lists configured feeds and whether automatic sync is enabled.
- `POST /api/sources/sync` — run a sync manually.
- Automatic sync runs shortly after startup and then every 6 hours.
- Set `KUR_SOURCE_SYNC=0` to disable automatic sync.
- `KUR_SOURCE_FEEDS` can select feed URLs, separated by commas, but the current security allowlist accepts only HTTPS feeds hosted on `nodejs.org` or `github.blog`.

The collector limits response size, uses a timeout, rejects redirects, and does not execute feed content. Retrieved items are stored locally for later search. It does not change Muse model weights. This initial collector and its parsing behavior still need local tests before being treated as production-ready.

## Scaling the source registry toward 100,000 sources

`config/kur-source-registry-policy.json` defines the target registry capacity and safe growth rules. The target is **100,000 registered sources**, not a claim that 100,000 sources are currently connected or verified.

The policy separates discovery from approval and ingestion:
- Newly discovered sources must be reviewed before Kur fetches them.
- Each source has a lifecycle status, canonical URL, category, and provenance metadata.
- Duplicate URLs are normalized and deduplicated; new content starts as `unverified`.
- HTTPS-only access, timeouts, response-size limits, per-host rate limits, and redirect/private-network protections are required for future connectors.
- API credentials must stay outside Git. Data-provider subscriptions and rate limits must be respected.

A registry of this size should eventually use paginated storage, a queue, and bounded worker pools rather than fetching every source at once. The policy is groundwork only: the current dashboard catalog and RSS collector have **not** yet become a 100,000-source ingestion system.

## Persistent source registry API

The first registry implementation is now available through the local server. It stores metadata in `data/kur-source-registry.json` by default; set `KUR_SOURCE_REGISTRY_PATH` to use another local path.

- `GET /api/sources/registry?limit=50&offset=0` — list entries with pagination and aggregate counts.
- Optional filters: `status` and `category`.
- `POST /api/sources/registry` — add a source with `name`, `canonical_url`, and `category`. New entries always start as `pending_review`.
- `PATCH /api/sources/registry/:id` with JSON `{"status":"approved"}` — apply an allowed status transition.

The registry normalizes URLs, rejects non-HTTPS URLs and obvious local/private IPv4 targets, and deduplicates canonical URLs. Status transitions prevent an unreviewed source from jumping directly to active. These endpoints manage metadata only: they do not fetch registered pages or enable live data feeds. The current server is intended for local use and must not be exposed publicly without authentication and access controls.

### Controlled source fetching

The registry fetch endpoint is manual and only accepts entries whose status is `active`:
`POST /api/sources/registry/:id/fetch`. New entries must first pass `pending_review -> approved -> active`.
Fetched content is stored as an `external_knowledge` record in the local JSONL database with its source URL, retrieval timestamp, byte count, SHA-256 digest, and `verification_status: unverified`. A successful fetch does not mean the content is fact-checked or trusted, and the fetcher does not execute retrieved content.

By default, fetches are restricted to `nodejs.org` and `github.blog`. Set `KUR_FETCH_ALLOWED_HOSTS` to a comma-separated list of additional hostnames only after reviewing them. Requests use HTTPS, reject redirects, cap responses at 1 MiB and time out after 8 seconds (maximum 15 seconds). Before requesting a source, the fetcher resolves its hostname and rejects DNS results containing non-public or invalid IP addresses. This is defense in depth, not a complete DNS-rebinding defense: the DNS preflight is not pinned to the connection used by the HTTP client. Only text/HTML/XML/RSS/Atom/JSON content types are accepted. Keep the server bound to localhost unless authentication and access controls are configured; the registry API is not an internet-facing service.


## Copilot Auto Cloud Agent roadmap

The planned three-device workflow, QR pairing security, five-profile receipt tracking, and quarterly reporting are documented in [docs/copilot-auto-cloud-agent.md](docs/copilot-auto-cloud-agent.md). These features are a roadmap, not a claim that QR pairing, camera scanning, or cross-device sync is already implemented.
