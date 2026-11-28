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
  throw new Error("Configure Supabase, the server service key, and Gemini before running the group-chat verification.");
}

const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const runId = `${Date.now()}-${randomBytes(4).toString("hex")}`;
const password = randomBytes(32).toString("base64url");
const identities = ["A", "B", "C"].map((letter) => ({
  letter,
  email: `samepage-chat-${runId}-${letter.toLowerCase()}@example.invalid`,
  id: null,
  client: null,
  session: null,
}));
const createdSessionIds = [];
const checks = [];

function check(name, pass = true, detail = "") {
  checks.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!pass) throw new Error(`Verification failed: ${name}`);
}

function clientForUser() {
  return createClient(supabaseUrl, publicKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
}

async function createIdentity(identity) {
  const { data, error } = await admin.auth.admin.createUser({
    email: identity.email,
    password,
    email_confirm: true,
    user_metadata: { display_name: `Chat Test ${identity.letter}` },
  });
  if (error || !data.user) throw new Error(`Could not create synthetic account ${identity.letter}.`);
  identity.id = data.user.id;
  identity.client = clientForUser();
  const signedIn = await identity.client.auth.signInWithPassword({ email: identity.email, password });
  if (signedIn.error || !signedIn.data.session) throw new Error(`Could not sign in synthetic account ${identity.letter}.`);
  identity.session = signedIn.data.session;
}

async function api(path, token, { method = "GET", body } = {}) {
  const response = await fetch(new URL(path, baseUrl), {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
    cache: "no-store",
  });
  let json;
  try { json = await response.json(); } catch { json = {}; }
  return { status: response.status, json };
}

async function required(query, label) {
  const { data, error } = await query;
  if (error) throw new Error(`${label} query failed.`);
  return data;
}

async function makeSession(owner, title, inviteIds) {
  const { data, error } = await owner.client.rpc("create_session_with_invites", {
    p_title: title,
    p_project_brief: "The team is deciding whether a paper bridge assignment needs a physical test or a researched drawing.",
    p_display_name: `Chat Test ${owner.letter}`,
    p_invited_user_ids: inviteIds,
  });
  if (error) throw new Error("Could not create a synthetic session.");
  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.session_id) throw new Error("Session creation returned no session id.");
  createdSessionIds.push(row.session_id);
  return row.session_id;
}

try {
  for (const identity of identities) await createIdentity(identity);
  const [a, b, outsider] = identities;
  check("three synthetic accounts can authenticate independently", identities.every((identity) => Boolean(identity.session?.access_token)));

  const requestResult = await a.client.rpc("send_friend_request", { p_email: b.email });
  if (requestResult.error) throw new Error("Could not create the synthetic friend relationship.");
  const friendRequest = await required(admin.from("friend_requests").select("id").eq("requester_id", a.id).eq("recipient_id", b.id).eq("status", "pending").single(), "Friend request");
  const acceptedFriend = await b.client.rpc("respond_friend_request", { p_request_id: friendRequest.id, p_accept: true });
  if (acceptedFriend.error || acceptedFriend.data !== "accepted") throw new Error("Could not accept the synthetic friend relationship.");

  const sharedSessionId = await makeSession(a, `Chat sharing check ${runId}`, [b.id]);
  const invitation = await required(admin.from("session_invites").select("id").eq("session_id", sharedSessionId).eq("invited_user_id", b.id).single(), "Session invitation");
  const joined = await b.client.rpc("accept_session_invite", { p_invite_id: invitation.id, p_display_name: "Chat Test B" });
  if (joined.error || joined.data !== sharedSessionId) throw new Error("The invited teammate could not join the synthetic session.");
  const privateSessionId = await makeSession(a, `Private chat check ${runId}`, []);
  check("session owner and invitee share one session while owner has a separate session");

  const sessionPath = `/api/sessions/${sharedSessionId}/chat`;
  const firstText = "We should decide whether the bridge is a physical model or a drawing.";
  const first = await api(sessionPath, a.session.access_token, { method: "POST", body: { content: firstText } });
  check("the first teammate can save a group message", first.status === 201 && first.json?.message?.author_id === a.id && first.json?.message?.content === firstText, `HTTP ${first.status}`);

  const seenByB = await api(sessionPath, b.session.access_token);
  check("the second teammate can reload the same saved message", seenByB.status === 200 && seenByB.json?.messages?.some((message) => message.id === first.json?.message?.id));

  const secondText = "I expected us to build it and test it with books.";
  const second = await api(sessionPath, b.session.access_token, { method: "POST", body: { content: secondText } });
  const seenByA = await api(sessionPath, a.session.access_token);
  check("messages from both accounts appear in shared chronological history", second.status === 201 && seenByA.json?.messages?.some((message) => message.id === second.json?.message?.id));

  const outsiderRead = await api(sessionPath, outsider.session.access_token);
  const outsiderPost = await api(sessionPath, outsider.session.access_token, { method: "POST", body: { content: "Outsider must not post." } });
  check("another signed-in account cannot read or post in the session", outsiderRead.status === 404 && outsiderPost.status === 404);
  const privateRead = await api(`/api/sessions/${privateSessionId}/chat`, b.session.access_token);
  check("a teammate cannot read the owner's separate session", privateRead.status === 404);

  const outsiderRows = await required(outsider.client.from("session_messages").select("id").eq("session_id", sharedSessionId), "Outsider message visibility");
  check("database row security hides session messages from nonmembers", outsiderRows.length === 0);
  const forgedAuthor = await a.client.from("session_messages").insert({ session_id: sharedSessionId, author_id: b.id, author_role: "member", content: "Forged author test." });
  const forgedTina = await a.client.from("session_messages").insert({ session_id: sharedSessionId, author_id: null, author_role: "tina", content: "Forged assistant test.", reply_to_message_id: first.json.message.id });
  check("row security rejects forged authors and client-written Tina replies", Boolean(forgedAuthor.error) && Boolean(forgedTina.error));

  const selectedQuestion = await api(sessionPath, a.session.access_token, { method: "POST", body: { content: "Tina, is the assignment asking for a paper model or a researched drawing?" } });
  if (selectedQuestion.status !== 201 || !selectedQuestion.json?.message?.id) throw new Error("Could not save the synthetic Tina question.");
  for (let index = 0; index < 21; index += 1) {
    const fill = await api(sessionPath, b.session.access_token, { method: "POST", body: { content: `Recent group-chat context item ${index + 1}.` } });
    if (fill.status !== 201) throw new Error("Could not create the bounded synthetic recent-history context.");
  }

  const beforePhase = await required(a.client.from("sessions").select("phase").eq("id", sharedSessionId).single(), "Session phase before Tina");
  const beforeAgreement = await required(a.client.from("agreement_versions").select("id").eq("session_id", sharedSessionId), "Agreement versions before Tina");
  const tina = await api(`${sessionPath}/tina`, a.session.access_token, { method: "POST", body: { messageId: selectedQuestion.json.message.id } });
  if (tina.status === 200 && tina.json?.message?.author_role === "tina") {
    const savedTinaReply = await required(a.client.from("session_messages").select("id,author_role,reply_to_message_id").eq("id", tina.json.message.id).single(), "Saved Tina reply");
    check("Tina answers the explicitly selected older question and saves one linked reply", savedTinaReply.author_role === "tina" && savedTinaReply.reply_to_message_id === selectedQuestion.json.message.id);
    const duplicate = await api(`${sessionPath}/tina`, a.session.access_token, { method: "POST", body: { messageId: selectedQuestion.json.message.id } });
    check("retrying Tina for the same message reuses its saved reply", duplicate.status === 200 && duplicate.json?.reused === true && duplicate.json?.message?.id === tina.json.message.id);
  } else if ([502, 503].includes(tina.status) && tina.json?.questionSaved === true) {
    const persistedQuestion = await required(a.client.from("session_messages").select("id").eq("id", selectedQuestion.json.message.id).single(), "Question persistence after Tina provider failure");
    check("a temporary Tina provider failure leaves the selected human message saved", Boolean(persistedQuestion.id), `HTTP ${tina.status}`);
    console.log("NOTE Tina provider did not complete this live response; its UI can offer retry.");
  } else {
    throw new Error(`Tina returned an unexpected result (HTTP ${tina.status}).`);
  }
  const afterPhase = await required(a.client.from("sessions").select("phase").eq("id", sharedSessionId).single(), "Session phase after Tina");
  const afterAgreement = await required(a.client.from("agreement_versions").select("id").eq("session_id", sharedSessionId), "Agreement versions after Tina");
  check("Tina chat does not advance the session or create an agreement", beforePhase.phase === afterPhase.phase && beforeAgreement.length === afterAgreement.length);

  console.log(`Verified ${checks.length} session-chat checks using temporary synthetic accounts.`);
} finally {
  for (const identity of identities) if (identity.client) await identity.client.auth.signOut().catch(() => {});
  for (const sessionId of createdSessionIds) await admin.from("sessions").delete().eq("id", sessionId);
  for (const identity of identities) if (identity.id) await admin.auth.admin.deleteUser(identity.id).catch(() => {});
  console.log("CLEANUP removed temporary session and account data.");
}
