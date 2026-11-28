import env from "@next/env";
import { createClient } from "@supabase/supabase-js";
import { randomBytes } from "node:crypto";

env.loadEnvConfig(process.cwd());

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const publicKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !publicKey || !serviceKey) {
  throw new Error("Configure the Supabase URL, publishable key, and server service key before running this verification.");
}

const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const runId = `${Date.now()}-${randomBytes(4).toString("hex")}`;
const password = randomBytes(32).toString("base64url");
const users = ["A", "B", "C"].map((letter) => ({
  letter,
  email: `samepage-human-e2e-${runId}-${letter.toLowerCase()}@example.invalid`,
  id: null,
  client: null,
  token: null,
}));
let sessionId = null;
let versionId = null;
let checks = 0;

function expect(name, condition) {
  if (!condition) throw new Error(`Verification failed: ${name}`);
  checks += 1;
  console.log(`PASS ${name}`);
}

function userClient() {
  return createClient(url, publicKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

async function createUser(user) {
  const { data, error } = await admin.auth.admin.createUser({
    email: user.email,
    password,
    email_confirm: true,
    user_metadata: { display_name: `Approval Test ${user.letter}` },
  });
  if (error || !data.user) throw new Error(`Could not create synthetic User ${user.letter}.`);
  user.id = data.user.id;
  user.client = userClient();
  const result = await user.client.auth.signInWithPassword({ email: user.email, password });
  if (result.error || !result.data.session) throw new Error(`Could not sign in synthetic User ${user.letter}.`);
  user.token = result.data.session.access_token;
}

async function required(query, name) {
  const { data, error } = await query;
  if (error) throw new Error(`${name} query failed.`);
  return data;
}

try {
  for (const user of users) await createUser(user);
  const [host, teammate, outsider] = users;
  expect("three temporary accounts can authenticate", users.every((user) => Boolean(user.token)));

  const requestResult = await host.client.rpc("send_friend_request", { p_email: teammate.email });
  if (requestResult.error) throw new Error("Could not send the synthetic friend request.");
  const request = await required(
    admin.from("friend_requests").select("id").eq("requester_id", host.id).eq("recipient_id", teammate.id).eq("status", "pending").single(),
    "Friend request",
  );
  const acceptedFriend = await teammate.client.rpc("respond_friend_request", { p_request_id: request.id, p_accept: true });
  if (acceptedFriend.error || acceptedFriend.data !== "accepted") throw new Error("Could not accept the synthetic friend request.");

  const created = await host.client.rpc("create_session_with_invites", {
    p_title: "Synthetic classroom filter plan",
    p_project_brief: "Agree on one classroom water-filter demonstration.",
    p_display_name: "Approval Test A",
    p_invited_user_ids: [teammate.id],
  });
  if (created.error) throw new Error("Could not create the synthetic session.");
  const session = Array.isArray(created.data) ? created.data[0] : created.data;
  sessionId = session?.session_id;
  if (!sessionId) throw new Error("Synthetic session creation returned no id.");

  const invitation = await required(
    admin.from("session_invites").select("id").eq("session_id", sessionId).eq("invited_user_id", teammate.id).single(),
    "Session invitation",
  );
  const joined = await teammate.client.rpc("accept_session_invite", { p_invite_id: invitation.id, p_display_name: "Approval Test B" });
  if (joined.error || joined.data !== sessionId) throw new Error("The synthetic teammate could not accept the invitation.");
  expect("host invite and teammate acceptance work", true);

  const plans = [
    { session_id: sessionId, user_id: host.id, deliverable: "Build and test one browser-based water clarity tracker." },
    { session_id: sessionId, user_id: teammate.id, deliverable: "Build a native iOS water clarity tracker with no browser version." },
  ];
  for (const plan of plans) {
    const { error } = await (plan.user_id === host.id ? host.client : teammate.client)
      .from("intentions").upsert(plan, { onConflict: "session_id,user_id" });
    if (error) throw new Error("A synthetic participant could not submit a plan.");
  }
  const privateA = await required(host.client.from("intentions").select("user_id").eq("session_id", sessionId).neq("user_id", host.id), "Host private plans");
  const privateB = await required(teammate.client.from("intentions").select("user_id").eq("session_id", sessionId).neq("user_id", teammate.id), "Teammate private plans");
  expect("plans remain private to each author while collection is active", privateA.length === 0 && privateB.length === 0);

  const started = await host.client.rpc("begin_branch_test", { p_session_id: sessionId });
  if (started.error) throw new Error("Could not start the synthetic Branch Test state transition.");
  const result = {
    findings: [{
      id: "synthetic-primary-deliverable",
      category: "primary_deliverable",
      classification: "confirmed_contradiction",
      clarification: "Choose whether the class needs one shared browser tracker or a native iOS app.",
      evidence: [
        { userId: host.id, excerpt: plans[0].deliverable },
        { userId: teammate.id, excerpt: plans[1].deliverable },
      ],
    }],
  };
  const analysis = await admin.rpc("complete_branch_test", {
    p_session_id: sessionId,
    p_model: "synthetic-test-fixture-not-ai",
    p_prompt_version: "verification-only",
    p_result: result,
    p_actor_id: host.id,
  });
  if (analysis.error || !analysis.data) throw new Error("Could not move the synthetic session into clarification.");
  const revealed = await required(teammate.client.from("intentions").select("user_id").eq("session_id", sessionId), "Revealed plans");
  const outsiderAnalysis = await required(outsider.client.from("analysis_runs").select("id").eq("session_id", sessionId), "Outsider analysis");
  expect("fixture result reveals both plans to members and remains hidden from outsiders", revealed.length === 2 && outsiderAnalysis.length === 0);

  const resolution = await host.client.from("conflict_resolutions").insert({
    session_id: sessionId,
    analysis_run_id: analysis.data,
    finding_key: "synthetic-primary-deliverable",
    answer: "The class will use one shared browser tracker. A separate iOS app is outside this demonstration.",
    state: "resolved",
    resolved_by: host.id,
  }).select("id").single();
  if (resolution.error || !resolution.data) throw new Error("Could not record the synthetic human decision.");
  const visibleResolution = await required(teammate.client.from("conflict_resolutions").select("answer").eq("id", resolution.data.id).single(), "Member resolution");
  expect("a host's clarification becomes visible to the invited teammate", visibleResolution.answer.startsWith("The class will use one shared browser tracker"));

  const body = {
    objective: "Create one browser-based water clarity tracker for the class demonstration.",
    primaryDeliverable: "A shared browser app students can use to record before-and-after observations.",
    requirements: ["Use a browser", "Record visible clarity observations"],
    exclusions: ["No separate iOS app"],
    responsibilities: ["Student A builds the tracker", "Student B records the classroom observations"],
    dependencies: ["A classroom device with a browser"],
    deadlines: ["Before the class demonstration"],
    acceptanceCriteria: ["Both students can record the same demonstration"],
    openQuestions: [],
  };
  const saved = await admin.from("agreement_versions").insert({
    session_id: sessionId,
    version: 1,
    body,
    model: "synthetic-test-fixture-not-ai",
    created_by: host.id,
  }).select("id,version,body").single();
  if (saved.error || !saved.data) throw new Error("Could not save the synthetic agreement fixture.");
  versionId = saved.data.id;
  const opened = await host.client.rpc("start_agreement_review", { p_session_id: sessionId });
  if (opened.error) throw new Error("Could not open the synthetic agreement review.");
  expect("the host can open approval only after recording the decision and saving a version", true);

  const memberVersion = await required(teammate.client.from("agreement_versions").select("id,version,body").eq("id", versionId).single(), "Teammate agreement");
  const hiddenVersion = await required(outsider.client.from("agreement_versions").select("id").eq("id", versionId), "Outsider agreement");
  expect("the invited teammate sees the saved version while an outsider does not", memberVersion.version === 1 && hiddenVersion.length === 0);

  for (const user of [host, teammate]) {
    const approval = await user.client.from("agreement_approvals").insert({
      agreement_version_id: versionId,
      user_id: user.id,
      approved: true,
      note: "Synthetic verification only.",
    });
    if (approval.error) throw new Error(`Synthetic User ${user.letter} could not approve the saved version.`);
  }
  const forbiddenApproval = await outsider.client.from("agreement_approvals").insert({
    agreement_version_id: versionId,
    user_id: outsider.id,
    approved: true,
    note: "Must be rejected.",
  });
  expect("both members can approve this version and an outsider is blocked by RLS", forbiddenApproval.error?.code === "42501");

  for (const user of [host, teammate]) {
    await user.client.auth.signOut();
    const result = await user.client.auth.signInWithPassword({ email: user.email, password });
    if (result.error || !result.data.session) throw new Error(`Synthetic User ${user.letter} could not sign back in.`);
  }
  const refreshed = await required(teammate.client.from("agreement_versions").select("id,version,body").eq("session_id", sessionId).single(), "Persisted agreement");
  const approvals = await required(teammate.client.from("agreement_approvals").select("user_id,approved").eq("agreement_version_id", versionId), "Persisted approvals");
  const phase = await required(teammate.client.from("sessions").select("phase").eq("id", sessionId).single(), "Persisted session phase");
  expect("agreement version, both approvals, and approving phase persist after sign-out and rejoin", refreshed.id === versionId && approvals.length === 2 && approvals.every((item) => item.approved) && phase.phase === "approving");

  console.log(`Verified ${checks} deterministic database workflow checks. Branch Test and agreement content were labeled synthetic fixtures; this did not call Gemini.`);
} finally {
  for (const user of users) {
    if (user.client) await user.client.auth.signOut().catch(() => {});
  }
  if (sessionId) {
    const removed = await admin.from("sessions").delete().eq("id", sessionId);
    if (removed.error) console.error("CLEANUP WARNING: could not remove the synthetic session directly.");
  }
  for (const user of users) {
    if (user.id) {
      const removed = await admin.auth.admin.deleteUser(user.id);
      if (removed.error) console.error(`CLEANUP WARNING: could not remove synthetic User ${user.letter}.`);
    }
  }
  if (sessionId) {
    const { data, error } = await admin.from("sessions").select("id").eq("id", sessionId);
    const remainingUsers = (await admin.auth.admin.listUsers({ page: 1, perPage: 1000 })).data?.users
      .filter((user) => user.email?.includes(runId)) ?? [];
    if (!error && (data ?? []).length === 0 && remainingUsers.length === 0) {
      console.log("CLEANUP all synthetic accounts and related test rows removed.");
    } else {
      console.error("CLEANUP WARNING: synthetic test data remains; inspect only accounts created by this run.");
      process.exitCode = 1;
    }
  }
}
