import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateRequest, isAuthenticatedRequest } from "@/lib/server-auth";
import { getAdminSupabaseClient } from "@/lib/admin-supabase";

export const runtime = "nodejs";
const inputSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("confirm") }).strict(),
  z.object({ action: z.literal("claim") }).strict(),
  z.object({
    action: z.literal("correct"),
    task: z.string().trim().min(4).max(700),
    dueText: z.string().trim().max(200).nullable(),
    ownerUserId: z.string().uuid().nullable(),
  }).strict(),
]);

export async function PATCH(request: Request, context: { params: Promise<{ taskId: string }> }) {
  const auth = await authenticateRequest(request);
  if (!isAuthenticatedRequest(auth)) return auth;
  let input: z.infer<typeof inputSchema>;
  try { input = inputSchema.parse(await request.json()); }
  catch { return NextResponse.json({ error: "That task update is not valid." }, { status: 400 }); }
  const { taskId } = await context.params;
  const admin = getAdminSupabaseClient();
  if (!admin) return NextResponse.json({ error: "Task review is not configured on this server." }, { status: 503 });
  const { data: task, error } = await auth.supabase.from("call_tasks")
    .select("id,session_id,owner_user_id,owner_name,task,due_text,review_state").eq("id", taskId).maybeSingle();
  if (error || !task) return NextResponse.json({ error: "This task draft could not be found." }, { status: 404 });
  const [{ data: member }, { data: session }] = await Promise.all([
    auth.supabase.from("session_members").select("display_name,role").eq("session_id", task.session_id).eq("user_id", auth.user.id).maybeSingle(),
    auth.supabase.from("sessions").select("owner_id").eq("id", task.session_id).maybeSingle(),
  ]);
  if (!member || !session) return NextResponse.json({ error: "Only teammates in this session can review the task draft." }, { status: 403 });
  const isHost = session.owner_id === auth.user.id;
  const update: Record<string, unknown> = { reviewed_by: auth.user.id, reviewed_at: new Date().toISOString() };
  if (input.action === "confirm") {
    if (!isHost && task.owner_user_id !== auth.user.id) return NextResponse.json({ error: "Only the named owner or host can confirm this task." }, { status: 403 });
    update.review_state = "confirmed";
  } else if (input.action === "claim") {
    if (task.owner_user_id) return NextResponse.json({ error: "This task already has an owner. Ask the host to reassign it." }, { status: 409 });
    update.owner_user_id = auth.user.id;
    update.owner_name = member.display_name;
    update.review_state = "confirmed";
  } else {
    if (!isHost) return NextResponse.json({ error: "Only the session host can correct or reassign a task." }, { status: 403 });
    if (input.ownerUserId) {
      const { data: newOwner } = await auth.supabase.from("session_members").select("display_name")
        .eq("session_id", task.session_id).eq("user_id", input.ownerUserId).maybeSingle();
      if (!newOwner) return NextResponse.json({ error: "Choose someone who is in this session." }, { status: 400 });
      update.owner_name = newOwner.display_name;
    } else update.owner_name = "Unassigned";
    update.owner_user_id = input.ownerUserId;
    update.task = input.task;
    update.due_text = input.dueText;
    update.evidence = "";
    update.certainty = "unclear";
    update.review_state = "corrected";
  }
  const { data: saved, error: saveError } = await admin.from("call_tasks").update(update).eq("id", taskId)
    .select("id,owner_user_id,owner_name,task,due_text,evidence,certainty,review_state,reviewed_by,reviewed_at").maybeSingle();
  if (saveError || !saved) return NextResponse.json({ error: "SamePage could not save this review." }, { status: 503 });
  const { error: projectSyncError } = await admin.from("project_tasks").update({
    owner_user_id: saved.owner_user_id, owner_name: saved.owner_name, task: saved.task, due_text: saved.due_text,
    evidence: saved.evidence, certainty: saved.certainty, review_state: saved.review_state, reviewed_by: saved.reviewed_by,
    reviewed_at: saved.reviewed_at, updated_at: new Date().toISOString(),
  }).eq("source_call_task_id", taskId);
  if (projectSyncError) return NextResponse.json({ error: "The task review was saved, but SamePage could not update the project task yet. Retry the review to sync it." }, { status: 503 });
  return NextResponse.json({ task: saved });
}
