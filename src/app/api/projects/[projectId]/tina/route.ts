import { NextResponse } from "next/server";
import { z } from "zod";
import { createGeminiClient, geminiFailureMessage, geminiTextModel, GEMINI_LOW_THINKING, logGeminiFailure } from "@/lib/ai/gemini";
import { getAdminSupabaseClient } from "@/lib/admin-supabase";
import { authenticateRequest, isAuthenticatedRequest } from "@/lib/server-auth";
import { buildTinaProgressPrompt, normalizeTinaProgress, tinaProgressJsonSchema, tinaProgressSchema } from "@/lib/projects/progress";

export const runtime = "nodejs";
export const maxDuration = 45;

const inputSchema = z.object({ message: z.string().trim().min(1).max(1600) }).strict();

export async function POST(request: Request, context: { params: Promise<{ projectId: string }> }) {
  const auth = await authenticateRequest(request);
  if (!isAuthenticatedRequest(auth)) return auth;
  const { projectId } = await context.params;
  if (!z.string().uuid().safeParse(projectId).success) return NextResponse.json({ error: "Choose a valid project." }, { status: 400 });
  let input: z.infer<typeof inputSchema>;
  try { input = inputSchema.parse(await request.json()); }
  catch { return NextResponse.json({ error: "Write a message of 1–1,600 characters." }, { status: 400 }); }
  if (!process.env.GEMINI_API_KEY) return NextResponse.json({ error: "Tina’s project assistant is not configured on this server." }, { status: 503 });
  const admin = getAdminSupabaseClient();
  if (!admin) return NextResponse.json({ error: "Secure project updates are not configured on this server." }, { status: 503 });

  const { data: project, error: projectError } = await auth.supabase.from("projects")
    .select("id,source_session_id,title,objective,call_summary,open_questions,status")
    .eq("id", projectId).maybeSingle();
  if (projectError || !project) return NextResponse.json({ error: "This project could not be found or is not shared with you." }, { status: 404 });
  const { data: scopedMember, error: scopedMemberError } = await auth.supabase.from("session_members").select("display_name")
    .eq("session_id", project.source_session_id).eq("user_id", auth.user.id).maybeSingle();
  if (scopedMemberError || !scopedMember) return NextResponse.json({ error: "Only project teammates can send Tina a message." }, { status: 403 });

  // Resolve project membership before loading any project child records. RLS
  // remains the data boundary; this explicit check keeps the request order clear.
  const [{ data: tasks, error: taskError }, { data: updates, error: updatesError }, { data: conversation, error: conversationError }] = await Promise.all([
    auth.supabase.from("project_tasks").select("owner_name,task,due_text,status,review_state").eq("project_id", project.id).order("created_at", { ascending: false }).limit(200),
    auth.supabase.from("project_updates").select("author_name,tina_rewrite,progress_state,created_at").eq("project_id", project.id).order("created_at", { ascending: false }).limit(12),
    auth.supabase.from("project_messages").select("author_name,role,content").eq("project_id", project.id).order("created_at", { ascending: false }).limit(12),
  ]);
  if (taskError || updatesError || conversationError || !tasks || !updates || !conversation) return NextResponse.json({ error: "Tina could not load this project’s current context." }, { status: 503 });

  let prompt: string;
  try {
    prompt = buildTinaProgressPrompt({
      projectId: project.id,
      context: {
        activeProject: {
          id: project.id, sourceSessionId: project.source_session_id, title: project.title,
          objective: project.objective, callSummary: project.call_summary,
          openQuestions: Array.isArray(project.open_questions) ? project.open_questions : [], status: project.status,
        },
        tasks: tasks.map((task) => ({ owner: task.owner_name, task: task.task, due: task.due_text, status: task.status, review: task.review_state })),
        updates: updates.map((update) => ({ author: update.author_name, rewrite: update.tina_rewrite, state: update.progress_state, createdAt: update.created_at })),
        recentConversation: conversation.reverse().map((item) => ({ author: item.author_name, role: item.role, text: item.content })),
        currentMessage: input.message,
      },
    });
  } catch {
    return NextResponse.json({ error: "Tina could not validate this project’s current context." }, { status: 503 });
  }

  let result: z.infer<typeof tinaProgressSchema>;
  const model = geminiTextModel();
  const startedAt = Date.now();
  try {
    const ai = createGeminiClient(35_000);
    const response = await ai.models.generateContent({
      model,
      contents: prompt,
      config: { responseMimeType: "application/json", responseJsonSchema: tinaProgressJsonSchema, temperature: 0.1, maxOutputTokens: 900, ...GEMINI_LOW_THINKING, abortSignal: AbortSignal.timeout(35_000) },
    });
    if (!response.text) throw new Error("Empty Tina response");
    result = normalizeTinaProgress(JSON.parse(response.text));
  } catch (error) {
    logGeminiFailure("Tina project assistant", model, error, Date.now() - startedAt);
    return NextResponse.json({ error: geminiFailureMessage("Tina’s project reply", error) }, { status: 502 });
  }

  const tinaReply = result.reply.trim();
  const publish = result.shouldPublishUpdate && result.rewrite.trim().length > 0;
  const { error: turnError } = await admin.rpc("save_project_tina_turn", {
    p_project_id: projectId, p_user_id: auth.user.id, p_user_message: input.message, p_tina_reply: tinaReply,
    p_publish_update: publish, p_rewrite: publish ? result.rewrite.trim() : "",
    p_progress_state: publish ? result.state : "unclear", p_risk_note: publish ? result.riskNote.trim() : "",
  });
  if (turnError) return NextResponse.json({ error: "Tina’s message and progress update could not be saved. Nothing was posted; try again." }, { status: 503 });
  return NextResponse.json({ reply: tinaReply, update: publish ? { author_name: scopedMember.display_name, tina_rewrite: result.rewrite.trim(), progress_state: result.state, risk_note: result.riskNote.trim(), created_at: new Date().toISOString() } : null });
}
