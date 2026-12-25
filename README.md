# JARVIS 4.0 — Advanced Personal AI System

JARVIS 4.0 is a GitHub-ready personal AI command centre. It contains a static Progressive Web App (PWA), a separately hosted Node.js API, a PostgreSQL-backed personal workspace, Google integrations, an encrypted provider-key vault and an optional local browser-control companion.

> Important deployment fact: GitHub Pages hosts the frontend only. It cannot run Node.js, keep server secrets, run scheduled jobs or provide PostgreSQL. Deploy `server/` to a persistent Node.js host and connect it to PostgreSQL. The local browser companion runs only on the computer you want to control.

## 1. What is included

### Frontend pages

- Dashboard and AI chat.
- Task manager and notes.
- Live web research (Tavily search, with an OpenAI hosted-web-search fallback when supported by the chosen model).
- Specialist agents: orchestrator, research, productivity, email, calendar, writing, coding, business, finance, creative, document, security and automation.
- Gmail inbox reader, Gmail draft creation and a separate send action with a final confirmation.
- Google Calendar event list, creation, title editing and deletion with confirmation.
- User-controlled long-term memory.
- Document Studio for PDF, DOCX, TXT, Markdown, CSV, JSON, XLSX and image analysis (PNG/JPG/WEBP).
- Business and Creative Studio.
- Server-side recurring automations: daily briefing and research digest email workflows.
- Security Centre with backend configuration checks and audit history.
- Real-time speech-to-speech voice through OpenAI Realtime over WebRTC, plus browser speech fallback.
- Installable PWA for Android and desktop. The same cloud workspace can be used across signed-in devices.
- Computer Control screen for opening, inspecting and performing limited confirmed actions in a local dedicated browser.
- Evolution Engine: generate code-update proposals from your GitHub repository, review each file, create an isolated pull request, wait for GitHub checks and install only after your explicit approval.

### Backend integrations

- OpenAI Responses API for assistant chat and specialist agents.
- OpenAI Realtime client-secret endpoint; the main API key remains on the server.
- Tavily Search API for dedicated live internet research.
- Google OAuth 2.0, Gmail API and Google Calendar API.
- Supabase-hosted PostgreSQL for the workspace, long-term memory, documents, encrypted provider secrets, Google tokens, sessions, automations, audit events and Evolution proposals. The backend connects directly with `pg`; the browser never receives database credentials or a Supabase service-role key.
- GitHub REST API for branch/commit/pull-request creation, CI check inspection and explicit, user-approved PR merging. The GitHub token remains server-side.
- AES-256-GCM encryption for stored API keys and OAuth tokens.
- Recurring jobs using node-cron. Use a persistent, single-instance Node.js service; serverless/scale-to-zero deployments do not reliably run scheduled work.

### Specialist agents: important distinction

The agents have separate specialist roles and backend routes, with one orchestrator choosing a specialist. This is a coordinated single-model agent architecture, not thirteen independent AI models or fully autonomous workers. External side effects remain in separate permissioned APIs and require user confirmation where appropriate.

## 2. Project structure

```text
jarvis-github-ready/
├── index.html
├── assets/
│   ├── app.js
│   ├── advanced.js
│   ├── evolution.js
│   ├── styles.css
│   └── jarvis-icon.svg
├── manifest.webmanifest
├── service-worker.js
├── .github/workflows/deploy-pages.yml
├── .github/workflows/evolution-checks.yml
├── .env.example
├── server/
│   ├── index.js
│   ├── evolution.js
│   ├── package.json
│   └── .env.example
├── local-control/
│   ├── index.js
│   ├── package.json
│   └── .env.example
├── Dockerfile
├── docker-compose.yml
└── README.md
```

## 3. Deploy the frontend to GitHub Pages

1. Create a GitHub repository, for example `jarvis-ai`.
2. Upload the contents of this project to the repository root. Keep `index.html`, `assets/`, `manifest.webmanifest`, `service-worker.js` and `.github/` in the root.
3. Push to the `main` branch.
4. Open **Settings → Pages** and select **GitHub Actions** as the source.
5. The included GitHub Action stages and publishes only the frontend files. The backend source, local companion and environment examples are not included in the public Pages artifact.
6. Open the deployment URL shown in the Actions run.
7. In **Settings → AI Connection**, enter your backend chat URL, for example `https://api.example.com/api/chat`, and save it.
8. Visit **Connectors** and sign in using the `JARVIS_ACCESS_PASSWORD` configured on the backend.

For reliable authentication cookies, use a custom domain with the frontend and API on the same site, such as `app.example.com` and `api.example.com`. Cross-site cookies may be blocked by some browsers when a GitHub Pages domain and an unrelated backend domain are used.

## 4. Deploy the backend and Supabase database

Requirements: Node.js 20+, a persistent Node.js hosting service, and a Supabase project. GitHub Pages hosts only the static frontend; it cannot run this API or store backend secrets.

### Connect Supabase

1. Create or open your project in [Supabase](https://supabase.com/dashboard).
2. In the Supabase project dashboard, select **Connect** and copy the PostgreSQL connection string.
3. Because this JARVIS API is a persistent Node.js service and uses PostgreSQL-backed sessions, use:
   - **Direct connection** when your backend host supports IPv6 (or you have Supabase IPv4 add-on access).
   - **Shared Pooler → Session mode** (port `5432`) when your backend host is IPv4-only.
4. Do not use the shared **Transaction mode** pooler (port `6543`) for this always-on API/session-store configuration. Supabase positions that mode for short-lived/serverless connections.
5. Replace the password placeholder with your database password. URL-encode reserved characters in the password, such as `@`, `#`, `?`, `/`, `%` and spaces.
6. Set `DATABASE_URL` to the full URI and set `DATABASE_SSL=true`. The backend uses PostgreSQL's `pg` driver and automatically creates the JARVIS application tables at startup. You do not need to expose the Supabase Data API or put a Supabase key in the browser.

Example format only (copy the actual host and username shown in your Supabase Connect panel):

```text
postgresql://postgres.PROJECT_REF:URL_ENCODED_PASSWORD@YOUR_SESSION_POOLER_HOST:5432/postgres
```

### Deploy the Node.js API

1. Deploy the `server/` directory as a persistent Node.js service, or build the root `Dockerfile` on a host that supports it.
2. Copy `server/.env.example` to `server/.env` locally or add each value as an encrypted secret in your backend host.
3. Generate separate values for `SESSION_SECRET` and `TOKEN_ENCRYPTION_KEY`:

   ```bash
   openssl rand -hex 32
   ```

   Use one value for `SESSION_SECRET` (at least 32 characters) and a different value for `TOKEN_ENCRYPTION_KEY` (32 random bytes / 64 hex characters).
4. Set `JARVIS_ACCESS_PASSWORD` to a private password of at least 16 characters.
5. Set `WORKSPACE_ID=personal` (or another stable private identifier). This identifies the single-owner workspace shared across signed-in devices.
6. Set `PUBLIC_API_URL`, `GOOGLE_REDIRECT_URI`, `ALLOWED_ORIGINS` and `FRONTEND_URL` to your deployed URLs. The Google redirect must end with `/api/google/callback`.
7. Start the service with `npm install && npm start` from `server/`.
8. Verify `https://YOUR-BACKEND-HOST/api/health` returns a JSON status response. In JARVIS Settings, save `https://YOUR-BACKEND-HOST/api/chat` as the chat endpoint, then sign in through **Connectors**.

### Environment variables

| Variable | Purpose |
|---|---|
| `NODE_ENV` | Use `production` for a hosted backend. |
| `PORT` | Hosting provider's service port. |
| `WORKSPACE_ID` | Stable single-owner workspace key for cloud data and Google tokens. |
| `JARVIS_ACCESS_PASSWORD` | Private workspace password. |
| `SESSION_SECRET` | Session-cookie signing secret. |
| `TOKEN_ENCRYPTION_KEY` | AES-256-GCM encryption key for provider keys and Google OAuth tokens. |
| `DATABASE_URL` | Supabase PostgreSQL URI copied from the Connect panel. |
| `DATABASE_SSL` | Set `true` for Supabase; set `false` only for local Docker PostgreSQL. |
| `DATABASE_SSL_REJECT_UNAUTHORIZED` | Defaults to `true` so the Node driver verifies the Supabase TLS certificate. Set `false` only for a controlled diagnostic when you understand the security trade-off. |
| `DATABASE_POOL_MAX` | Maximum application-side PostgreSQL connections; default is 5. |
| `OPENAI_API_KEY` | Optional server-side OpenAI key; can instead be entered in JARVIS Settings. |
| `OPENAI_MODEL` | Chat/Responses model available to your API account. |
| `OPENAI_REALTIME_MODEL` | Realtime voice model available to your API account. |
| `OPENAI_REALTIME_VOICE` | Realtime output voice. |
| `TAVILY_API_KEY` | Optional dedicated web search key; can instead be entered in Settings. |
| `JARVIS_GITHUB_TOKEN` | Fine-grained GitHub token used only by the Evolution Engine. Keep it server-side. |
| `JARVIS_GITHUB_REPOSITORY` | GitHub repository in `owner/repository` format. |
| `JARVIS_GITHUB_BASE_BRANCH` | Branch to propose updates against; normally `main`. |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google OAuth client credentials. |
| `PUBLIC_API_URL` | Public backend base URL. |
| `GOOGLE_REDIRECT_URI` | Exact Google OAuth callback URL. |
| `ALLOWED_ORIGINS` | Exact frontend origins allowed by CORS. |
| `FRONTEND_URL` | Frontend redirect URL after Google OAuth. |

Do not put provider keys, the GitHub token, Supabase database credentials or Google secrets in `index.html`, browser JavaScript, GitHub Pages artifacts or committed files. Provider keys entered in JARVIS Settings are encrypted by the backend with `TOKEN_ENCRYPTION_KEY`. The database connection string and GitHub token are configured only as private backend environment secrets.

## 5. Add your API keys in JARVIS

After the frontend and backend are deployed:

1. Open JARVIS and save your backend URL in Settings.
2. Open **Connectors** and sign in using `JARVIS_ACCESS_PASSWORD`.
3. Open **Settings → API & AI Providers**.
4. Select OpenAI and paste your API key. Press **Save encrypted API key**.
5. Select Tavily and paste its key to enable dedicated research. OpenAI-hosted web search may be used as a fallback if the configured OpenAI model supports it.
6. The key status panel confirms whether a provider is configured; the key itself is never displayed again.

You can also set keys directly as server environment variables. You must configure `TOKEN_ENCRYPTION_KEY` even when entering keys through the JARVIS UI, because it encrypts both the provider vault and Google OAuth tokens.

## 6. Connect Gmail and Google Calendar

1. Create a project in [Google Cloud Console](https://console.cloud.google.com/).
2. Enable [Gmail API](https://console.cloud.google.com/apis/library/gmail.googleapis.com) and [Google Calendar API](https://console.cloud.google.com/apis/library/calendar-json.googleapis.com).
3. Configure Google's OAuth consent screen and add your Google account as a test user while the app is in testing mode.
4. Create an OAuth client of type **Web application**.
5. Add this exact authorised redirect URI: `https://YOUR-BACKEND-HOST/api/google/callback`.
6. Add `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` to the backend environment, then redeploy.
7. Sign into JARVIS and choose **Connect Google**.

Scopes requested:

- `openid`, `email`, `profile` for account identity.
- `gmail.readonly` for inbox reading.
- `gmail.compose` for draft management and sending. Google defines this as a broad scope that includes send capability. JARVIS separates draft creation from the send endpoint, and requires a final confirmation before sending.
- `calendar.events.owned` for events on calendars you own.

Google may require verification before general public users can grant sensitive/restricted scopes. Start with your own Google account as an OAuth test user. After OAuth/token-storage changes in this release, reconnect Google once so the token is stored against the shared workspace instead of the older browser session identifier.

## 7. Use the integrations

### Internet research

Open **Web Research** and enter a question. With Tavily configured, JARVIS retrieves multiple sources and asks the model to build a source-grounded brief. If Tavily is missing, it attempts OpenAI's hosted `web_search` tool (model support and account availability apply). Check the source links for important claims.

### Gmail

Open **Connectors** to load inbox metadata and snippets. Select a message to inspect its content. JARVIS can create a draft. Sending is a separate action with a visible final confirmation. Google scope requirements still apply.

### Calendar

Open upcoming events, create an event after confirmation, edit an event title, or delete an event after confirmation.

### Real-time voice

Open **AI Assistant → Start real-time voice conversation**. The browser requests microphone access and the backend mints a short-lived Realtime client secret; the main OpenAI key never reaches the browser. Requires HTTPS, a supported browser and an available Realtime model in your OpenAI account. Use Stop to end the session and release the microphone.

### Documents and knowledge

Upload one file at a time (12 MB maximum). Text can be extracted from PDF, DOCX, TXT, Markdown, CSV, JSON and XLSX spreadsheets. PNG/JPG/WEBP are sent to a vision-capable model for analysis. Extracted text is retained in PostgreSQL and can be searched with the **Ask across your uploaded documents** feature. Do not upload confidential or regulated data unless you have reviewed your hosting and provider data-handling arrangements.

### Memory and cloud sync

Save memories intentionally in **Long-term Memory**. Tasks and notes sync from local browser storage to the PostgreSQL-backed workspace when signed in. The workspace uses one `WORKSPACE_ID`; this release is a single-owner app, not multi-tenant SaaS.

### Scheduled automations

Create a daily briefing or research digest from **Smart Automations**. Choose the cron expression, timezone and recipient. Creating the automation enables it, and the confirmation warns that future scheduled runs may send emails. Pause or delete jobs in the same screen. Requires PostgreSQL, connected Google credentials and a continuously running single backend instance. Scheduled email delivery is a real external action; verify recipient and schedule.

### Computer control

The `local-control/` companion must run on the desktop computer you want JARVIS to use. It listens only on `127.0.0.1`, requires a private `CONTROL_TOKEN`, exact hostname allowlisting and a frontend-origin allowlist. It can open and inspect the approved browser page, click a visible named link/button outside forms, and fill non-sensitive labelled text fields after confirmation. It blocks form submission, password/payment fields and destructive/send/purchase/transfer actions. It is not unrestricted desktop control and cannot execute shell commands or read local files.

## 8. Local browser-control companion setup

On the target desktop computer:

```bash
cd local-control
npm install
npx playwright install chromium
cp .env.example .env
```

Set:

- `CONTROL_TOKEN` to a private random string of at least 24 characters.
- `CONTROL_ALLOWED_HOSTS` to exact trusted hostnames separated by commas, such as `github.com,docs.google.com,google.com`.
- `CONTROL_ALLOWED_ORIGINS` to the exact JARVIS frontend origin.

Then run `npm start`. Keep it on the local computer; never expose port 3210 to the public internet. Enter the local bridge URL and token in JARVIS **Computer Control**. Approve each open, inspect or limited page action.

## 9. Install on Android

JARVIS is an installable PWA. Open the GitHub Pages URL in Chrome on Android and choose **Install app** or **Add to Home screen**. Use the same backend and workspace to synchronise data across devices. This package does not include a native Android APK or native iOS app. Web notifications in this release are permission/demo notifications; reliable background push notifications require an additional push subscription service and VAPID configuration.

## 10. Evolution Engine — controlled self-updates

The Evolution Engine is available from the left navigation after the frontend and backend are deployed and you have signed into the workspace. It uses the repository configured by the server; it does not scan or modify arbitrary repositories.

### Configure GitHub access

1. Create a **fine-grained personal access token** in GitHub and limit it to the single JARVIS repository.
2. Grant only these repository permissions:
   - **Contents: Read and write** (create the proposal branch and commit files).
   - **Pull requests: Read and write** (open, close and merge the reviewed PR).
   - **Checks: Read-only** (inspect CI results).
   - **Metadata: Read-only** (required repository metadata permission).
3. Add the token as `JARVIS_GITHUB_TOKEN` in your backend host's private environment settings.
4. Set `JARVIS_GITHUB_REPOSITORY=OWNER/REPOSITORY` and `JARVIS_GITHUB_BASE_BRANCH=main` (or your default branch), then restart/redeploy the backend.
5. Ensure `OPENAI_API_KEY` is configured and Supabase is connected. Evolution proposals are stored in `jarvis_evolution_proposals` in Supabase.

Never enter the GitHub token in the browser UI or commit it to this repository. Rotate it immediately if it is exposed.

### How an update is approved

1. Describe the feature or correction in **Evolution Engine**.
2. JARVIS reads a limited set of source files from the configured base branch and generates a structured proposal. It validates proposed file paths and rejects unsafe or unsupported operations.
3. Review the summary, risk notes, test plan and full generated contents for every changed file.
4. Choose **Approve proposal & create GitHub PR**. JARVIS creates a separate branch and pull request; it does not merge at this stage.
5. GitHub runs `.github/workflows/evolution-checks.yml`. Refresh checks in JARVIS. The install action remains blocked until all reported check runs complete successfully.
6. Inspect the pull request on GitHub, then choose **Install update** in JARVIS. This calls GitHub's PR merge API. The merge triggers whichever deployment workflows are configured for the repository.
7. Choose **Reject** at any review stage to discard the proposal, close an open PR and delete its temporary branch. Rejected changes are not installed.

Enable branch protection on your base branch and require the `validate` status check before merging. The in-app gate checks the reported GitHub check-run results, but repository branch protection is the additional server-enforced safeguard. For backend source changes, configure a deployment workflow for your chosen Node.js host; the included Pages workflow only deploys the static frontend.

The generator currently proposes additions or replacements to an allowlisted set of HTML, CSS, JavaScript, SVG and README files. It cannot delete files, add dependencies, change package manifests, edit secrets, alter GitHub workflow files, run shell commands or bypass repository protections. Review generated source as untrusted code before installing it. This is a controlled PR workflow, not unattended self-modification.

## 11. Local development

Backend:

```bash
cd server
npm install
cp .env.example .env
# Fill the required environment values, including your Supabase `DATABASE_URL` and security secrets.
npm start
```

Frontend: serve the repository root using any static web server, for example:

```bash
python -m http.server 8080
```

Then configure `http://localhost:3000/api/chat` in JARVIS Settings and set `ALLOWED_ORIGINS=http://localhost:8080` for local testing.

Docker Compose (from the repository root):

```bash
cp .env.example .env
cp server/.env.example server/.env
# Edit .env and set POSTGRES_PASSWORD.
# Edit server/.env: set JARVIS_ACCESS_PASSWORD, SESSION_SECRET, TOKEN_ENCRYPTION_KEY,
# OPENAI_API_KEY (or add it later in Settings), ALLOWED_ORIGINS, FRONTEND_URL and
# GOOGLE OAuth values. Set DATABASE_URL=postgresql://jarvis:<POSTGRES_PASSWORD>@db:5432/jarvis
# and DATABASE_SSL=false for this Compose setup.
docker compose up --build
```

The included Compose file supplies PostgreSQL and the API service. It does not publish the static frontend; use GitHub Pages or another static host for that. Do not commit either `.env` file.

## 12. Security and limitations

- Evolution code proposals are untrusted output. They are constrained by an allowlist, stored in Supabase, reviewed in a pull request, and gated on CI status plus an explicit install action. GitHub branch protection should be enabled for the base branch.
- Provider keys and Google OAuth tokens are encrypted with AES-256-GCM at rest. Workspace tasks, notes, memories and extracted document text are stored in PostgreSQL; enable your database host’s encryption-at-rest and backups, restrict database access, and do not upload confidential or regulated material without reviewing the provider terms. Keep `TOKEN_ENCRYPTION_KEY` private and back it up securely; losing it makes stored secrets unreadable.
- Use HTTPS for all hosted services. Do not publicly expose the local-control bridge.
- The workspace password is a shared single-owner login with rate-limited sign-in, not a full identity/role system. Do not share it. Use a dedicated authentication provider before turning this into a public multi-user service.
- The API uses rate limits, CORS allowlists, HTTP-only sessions and security headers. A configuration status page is not a penetration test.
- The agent workforce uses specialist prompts and a central model, not independent autonomous processes. Add queues, tracing and separate models if you need distributed long-running agents.
- Recurring jobs run in the Node process. Run one persistent API instance to avoid duplicate schedules; for higher scale, move jobs to a durable queue such as a managed worker.
- Local browser actions are intentionally constrained. Unrestricted operating-system control, arbitrary shell access, unattended transactions and arbitrary form submission are not included.
- This is an advanced personal project foundation, not a fully audited enterprise product. Run a security review and integration tests against your own deployed providers before relying on it for important workflows.

## 13. Technical references

- [OpenAI Responses API](https://developers.openai.com/api/docs/guides/migrate-to-responses)
- [OpenAI web search tool](https://developers.openai.com/api/docs/guides/tools-web-search)
- [OpenAI Realtime WebRTC](https://developers.openai.com/api/docs/guides/voice-webrtc)
- [Google OAuth web-server flow](https://developers.google.com/identity/protocols/oauth2/web-server)
- [Gmail API scopes](https://developers.google.com/workspace/gmail/api/auth/scopes)
- [Google Calendar API](https://developers.google.com/workspace/calendar/api/guides/overview)
- [Tavily Search API](https://docs.tavily.com/documentation/api-reference/endpoint/search)
- [Playwright for Node.js](https://playwright.dev/docs/intro)
- [Supabase PostgreSQL connection options](https://supabase.com/docs/guides/database/connecting-to-postgres)
- [GitHub REST API — Git database](https://docs.github.com/en/rest/git)
- [GitHub REST API — Pull requests](https://docs.github.com/en/rest/pulls/pulls)

## License

Add a license file before making your repository public if you want to define reuse permissions.
