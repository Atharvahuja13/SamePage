import { NextResponse } from "next/server";
import { z } from "zod";
import { createGeminiClient, geminiFailureMessage, geminiTextModel, GEMINI_LOW_THINKING, logGeminiFailure } from "@/lib/ai/gemini";
import { agreementJsonSchema, agreementOutputSchema } from "@/lib/ai-schema";
import { buildAgreementPrompt } from "@/lib/ai-context";
import { getAdminSupabaseClient } from "@/lib/admin-supabase";
import { authenticateRequest, isAuthenticatedRequest } from "@/lib/server-auth";

export const runtime = "nodejs";
export const maxDuration = 45;

const requestSchema = z.object({ sessionId: z.string().uuid() }).strict();

export async function POST(request: Request) {
  if (!process.env.GEMINI_API_KEY) return NextResponse.json({ error: "Agreement drafting is not configured. Add GEMINI_API_KEY on the server." }, { status: 503 });
  const admin = getAdminSupabaseClient();
  if (!admin) return NextResponse.json({ error: "Trusted agreement writes are not configured. Set SUPABASE_SERVICE_ROLE_KEY on the server." }, { status: 503 });
  const auth = await authenticateRequest(request);
  if (!isAuthenticatedRequest(auth)) return auth;
  let sessionId: string;
  try { sessionId = requestSchema.parse(await request.json()).sessionId; }
  catch { return NextResponse.json({ error: "Choose a valid session." }, { status: 400 }); }

  const { data: session, error } = await auth.supabase.from("sessions")
    .select("id,title,project_brief,owner_id,phase")
    .eq("id", sessionId).maybeSingle();
  if (error || !session) return NextResponse.json({ error: "That session could not be found." }, { status: 404 });
  if (session.owner_id !== auth.user.id) return NextResponse.json({ error: "Only the session host can prepare the agreement." }, { status: 403 });
  if (session.phase !== "resolving" && session.phase !== "approving") return NextResponse.json({ error: "Run Branch Test before preparing an agreement." }, { status: 409 });

  const [analysisQuery, resolutionQuery, planQuery, memberQuery] = await Promise.all([
    auth.supabase.from("analysis_runs").select("id,model,result").eq("session_id", sessionId).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    auth.supabase.from("conflict_resolutions").select("finding_key,answer,state,event_order").eq("session_id", sessionId).order("event_order"),
    auth.supabase.from("intentions").select("user_id,deliverable,approach,dependencies,assumptions,exclusions,acceptance_criteria,deadline").eq("session_id", sessionId),
    auth.supabase.from("session_members").select("user_id,display_name").eq("session_id", sessionId),
  ]);
  if (analysisQuery.error || resolutionQuery.error || planQuery.error || memberQuery.error) return NextResponse.json({ error: "The analyzed plans and recorded decisions could not be loaded." }, { status: 500 });
  const analysis = analysisQuery.data;
  const resolutions = resolutionQuery.data;
  const plans = planQuery.data;
  const members = memberQuery.data;
  if (!analysis || !plans || !members || !Array.isArray((analysis.result as any)?.findings)) return NextResponse.json({ error: "The analyzed plans could not be loaded." }, { status: 500 });
  const currentResolutions = [...new Map((resolutions ?? []).map((resolution) => [resolution.finding_key, resolution])).values()];
  const closedFindings = new Set(currentResolutions.map((resolution) => resolution.finding_key));
  const unresolved = (analysis.result as any).findings.filter((finding: any) =>
    (finding.classification === "confirmed_contradiction" || finding.classification === "potential_conflict") && !closedFindings.has(finding.id),
  );
  if (unresolved.length) return NextResponse.json({ error: `Record a decision or dismissal for all ${unresolved.length} actionable finding${unresolved.length === 1 ? "" : "s"} before preparing the agreement.` }, { status: 409 });

  const model = geminiTextModel();
  const requestStartedAt = Date.now();
  let response;
  try {
    const ai = createGeminiClient(35_000);
    response = await ai.models.generateContent({
      model,
      contents: buildAgreementPrompt({
        sessionId: session.id,
        title: session.title,
        brief: session.project_brief,
        plans: plans.map((plan) => ({
          participant: members.find((member) => member.user_id === plan.user_id)?.display_name ?? "Participant",
          deliverable: plan.deliverable, approach: plan.approach, dependencies: plan.dependencies,
          assumptions: plan.assumptions, exclusions: plan.exclusions,
          acceptanceCriteria: plan.acceptance_criteria, deadline: plan.deadline,
        })),
        branchTest: analysis.result,
        resolutions: currentResolutions,
      }),
      config: { responseMimeType: "application/json", responseJsonSchema: agreementJsonSchema, temperature: 0.1, maxOutputTokens: 4000, ...GEMINI_LOW_THINKING, abortSignal: AbortSignal.timeout(35_000) },
    });
  } catch (error) {
    logGeminiFailure("Agreement draft", model, error, Date.now() - requestStartedAt);
    return NextResponse.json({ error: geminiFailureMessage("Agreement drafting", error) }, { status: 502 });
  }

  try {
    if (!response.text) throw new Error("The AI returned an empty agreement draft. No agreement was saved.");
    const draft = agreementOutputSchema.parse(JSON.parse(response.text));
    const { data: previous } = await auth.supabase.from("agreement_versions").select("version").eq("session_id", sessionId).order("version", { ascending: false }).limit(1).maybeSingle();
    const nextVersion = (previous?.version ?? 0) + 1;
    const { data: saved, error: saveError } = await admin.from("agreement_versions").insert({
      session_id: sessionId,
      version: nextVersion,
      body: draft,
      model,
      created_by: auth.user.id,
    }).select("id,version,body,model,created_at").single();
    if (saveError || !saved) throw new Error("The agreement could not be saved. No approval was recorded.");
    const { error: phaseError } = await auth.supabase.rpc("start_agreement_review", { p_session_id: sessionId });
    if (phaseError) throw new Error("The agreement was saved, but the review step could not be opened. Refresh and try again.");
    return NextResponse.json({ agreement: saved });
  } catch (caught) {
    const message = caught instanceof Error ? caught.message : "The agreement could not be prepared. Try again.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}

