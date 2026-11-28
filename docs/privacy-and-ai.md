# AI and data handling

## What the application sends to Gemini

When a host runs Branch Test, the server sends the shared project title and brief plus every participant's submitted deliverable, approach, dependencies, assumptions, exclusions, acceptance criteria, deadline, and display name to the configured Gemini model. The model returns structured intentions and candidate findings. SamePage validates the schema and supporting quotations before saving results.

When the host prepares an Agreement Receipt, the server sends the project brief, submitted plans, latest Branch Test result, and recorded clarifications to Gemini to draft the receipt. The host can edit the text before review.

When a teammate joins a Tina call, their live audio is routed through LiveKit and streamed to Google Gemini Live while Tina is connected. Tina’s audio reply returns to the room. At call end, Gemini receives Tina’s temporary conversation text to prepare a summary, possible tasks, and open questions. SamePage keeps that task draft and review state, not call audio or the full conversation text. The browser shows an explicit provider disclosure before joining.

Project check-ins send Tina only the selected project snapshot: its title, objective, kickoff summary, open questions, tasks, recent project updates, a short recent project chat window, and the current message. The server authorizes membership before loading the related rows. The profile table is not queried for these requests, and personal notes are not currently a product data source. The current message and recent chat are identified to the model as operation context, not approved project facts; an update is published only when the current message clearly reports concrete progress, a blocker, or a risk.

Branch Test and agreement drafting use only the current session's shared brief, member plans, analysis result, and saved human clarifications. Tina's call prompts use only the active kickoff session and current call transcript. No AI route assembles context from another project or session, another account's profile, or unrelated development work. Supabase row-level security independently limits project and session reads to authorized members.

Gemini does not receive passwords, Supabase access tokens, invitation tokens, or approval records. Its answer cannot create an approval. Each participant's approval is recorded separately by their own authenticated account.

## Access before reveal

During collection, Supabase RLS limits each plan row to its author. Other participants can see names and whether a plan has been submitted, but not its contents. The host can begin analysis only after all participants in the 2–6 person session have submitted. The plans become readable to members when the session enters analysis.

## Storage and credentials

Session data is stored in the SamePage Supabase project. Gemini and service-role keys belong in server-only environment variables. The browser receives only the Supabase URL and publishable key, which are designed for public use and are constrained by RLS.

## Important limits

- This implementation does not publish legal terms or a complete privacy policy. The operator must review provider retention, privacy requirements, and disclosure language before opening signups broadly.
- In-app session deletion and account deletion are not implemented yet. Do not use this deployment for confidential or regulated information until deletion and retention controls are added.
- Gemini may misunderstand an excerpt, infer a missing assumption, or miss a conflict. SamePage preserves uncertainty and asks people to review the source words; it does not guarantee correctness.
- Data transfer to Google Gemini happens only when the host starts the corresponding AI action. Private during collection means hidden from teammates, not excluded from the selected AI provider after Branch Test starts.
- Google currently lists Gemini 3.8 Live Free Tier data as eligible to improve Google products. The operator must review Google’s current API data terms and use an appropriate plan before allowing sensitive team discussion. See [Google Gemini API pricing and data use](https://ai.google.dev/gemini-api/docs/pricing).

