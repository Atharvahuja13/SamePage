import { NextResponse } from "next/server";
import { z } from "zod";
import { getAdminSupabaseClient } from "@/lib/admin-supabase";
import { authenticateRequest, isAuthenticatedRequest } from "@/lib/server-auth";

const bodySchema = z.object({
  sessionId: z.string().uuid(),
  body: z.object({
    objective: z.string().max(3000),
    primaryDeliverable: z.string().max(3000),
    requirements: z.array(z.string().max(1000)).max(30),
    exclusions: z.array(z.string().max(1000)).max(30),
    responsibilities: z.array(z.string().max(1000)).max(30),
    dependencies: z.array(z.string().max(1000)).max(30),
    deadlines: z.array(z.string().max(1000)).max(30),
    acceptanceCriteria: z.array(z.string().max(1000)).max(30),
    openQuestions: z.array(z.string().max(1000)).max(30),
  }).strict(),
}).strict();

export async function PATCH(request: Request) {
  const admin = getAdminSupabaseClient();
  if (!admin) return NextResponse.json({ error: "Trusted agreement writes are not configured. Set SUPABASE_SERVICE_ROLE_KEY on the server." }, { status: 503 });
  const auth = await authenticateRequest(request);
  if (!isAuthenticatedRequest(auth)) return auth;
  let parsed: z.infer<typeof bodySchema>;
  try { parsed = bodySchema.parse(await request.json()); }
  catch { return NextResponse.json({ error: "The agreement version contains invalid fields." }, { status: 400 }); }

  const { data: session } = await auth.supabase.from("sessions").select("id,owner_id,phase").eq("id", parsed.sessionId).maybeSingle();
  if (!session) return NextResponse.json({ error: "That session could not be found." }, { status: 404 });
  if (session.owner_id !== auth.user.id) return NextResponse.json({ error: "Only the session host can edit this agreement version." }, { status: 403 });
  if (session.phase !== "resolving" && session.phase !== "approving") return NextResponse.json({ error: "This session is not ready for agreement review." }, { status: 409 });

  const [analysisResult, resolutionResult] = await Promise.all([
    auth.supabase.from("analysis_runs").select("id,result").eq("session_id", parsed.sessionId).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    auth.supabase.from("conflict_resolutions").select("finding_key,event_order").eq("session_id", parsed.sessionId).order("event_order"),
  ]);
  if (analysisResult.error || resolutionResult.error || !analysisResult.data || !Array.isArray((analysisResult.data.result as any)?.findings)) {
    return NextResponse.json({ error: "Current findings and decisions could not be checked. No new version was saved." }, { status: 500 });
  }
  const latest = new Set((resolutionResult.data ?? []).map((item) => item.finding_key));
  const openFindings = (analysisResult.data.result as any).findings.filter((finding: any) =>
    (finding.classification === "confirmed_contradiction" || finding.classification === "potential_conflict") && !latest.has(finding.id),
  );
  if (openFindings.length) return NextResponse.json({ error: "Resolve or dismiss every actionable finding before creating a new agreement version." }, { status: 409 });

  const { data: previous } = await auth.supabase.from("agreement_versions").select("version").eq("session_id", parsed.sessionId).order("version", { ascending: false }).limit(1).maybeSingle();
  const { data: saved, error } = await admin.from("agreement_versions").insert({
    session_id: parsed.sessionId,
    version: (previous?.version ?? 0) + 1,
    body: parsed.body,
    model: "human-edited",
    created_by: auth.user.id,
  }).select("id,version,body,model,created_at").single();
  if (error || !saved) return NextResponse.json({ error: "The edited version was not saved. Existing versions and approvals remain intact." }, { status: 500 });
  const { error: phaseError } = await auth.supabase.rpc("start_agreement_review", { p_session_id: parsed.sessionId });
  if (phaseError) return NextResponse.json({ agreement: saved, warning: "The version was saved, but the review step could not be refreshed. Reload this session." }, { status: 200 });
  return NextResponse.json({ agreement: saved });
}

