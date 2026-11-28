# Architecture and trust boundaries

## Runtime

- Next.js App Router 16.4.6 and React 19.3.1.
- TypeScript 7.0.2, Zod 4.6.7, and Lucide React 0.577.0.
- Supabase Auth and Postgres 17.12, accessed through the Supabase JavaScript client.
- Google Gemini through `@google/genai` 3.6.1, called only from server routes.
- Vitest 5.1.1 for deterministic analysis tests.

The application has no in-memory collaboration fallback. The configured Supabase project is the source of truth.

## Data flow

```text
Browser ── Supabase Auth + RLS ── sessions / members / intentions
   │                                   │
   ├── host request + bearer token ── Next.js server
   │                                   ├── verify user and host ownership
   │                                   ├── Gemini structured extraction/comparison
   │                                   ├── deterministic evidence/conflict checks
   │                                   └── server-only service role writes result
   │
   └── each participant writes their own approval ── RLS-protected approvals
```

### Branch Test pipeline

1. The host must be an authenticated session owner. `begin_branch_test` locks the session phase and checks there are 2–6 members and one saved intention per member.
2. The phase changes to `analyzing`; RLS allows team members to read intentions only after this transition.
3. The server loads the submitted text and asks Gemini for a normalized intention per participant plus candidate findings in a Zod-derived JSON Schema.
4. The server validates the response, participant IDs, and exact evidence excerpts. Findings with unsupported quotations are discarded. Model-proposed “confirmed” labels are downgraded unless the deterministic validator independently confirms the conflict.
5. Deterministic checks detect explicit competing platform and account requirements. Platform differences are only confirmed when the brief explicitly limits the project to one client; otherwise they remain potential. A brief that explicitly includes both clients suppresses that finding.
6. Findings are consolidated and ranked using a deterministic score: model severity (1–3), foundational scope (+3), dependency (+2), classification weight (+1 potential / +2 confirmed), and downstream count capped at 3. This ranking chooses which question to show first; it does not estimate time or harm.
7. The server-only service-role call saves the validated output and advances the session. If Gemini or validation fails, submitted plans remain and the host can retry.

### Agreement and approval

Gemini drafts the agreement from submitted plans and the latest human resolution for each finding. The server refuses to draft or publish a version while an actionable finding has no recorded resolution/dismissal. The host can edit the draft. Each edit creates a new immutable `agreement_versions` row. Approvals are append-only events attached to a specific version and user; the interface computes each person's current response from their latest event, and computes unanimity from those current responses. A new version starts with no approvals. A change request stays visible and the host can reopen clarification.

## Security controls

- Every route verifies a Supabase user with `auth.getUser(accessToken)`; client-supplied IDs are not treated as proof of membership.
- Public tables have RLS enabled. A participant can write only their own intention and approval.
- Before Branch Test, intention rows are visible only to their authors. A separate membership status RPC exposes only who has submitted, never the text.
- Invitation tokens are generated from random UUIDs, stored as SHA-256 digests, and replaceable by the host while collecting.
- The host cannot insert a teammate's approval. Approval state is derived from per-user rows.
- The service-role key is required only on the server for analysis and agreement writes. It is never sent to the browser.
- Database functions with `SECURITY DEFINER` have a fixed empty `search_path`, explicit grants, and ownership/membership checks. They exist for atomic transitions and privacy-preserving membership queries; Supabase's security advisor reports these as intentional signed-in callable functions.
- Responses include `Referrer-Policy: no-referrer` to reduce accidental disclosure of invitation tokens in referrer headers.

## AI context isolation

Tina and the analysis routes do not load a user's profile, private notes, or unrelated sessions. Project check-ins first load the requested project through the authenticated Supabase client, verify the current user against that project's source-session membership, and only then load child rows filtered by that project ID. RLS independently checks session membership for projects, tasks, updates, and project messages. The project prompt accepts a strict, bounded schema with one active project ID and source session ID; the current message and recent chat are labeled as session context, not approved project facts.

Kickoff calls and post-call drafts receive only dispatch metadata for the current call/session and a temporary in-memory transcript for that call. Branch Test and agreement prompts receive only rows selected by the authenticated request for the current session. Profile data is not an AI context source. Elevated writes occur only after the server verifies the user's identity, project/session membership, and role; the database write functions also validate the supplied membership.

Four scopes are kept distinct: static product guidance, no personal context, the active project or kickoff session, and the current operation/conversation. A new account has no preloaded projects or conversation history. User-created records remain unchanged by code updates.

## Persistence

The schema stores sessions, membership, private plans, versioned analysis runs, human clarifications, immutable agreement versions, and participant approvals. No plan or approval data is stored in browser local storage. The app refreshes the shared session state periodically; it does not depend on Realtime publication settings.

