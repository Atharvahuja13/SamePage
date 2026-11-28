import env from "@next/env";
import { createClient } from "@supabase/supabase-js";
import { randomBytes } from "node:crypto";

env.loadEnvConfig(process.cwd());

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const publicKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const geminiKey = process.env.GEMINI_API_KEY;
const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";

if (!supabaseUrl || !publicKey || !serviceKey || !geminiKey) {
  throw new Error("Configure the Supabase URL, publishable key, server service key, and Gemini key before running this verification.");
}

const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const runId = `${Date.now()}-${randomBytes(4).toString("hex")}`;
const password = randomBytes(32).toString("base64url");
const identities = ["A", "B", "C"].map((letter) => ({
  letter,
  email: `samepage-e2e-${runId}-${letter.toLowerCase()}@example.invalid`,
  id: null,
  client: null,
  session: null,
}));
const checks = [];

function check(name, pass = true, detail = "") {
  checks.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!pass) throw new Error(`Verification failed: ${name}`);
}

function clientForUser() {
  return createClient(supabaseUrl, publicKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

async function createIdentity(identity) {
  const { data, error } = await admin.auth.admin.createUser({
    email: identity.email,
    password,
    email_confirm: true,
    user_metadata: { display_name: `Workflow Test ${identity.letter}` },
  });
  if (error || !data.user) throw new Error(`Could not create synthetic User ${identity.letter}.`);
  identity.id = data.user.id;
  identity.client = clientForUser();
  const signedIn = await identity.client.auth.signInWithPassword({ email: identity.email, password });
  if (signedIn.error || !signedIn.data.session) throw new Error(`Could not sign in synthetic User ${identity.letter}.`);
  identity.session = signedIn.data.session;
}

async function post(path, token, body) {
  const response = await fetch(new URL(path, baseUrl), {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  let json;
  try { json = await response.json(); } catch { json = {}; }
  return { status: response.status, json };
}

const pause = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

async function required(query, label) {
  const { data, error } = await query;
  if (error) throw new Error(`${label} query failed.`);
  return data;
}

let createdSessionId = null;
let createdSessionTitle = `Workflow verification ${runId}`;

try {
  for (const identity of identities) await createIdentity(identity);
  const [a, b, outsider] = identities;
  check("three isolated synthetic accounts can sign in", identities.every((identity) => Boolean(identity.session?.access_token)));

  const sent = await a.client.rpc("send_friend_request", { p_email: b.email });
  if (sent.error) throw new Error("User A could not send a friend request.");
  const request = await required(
    admin.from("friend_requests").select("id").eq("requester_id", a.id).eq("recipient_id", b.id).eq("status", "pending").single(),
    "Friend request",
  );
  const acceptedFriend = await b.client.rpc("respond_friend_request", { p_request_id: request.id, p_accept: true });
  if (acceptedFriend.error || acceptedFriend.data !== "accepted") throw new Error("User B could not accept the friend request.");
  check("friend request and acceptance work across accounts");

  const created = await a.client.rpc("create_session_with_invites", {
    p_title: "Classroom water-filter app",
    p_project_brief: "Create one browser application for students to record the classroom water-filter clarity test.",
    p_display_name: "Workflow Test A",
    p_invited_user_ids: [b.id],
  });
  if (created.error) throw new Error("User A could not create and invite a teammate to a session.");
  const createdRow = Array.isArray(created.data) ? created.data[0] : created.data;
  createdSessionId = createdRow?.session_id;
  if (!createdSessionId) throw new Error("Session creation returned no session id.");
  const invitation = await required(admin.from("session_invites").select("id").eq("session_id", createdSessionId).eq("invited_user_id", b.id).single(), "Session invite");
  const acceptedInvite = await b.client.rpc("accept_session_invite", { p_invite_id: invitation.id, p_display_name: "Workflow Test B" });
  if (acceptedInvite.error || acceptedInvite.data !== createdSessionId) throw new Error("User B could not join the invited session.");
  check("session creation, invite delivery, and teammate acceptance work");

  const aSession = await required(a.client.from("sessions").select("id,phase").eq("id", createdSessionId).single(), "User A session");
  const bSession = await required(b.client.from("sessions").select("id,phase").eq("id", createdSessionId).single(), "User B session");
  const outsiderSession = await required(outsider.client.from("sessions").select("id").eq("id", createdSessionId), "Outsider session");
  check("only the owner and accepted teammate can see the session", aSession.id === createdSessionId && bSession.id === createdSessionId && outsiderSession.length === 0);

  const planA = {
    session_id: createdSessionId, user_id: a.id,
    deliverable: "A browser application for students to log before-and-after water clarity.",
    approach: "Participants must log in before using the browser app.",
    dependencies: "A classroom laptop or tablet with a browser.",
    assumptions: "The teacher wants one web-based tracker.", exclusions: "No native mobile app.",
    acceptance_criteria: "Students can record a clarity comparison.", deadline: "For the classroom demonstration.",
  };
  const planB = {
    session_id: createdSessionId, user_id: b.id,
    deliverable: "A native iOS app for students to log before-and-after water clarity.",
    approach: "Build an iPhone app without accounts; students can use guest access.",
    dependencies: "An iPhone for each student.",
    assumptions: "The teacher wants an app installed on each phone.", exclusions: "No browser app.",
    acceptance_criteria: "Students can record a clarity comparison.", deadline: "For the classroom demonstration.",
  };
  const savedA = await a.client.from("intentions").upsert(planA, { onConflict: "session_id,user_id" });
  const savedB = await b.client.from("intentions").upsert(planB, { onConflict: "session_id,user_id" });
  if (savedA.error || savedB.error) throw new Error("A participant could not save their private plan.");
  const hiddenFromA = await required(a.client.from("intentions").select("user_id").eq("session_id", createdSessionId).neq("user_id", a.id), "User A private-plan visibility");
  const hiddenFromB = await required(b.client.from("intentions").select("user_id").eq("session_id", createdSessionId).neq("user_id", b.id), "User B private-plan visibility");
  const hiddenFromOutsider = await required(outsider.client.from("intentions").select("user_id").eq("session_id", createdSessionId), "Outsider private-plan visibility");
  check("plans stay private during collection, including from a third account", hiddenFromA.length === 0 && hiddenFromB.length === 0 && hiddenFromOutsider.length === 0);

  const outsiderBranch = await post("/api/branch-test", outsider.session.access_token, { sessionId: createdSessionId });
  check("an unrelated signed-in account cannot run Branch Test on the session", outsiderBranch.status === 404, `HTTP ${outsiderBranch.status}`);

  let branch;
  for (let attempt = 1; attempt <= 2; attempt++) {
    branch = await post("/api/branch-test", a.session.access_token, { sessionId: createdSessionId });
    if (branch.status === 200 || !JSON.stringify(branch.json).includes("UNAVAILABLE") || attempt === 2) break;
    console.log("Google reported temporary model demand; retrying Branch Test once after 12 seconds.");
    await pause(12_000);
  }
  if (branch.status !== 200 || !branch.json?.result) {
    const reason = typeof branch.json?.error === "string" ? `: ${branch.json.error.slice(0, 180)}` : "";
    throw new Error(`Live Branch Test did not complete (HTTP ${branch.status})${reason}`);
  }
  const analysis = branch.json.result;
  const actionable = (analysis.findings ?? []).filter((finding) => ["confirmed_contradiction", "potential_conflict"].includes(finding.classification));
  const deterministicPlatformFinding = (analysis.findings ?? []).find((finding) => finding.category === "primary_deliverable" && finding.classification === "confirmed_contradiction");
  check("live Branch Test returns a structured result with a supported browser-vs-iOS finding", Boolean(deterministicPlatformFinding));
  check("actionable Branch Test findings link back to exact plan excerpts", actionable.length > 0 && actionable.every((finding) => finding.evidence?.length && finding.evidence.every((item) => [planA, planB].some((plan) => plan.user_id === item.userId && Object.values(plan).some((value) => typeof value === "string" && value.toLowerCase().includes(item.excerpt.toLowerCase()))))));

  const plansVisibleToB = await required(b.client.from("intentions").select("user_id,deliverable").eq("session_id", createdSessionId), "Revealed plans");
  const analysisVisibleToB = await required(b.client.from("analysis_runs").select("id,result").eq("session_id", createdSessionId), "Shared Branch Test");
  const analysisHiddenFromOutsider = await required(outsider.client.from("analysis_runs").select("id").eq("session_id", createdSessionId), "Outsider analysis visibility");
  check("plans and analysis are revealed to session members only", plansVisibleToB.length === 2 && analysisVisibleToB.length === 1 && analysisHiddenFromOutsider.length === 0);

  const analysisRunId = analysisVisibleToB[0].id;
  for (const finding of actionable) {
    const answer = finding.category === "primary_deliverable"
      ? "The team chooses one browser application for the classroom demo. No separate iOS app is in scope."
      : finding.category === "requirement"
        ? "The team chooses guest access for this classroom demo and will not collect personal student data."
        : `The team reviewed the cited plans and agreed: ${finding.clarification}`;
    const resolution = await a.client.from("conflict_resolutions").insert({
      session_id: createdSessionId,
      analysis_run_id: analysisRunId,
      finding_key: finding.id,
      answer,
      state: "resolved",
      resolved_by: a.id,
    });
    if (resolution.error) throw new Error("The host could not save a team clarification.");
  }
  check("host can record a decision for every actionable finding", actionable.length > 0);

  const draft = await post("/api/agreement", a.session.access_token, { sessionId: createdSessionId });
  if (draft.status !== 200 || !draft.json?.agreement?.id) {
    const reason = typeof draft.json?.error === "string" ? `: ${draft.json.error.slice(0, 180)}` : "";
    throw new Error(`Live agreement drafting did not complete (HTTP ${draft.status})${reason}`);
  }
  const version = draft.json.agreement;
  check("AI agreement draft is saved as a numbered version", version.version === 1 && Boolean(version.body?.objective && version.body?.responsibilities));

  const visibleAgreementB = await required(b.client.from("agreement_versions").select("id,version,body").eq("session_id", createdSessionId).single(), "User B agreement");
  const hiddenAgreementC = await required(outsider.client.from("agreement_versions").select("id").eq("session_id", createdSessionId), "Outsider agreement visibility");
  check("the invited teammate can review the same agreement while the outsider cannot", visibleAgreementB.id === version.id && hiddenAgreementC.length === 0);

  for (const identity of [a, b]) {
    const approval = await identity.client.from("agreement_approvals").insert({
      agreement_version_id: version.id,
      user_id: identity.id,
      approved: true,
      note: "Synthetic workflow verification only.",
    });
    if (approval.error) throw new Error(`User ${identity.letter} could not approve the saved agreement version.`);
  }
  check("both participants can approve the exact saved version");

  for (const identity of [a, b]) {
    await identity.client.auth.signOut();
    const relogin = await identity.client.auth.signInWithPassword({ email: identity.email, password });
    if (relogin.error || !relogin.data.session) throw new Error(`User ${identity.letter} could not sign back in for the rejoin check.`);
    identity.session = relogin.data.session;
  }
  const refreshedA = await required(a.client.from("sessions").select("phase").eq("id", createdSessionId).single(), "Refreshed User A session");
  const refreshedB = await required(b.client.from("sessions").select("phase").eq("id", createdSessionId).single(), "Refreshed User B session");
  const approvals = await required(b.client.from("agreement_approvals").select("user_id,approved").eq("agreement_version_id", version.id), "Saved approvals after rejoin");
  check("both users can rejoin and see the same approved agreement state", refreshedA.phase === "approving" && refreshedB.phase === "approving" && approvals.length === 2 && approvals.every((item) => item.approved));

  console.log(`Verified ${checks.length} workflow checks using temporary synthetic accounts and a live Gemini call.`);
} finally {
  for (const identity of identities) {
    if (identity.client) await identity.client.auth.signOut().catch(() => {});
  }
  for (const identity of identities) {
    if (identity.id) await admin.auth.admin.deleteUser(identity.id).catch(() => {});
  }
  if (createdSessionId) {
    const leftovers = await admin.from("sessions").select("id").eq("id", createdSessionId);
    if (!leftovers.error && (leftovers.data ?? []).length === 0) console.log("CLEANUP session and related test rows removed.");
    else console.error("CLEANUP WARNING: verify the synthetic session was removed.");
  }
}
