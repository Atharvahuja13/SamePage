import { NextResponse } from "next/server";
import { z } from "zod";
import { createGeminiClient, geminiFailureMessage, geminiTextModel, GEMINI_LOW_THINKING, logGeminiFailure } from "@/lib/ai/gemini";
import { analysisJsonSchema, analysisOutputSchema } from "@/lib/ai-schema";
import { getAdminSupabaseClient } from "@/lib/admin-supabase";
import { buildBranchTestResult } from "@/lib/branch-test";
import { buildBranchTestPrompt } from "@/lib/ai-context";
import { authenticateRequest, isAuthenticatedRequest } from "@/lib/server-auth";
import type { ParticipantPlan } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 45;

const inputSchema = z.object({ sessionId: z.string().uuid() }).strict();
const modelName = geminiTextModel();
const promptVersion = "branch-test-mlp-2026-11-24.1";

export async function POST(request: Request) {
  if (!process.env.GEMINI_API_KEY) return NextResponse.json({ error: "Branch Test is not configured. Add GEMINI_API_KEY on the server, then try again." }, { status: 503 });
  const admin = getAdminSupabaseClient();
  if (!admin) return NextResponse.json({ error: "Trusted analysis writes are not configured. Set SUPABASE_SERVICE_ROLE_KEY on the server." }, { status: 503 });
  const auth = await authenticateRequest(request);
  if (!isAuthenticatedRequest(auth)) return auth;

  let body: z.infer<typeof inputSchema>;
  try {
    body = inputSchema.parse(await request.json());
  } catch {
    return NextResponse.json({ error: "Choose a valid session before running Branch Test." }, { status: 400 });
  }

  const { data: session, error: sessionError } = await auth.supabase
    .from("sessions")
    .select("id,title,project_brief,owner_id,phase")
    .eq("id", body.sessionId)
    .maybeSingle();
  if (sessionError || !session) return NextResponse.json({ error: "That session could not be found." }, { status: 404 });
  if (session.owner_id !== auth.user.id) return NextResponse.json({ error: "Only the session host can run Branch Test." }, { status: 403 });
  if (session.phase !== "collecting") return NextResponse.json({ error: "This session has already moved beyond plan collection." }, { status: 409 });

  const { error: beginError } = await auth.supabase.rpc("begin_branch_test", { p_session_id: body.sessionId });
  if (beginError) return NextResponse.json({ error: beginError.message || "Every participant must submit before Branch Test." }, { status: 409 });

  let completed = false;
  try {
    const [{ data: members, error: membersError }, { data: rows, error: plansError }] = await Promise.all([
      auth.supabase.from("session_members").select("user_id,display_name").eq("session_id", body.sessionId).order("joined_at"),
      auth.supabase.from("intentions").select("user_id,deliverable,approach,dependencies,assumptions,exclusions,acceptance_criteria,deadline").eq("session_id", body.sessionId),
    ]);
    if (membersError || plansError || !members || !rows || members.length < 2 || members.length > 6 || members.length !== rows.length) {
      throw new Error("The submitted plans could not be loaded. No analysis was saved.");
    }
    const plans: ParticipantPlan[] = rows.map((row) => {
      const member = members.find((item) => item.user_id === row.user_id);
      if (!member) throw new Error("A submitted plan is missing its participant record.");
      return {
        userId: row.user_id,
        displayName: member.display_name,
        deliverable: row.deliverable,
        approach: row.approach,
        dependencies: row.dependencies,
        assumptions: row.assumptions,
        exclusions: row.exclusions,
        acceptanceCriteria: row.acceptance_criteria,
        deadline: row.deadline,
      };
    });

    const ai = createGeminiClient(35_000);
    const requestStartedAt = Date.now();
    let response;
    try {
      response = await ai.models.generateContent({
        model: modelName,
        contents: buildBranchTestPrompt({ sessionId: session.id, title: session.title, brief: session.project_brief, plans }),
        config: {
          responseMimeType: "application/json",
          responseJsonSchema: analysisJsonSchema,
          temperature: 0.1,
          maxOutputTokens: 4096,
          ...GEMINI_LOW_THINKING,
          abortSignal: AbortSignal.timeout(35_000),
        },
      });
    } catch (error) {
      logGeminiFailure("Branch Test", modelName, error, Date.now() - requestStartedAt);
      throw new Error(geminiFailureMessage("Branch Test", error));
    }
    if (!response.text) throw new Error("Gemini returned an empty response. Submitted plans are preserved; please retry.");
    const parsed = analysisOutputSchema.parse(JSON.parse(response.text));
    const ids = new Set(plans.map((plan) => plan.userId));
    if (parsed.intents.length !== plans.length || plans.some((plan) => !parsed.intents.some((intent) => intent.userId === plan.userId)) || parsed.intents.some((intent) => !ids.has(intent.userId))) {
      throw new Error("The AI response could not be matched to every participant. Submitted plans are preserved; please retry.");
    }

    const result = buildBranchTestResult(parsed, plans, session.project_brief, modelName, promptVersion);
    const { error: saveError } = await admin.rpc("complete_branch_test", {
      p_session_id: body.sessionId,
      p_model: modelName,
      p_prompt_version: promptVersion,
      p_result: result,
      p_actor_id: auth.user.id,
    });
    if (saveError) throw new Error("The analysis was completed but could not be saved. Your plans are intact; please try again.");
    completed = true;
    return NextResponse.json({ result });
  } catch (error) {
    if (!completed) {
      const { error: resetError } = await auth.supabase.rpc("abort_branch_test", { p_session_id: body.sessionId });
      if (resetError) console.error("[Branch Test] Could not clear the analysis lock after failure:", resetError.message);
    }
    const message = error instanceof Error ? error.message : "Branch Test could not be completed. Your plans are preserved; please try again.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}

