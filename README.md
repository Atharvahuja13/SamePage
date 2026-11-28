# SamePage

**Everyone agreed. Nobody meant the same thing.**

SamePage helps a small team compare the work each person intends to do before implementation starts. Participants write privately, the host runs Branch Test, and the team reviews evidence-backed differences, records decisions, and approves one versioned agreement.

This repository is the product, not a seeded demo. The public page explains the workflow with a clearly labeled classroom presentation example; it is illustrative, not live project data or a live Tina response. Accounts begin without preloaded teammates, projects, or analysis results. SamePage adds a People network and turns a finished kickoff call into a persistent, shared project.

## Core flow

1. Create an account, then connect teammates through People by account email or a one-person friend link.
2. Start a kickoff, choose accepted friends, and invite Executive Assistant Tina. Invitees accept in their own accounts before they can join the private call.
3. Teammates consent and join a LiveKit call. Tina uses Gemini Live to listen when addressed and help clarify responsibilities. SamePage does not save raw call audio or the full transcript.
4. When the call ends, SamePage creates one persistent project for the kickoff. Tina’s task draft is attached to the project, with source evidence and uncertainty; teammates confirm or correct proposed responsibilities.
5. Project members track tasks and share daily check-ins. Tina answers in the project dock and publishes only progress updates grounded in a teammate’s message. Project pages refresh shared activity every few seconds while open.
6. The separate Branch Test flow remains available for private, independently written plans. After everyone submits, the host runs Gemini analysis with deterministic evidence validation, resolves contradictions, prepares a versioned Agreement Receipt, and asks each participant to approve the same version.

Each session also has a persistent member-only group chat, available from the Sessions list and session details. Use Ask Tina or `@Tina` for an explicit text reply. The workspace Help button opens a first-visit guide with pause, resume and restart.

The plan comparison is evidence-supported interpretation, not a prediction of what people will eventually build. Users remain responsible for reviewing the output.

## Run locally

Requirements: Node.js 20.9 or newer and npm.

```bash
npm ci
cp .env.example .env.local
```

Set the Supabase project URL and **publishable** key. The server also requires a Supabase service-role key for trusted writes and a Gemini API key for Branch Test and agreement drafting:

```dotenv
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
SUPABASE_SERVICE_ROLE_KEY=...
GEMINI_API_KEY=...
GEMINI_TEXT_MODEL=gemini-3.8-flash
GEMINI_LIVE_MODEL=gemini-3.8-live
GEMINI_LIVE_VOICE=Leda
LIVEKIT_URL=wss://...
LIVEKIT_API_KEY=...
LIVEKIT_API_SECRET=...
NEXT_PUBLIC_SITE_URL=http://localhost:3000
```

`SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, and all `LIVEKIT_*` credentials are server-only secrets. Never add `NEXT_PUBLIC_` to them or commit `.env.local`. `GEMINI_TEXT_MODEL` is for Branch Test and agreements; `GEMINI_LIVE_MODEL` is the realtime voice model for Tina.

Start the local app normally; it starts Tina first and keeps her worker running alongside the web app:

```bash
npm run dev
```

The local preview starts the web app only after Tina has registered with LiveKit, then restarts her automatically if the worker exits. `npm start` does the same for a persistent Node.js host. A serverless web host cannot keep a real-time call worker alive inside a request; public deployments must run the Tina worker as a hosted LiveKit agent or a separate always-on service. Customers never need to open a terminal. Each participant sees an audio disclosure before joining because their voice is streamed to Google Gemini Live while Tina is present. SamePage stores Tina’s review draft and confirmation status, not the call recording or full transcript.

`npm run build`, `npm run typecheck`, and `npm test` are also available. Automated tests cover deterministic Branch Test rules and inspect the exact prompt builders used for each Tina/AI operation. `supabase/tests/context_isolation.test.sql` exercises project, account, profile, clean-account, and deletion boundaries with synthetic users. It was also executed against the configured Supabase schema inside a rollback-only transaction. To rerun it locally with `supabase test db`, install the Supabase CLI, initialize a local Supabase configuration, and start its Docker-backed database; this checkout currently has no `supabase/config.toml` and the machine used for verification has no Docker. Hosted authentication, live Gemini calls, email delivery, and end-to-end approvals still require the configured services and must be verified in that environment.

## Supabase setup

The SamePage Supabase project was created in `ap-southeast-1`. These migrations have been applied:

- `supabase/migrations/20261123000100_initial_schema.sql`
- `supabase/migrations/20261124000100_server_write_boundary.sql`
- `supabase/migrations/20261124000200_immutable_resolution_history.sql`
- `supabase/migrations/20261124000300_session_invite_safety.sql`
- `supabase/migrations/20261124000400_agreement_transition_guard.sql`
- `supabase/migrations/20261124143801_samepage_video_calls.sql`
- `supabase/migrations/20261124150445_samepage_video_call_indexes.sql`
- `supabase/migrations/20261124153824_fix_session_creation_returning_rls.sql`
- `supabase/migrations/20261124161718_session_project_network.sql`
- `supabase/migrations/20261124163517_project_tina_turn_and_invite_lock.sql`
- `supabase/migrations/20261128054739_session_group_chat.sql`
- `supabase/migrations/20261128122500_session_group_chat_fk_indexes.sql`

For a new Supabase project, apply every file in `supabase/migrations` in filename order, including the session group-chat and foreign-key index migrations. Then:

1. Set **Site URL** to the hosted origin and add `/auth` callback URLs for local and hosted development.
2. Configure email confirmation and a production SMTP provider before opening public signups.
3. Copy the project URL and publishable key into the client environment.
4. Copy the service-role key into the hosting provider's server-only environment variables.
5. Add a Gemini API key as a server-only environment variable. `GEMINI_TEXT_MODEL` selects the model for Branch Test and agreement drafting; `GEMINI_LIVE_MODEL` selects Tina's realtime voice model.
6. Configure those same server and public environment variables in the hosting provider before deploying.

The service-role key is used only by server routes after they verify the user's bearer token and host membership. It is not included in browser bundles. Private plan access, ownership, joining, session transitions, and individual approvals are also constrained by database policies and functions.

## Current deployment state

A public preview is available at [samepage-ivory.vercel.app](https://samepage-ivory.vercel.app). Local source changes still need a deployment before they appear in that preview. Production email confirmation and Supabase redirect settings must be configured before relying on hosted sign-up links; public video calls also require the Tina worker to stay online. Daily prompts are shown in the project when a teammate opens it; scheduled push or email reminders are not implemented. See [known limitations](docs/known-limitations.md) before inviting real teams.

## Product research

See [product positioning and competitor research](docs/product-positioning.md), [architecture and trust boundaries](docs/architecture.md), and [AI and data handling](docs/privacy-and-ai.md).

