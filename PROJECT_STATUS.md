# SamePage project status

Updated: 2026-11-28 (Asia/Singapore)

## Public website story

- Replaced the developer-specific example with an explicitly labeled class presentation: two students receive the same five-minute assignment about reducing plastic waste, while one expects research slides and the other a live demonstration.
- The example explains the assignment, the missing choice, why the mismatch matters, Tina's neutral question, and one possible team-chosen outcome. It is identified as an illustration, not live project data or a live Tina response.
- The product reveal shows example responsibilities for the agreed presentation. No sample project or result is added to a user account.
- Reduced-motion content presents the same complete story in order. Education is the primary use case; research and community projects remain secondary.
- The conflict explanation was moved into a labeled area above the 3D sculpture; desktop, narrow desktop, and phone captures show it no longer crosses the object.
- A source search across `src`, `README.md`, and `docs` found no references to FRIDAY, Switchback, Asterlane, FutureGift, Backseat, or HandiExit. This audit was limited to SamePage's product source and documentation; it did not alter personal user data or unrelated projects.
- Rendered WebGL review images are in `outputs/evidence/`: opening, conflict at desktop/narrow desktop/phone widths, Tina, resolution, and the completed product reveal.
- No user or project data was changed.

## Checks completed

- `npm run typecheck` — passed after the public-story copy and interaction changes.
- `npm test -- --reporter=dot` — 10 files and 85 tests passed.
- `npm run build` — passed after the final visual adjustment; Next.js generated all 16 static pages and route output.
- Rendered live-WebGL review confirmed the real canvas is active and the SVG fallback hidden at 1440×1000, 1024×768, and 390×844. No horizontal overflow was found at those widths.
- At 1440×1000, actual scroll positions showed the expected opening, conflict, Tina, resolution, and product copy states; scrolling back to the top restored the opening and hid the conflict/product captions. The same conflict scene was reviewed at 1024×768 and 390×844. Screenshots in `outputs/evidence/` distinguish this WebGL evidence from older fallback-only captures.
- The accessible phone version was checked with reduced motion enabled: the cinematic canvas hides, the full assignment/conflict/question/team-decision story remains visible, and the page has no horizontal overflow.
- Five in-browser interaction checks passed: classroom assignment and two plans are explained, Ask Tina reveals the neutral clarification and choices, and both sample choices produce their own labeled agreement, responsibilities, and safety caveat.
- The Supabase context-isolation pgTAP suite passed 21 assertions inside a rollback-only transaction. A follow-up read found zero fixture users, sessions, and projects. This was run through Supabase MCP; local `supabase test db` is unavailable because the checkout has no local Supabase config or Docker database.

## Core workflow status

- The temporary three-account workflow check passed sign-in, friend request/acceptance, session creation/invitation/acceptance, owner/member access, private-plan RLS, and rejection of an outsider's Branch Test request. The live journey stopped at Gemini Branch Test: Google returned HTTP 502 with `UNAVAILABLE` (temporary model demand), including the one bounded retry. Test accounts and the test session were removed in cleanup.
- Because Gemini did not return a result, that run did not verify source excerpts, clarification persistence, AI agreement generation, version-specific approvals, or refresh/rejoin. Do not report the entire two-account journey as passed.
- `npm run test:workflow:deterministic` passed 9 checks using explicitly labeled synthetic Branch Test/agreement fixtures (no Gemini request): invite/accept, private collection plans, member-only analysis and decisions, outsider RLS denial, version-specific approval by both members, and persistence after sign-out/rejoin. The first cleanup check caught one remaining temporary host/session; both were removed, cleanup was fixed to remove the session before its synthetic identities, and a clean rerun confirmed zero test rows/accounts left.
- A previous no-Authorization request to a protected Tina API returned 401. This only confirms rejection of an unauthenticated request; it does not prove cross-account isolation.
- Drift Check is not implemented.
- Do not represent live Gemini/LiveKit, account isolation, or the full project lifecycle as verified until the two-account checks are executed.

## Current local preview

- Web app: `http://localhost:3000`
- Tina LiveKit worker: port `8081`
- Both are managed by `npm start` / `scripts/run-with-tina.mjs`. Restart only after checking which processes currently own those ports.

## Remaining production-readiness gaps

- Rerun the authenticated workflow when Google Gemini is available; verify live Branch Test excerpts and AI agreement generation alongside the separately verified human-approval and persistence gates.
- Configure production Supabase redirect URLs and email delivery; deploy to a public host before testing cross-device invitations.
- Add in-product account/session deletion and verify cascades.
- Publish reviewed terms and privacy details for Gemini data transfer and vendor retention.
- Add model-call and account-creation quotas/rate limits and evaluate live analysis quality.
- Implement Drift Check and keep it clearly labeled as unimplemented until then.

A public preview is available at https://samepage-ivory.vercel.app. Local edits from this review still need to be deployed before appearing there. No hackathon submission has been made.
