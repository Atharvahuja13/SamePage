import { NextResponse } from "next/server";
import { z } from "zod";
import { getAdminSupabaseClient } from "@/lib/admin-supabase";
import { authenticateRequest, isAuthenticatedRequest } from "@/lib/server-auth";

export const runtime = "nodejs";
const inputSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("confirm") }).strict(),
  z.object({ action: z.literal("claim") }).strict(),
  z.object({ action: z.literal("correct"), task: z.string().trim().min(4).max(700), dueText: z.string().trim().max(200).nullable(), ownerUserId: z.string().uuid().nullable() }).strict(),
  z.object({ action: z.literal("status"), status: z.enum(["open", "in_progress", "blocked", "done"]) }).strict(),
]);

export async function PATCH(request: Request, context: { params: Promise<{ taskId: string }> }) {
  const auth = await authenticateRequest(request);
  if (!isAuthenticatedRequest(auth)) return auth;
  const { taskId } = await context.params;
  if (!z.string().uuid().safeParse(taskId).success) return NextResponse.json({ error: "Choose a valid task." }, { status: 400 });
  let input: z.infer<typeof inputSchema>;
  try { input = inputSchema.parse(await request.json()); }
  catch { return NextResponse.json({ error: "That task update is not valid." }, { status: 400 }); }
  const admin = getAdminSupabaseClient();
  if (!admin) return NextResponse.json({ error: "Project tasks are not configured on this server." }, { status: 503 });
  const { data: task, error: taskError } = await auth.supabase.from("project_tasks")
    .select("id,project_id,source_call_task_id,owner_user_id,owner_name,task,due_text,evidence,certainty,review_state,status,reviewed_by,reviewed_at")
    .eq("id", taskId).maybeSingle();
  if (taskError || !task) return NextResponse.json({ error: "This task could not be found in your project." }, { status: 404 });
  const { data: project, error: projectError } = await auth.supabase.from("projects")
    .select("id,source_session_id").eq("id", task.project_id).maybeSingle();
  if (projectError || !project) return NextResponse.json({ error: "This project could not be found." }, { status: 404 });
  const [{ data: member }, { data: session }] = await Promise.all([
    auth.supabase.from("session_members").select("display_name,role").eq("session_id", project.source_session_id).eq("user_id", auth.user.id).maybeSingle(),
    auth.supabase.from("sessions").select("owner_id").eq("id", project.source_session_id).maybeSingle(),
  ]);
  if (!member || !session) return NextResponse.json({ error: "Only project teammates can update this task." }, { status: 403 });
  const isHost = session.owner_id === auth.user.id;
  const now = new Date().toISOString();

  if (input.action === "confirm" && !isHost && task.owner_user_id !== auth.user.id) return NextResponse.json({ error: "Only the person named on this task or the host can confirm it." }, { status: 403 });
  if (input.action === "claim" && task.owner_user_id) return NextResponse.json({ error: "This task already has an owner. Ask the host to reassign it." }, { status: 409 });
  if (input.action === "correct" && !isHost) return NextResponse.json({ error: "Only the host can correct or reassign a task." }, { status: 403 });
  if (input.action === "status" && !isHost && task.owner_user_id !== auth.user.id) return NextResponse.json({ error: "Only the task owner or host can update progress." }, { status: 403 });
  if (input.action === "status" && task.review_state === "unconfirmed") return NextResponse.json({ error: "Confirm the task before tracking its progress." }, { status: 409 });

  const update: Record<string, unknown> = { updated_at: now };
  if (input.action === "confirm") Object.assign(update, { review_state: "confirmed", reviewed_by: auth.user.id, reviewed_at: now });
  if (input.action === "claim") Object.assign(update, { owner_user_id: auth.user.id, owner_name: member.display_name, review_state: "confirmed", reviewed_by: auth.user.id, reviewed_at: now });
  if (input.action === "correct") {
    let ownerName = "Unassigned";
    if (input.ownerUserId) {
      const { data: newOwner } = await auth.supabase.from("session_members").select("display_name").eq("session_id", project.source_session_id).eq("user_id", input.ownerUserId).maybeSingle();
      if (!newOwner) return NextResponse.json({ error: "Choose someone who is part of this project." }, { status: 400 });
      ownerName = newOwner.display_name;
    }
    Object.assign(update, { owner_user_id: input.ownerUserId, owner_name: ownerName, task: input.task, due_text: input.dueText, evidence: "", certainty: "unclear", review_state: "corrected", reviewed_by: auth.user.id, reviewed_at: now });
  }
  if (input.action === "status") update.status = input.status;

  const { data: saved, error: saveError } = await admin.from("project_tasks").update(update).eq("id", taskId)
    .select("id,project_id,source_call_task_id,owner_user_id,owner_name,task,due_text,evidence,certainty,review_state,status,reviewed_by,reviewed_at,updated_at").maybeSingle();
  if (saveError || !saved) return NextResponse.json({ error: "SamePage could not save this task change." }, { status: 503 });
  const callUpdate: Record<string, unknown> = {};
  if (input.action === "confirm" || input.action === "claim" || input.action === "correct") {
    Object.assign(callUpdate, { owner_user_id: saved.owner_user_id, owner_name: saved.owner_name, task: saved.task, due_text: saved.due_text, evidence: saved.evidence, certainty: saved.certainty, review_state: saved.review_state, reviewed_by: saved.reviewed_by, reviewed_at: saved.reviewed_at });
    const { error: syncError } = await admin.from("call_tasks").update(callUpdate).eq("id", task.source_call_task_id);
    if (syncError) return NextResponse.json({ error: "The project task was saved, but Tina’s review record could not sync. Try that action again." }, { status: 503 });
  }
  return NextResponse.json({ task: saved });
}
