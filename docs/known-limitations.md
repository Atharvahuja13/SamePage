# Known limitations and next work

## Before broader launch

- Run the full journey with at least two real accounts, including a real LiveKit room and Gemini Live voice session.
- Configure Supabase Auth site/redirect URLs, email confirmation, and production SMTP. The local project has not been configured for public email delivery.
- Verify production Supabase site and redirect URLs, confirmation emails, and SMTP using two separate accounts. A public preview exists, but a preview does not confirm the hosted sign-up flow is configured correctly.
- Add an in-app way to delete a session and delete an account, then verify the cascading deletion behavior.
- Publish reviewed Terms and a complete privacy policy, including the Google Gemini data transfer and vendor retention details.
- Add rate limits/quotas for account creation and model calls before accepting public traffic.
- The context-isolation pgTAP suite has been executed against the configured Supabase schema in a rollback-only transaction. To rerun it with `supabase test db`, this checkout first needs a local Supabase configuration and Docker-backed local database; neither `supabase/config.toml` nor Docker is present in the current workspace. The TypeScript prompt-boundary tests run with `npm test`; a live two-account call still needs configured services.
- Run the live AI path and evaluate false positives/false negatives on real, consented scenarios. Current automated tests validate task schema and owner matching; they do not make a live call.

## Product enhancements after the core journey

- Scheduled push/email reminders and in-product unread notifications. Invitees see pending kickoff cards on the dashboard; project activity refreshes while a project is open.
- Drift Check against the latest approved agreement.
- Persistent multi-session workspaces for a team.
- Session invitation expiry/cancellation controls (friend links expire after 14 days and can be used once).
- Agreement export and a full audit view.
- More robust conflict categories for deadlines, responsibility, dependencies, and acceptance criteria.
- A labeled evaluation suite with actual model and prompt versions, precision/recall, and uncertainty review.

## Current behavior

- If Gemini or the server-only service-role key is missing, analysis and agreement drafting return a visible configuration error. Submitted plans remain saved.
- Tina runs as a separate LiveKit agent process. For a production deployment, that worker must be hosted continuously and configured with the same server-only provider credentials as the web app.
- Project check-ins are user-triggered. Tina does not listen outside a call, send proactive messages, or wake up in the background; the project shows a daily check-in prompt when each member opens it.
- Teammates must accept their SamePage account invitation before joining a call. Email friend requests do not send email in this version; they are surfaced to the recipient after sign-in. Friend links can be shared outside SamePage.
- SamePage does not save raw call audio or the full transcript. Live audio and temporary conversation text are processed by Gemini; on the Free Tier, Google currently says submitted content may be used to improve its products. The product displays this before a teammate joins.
- There is no local in-memory mode, seeded team, or fake analysis path.
- Full LiveKit/Gemini calls and two-account privacy behavior require running the configured agent worker and signing in with two real accounts. They are not replaced with mock results.

