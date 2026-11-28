import { describe, expect, it } from "vitest";
import { buildTinaProgressPrompt, normalizeTinaProgress, tinaProgressSchema, type ProjectTinaContext } from "./progress";

const projectId = "11111111-1111-4111-8111-111111111111";
const sessionId = "22222222-2222-4222-8222-222222222222";
function context(title = "Plant growth study", objective = "Compare plant growth under different light levels."): ProjectTinaContext {
  return {
    activeProject: { id: projectId, sourceSessionId: sessionId, title, objective, callSummary: "", openQuestions: [], status: "active" as const },
    tasks: [{ owner: "Student 1", task: "Measure plant growth", due: null, status: "open", review: "confirmed" }],
    updates: [], recentConversation: [], currentMessage: "I measured the seedlings today.",
  };
}

describe("Tina project progress decisions", () => {
  it("keeps conversational responses out of the shared progress feed", () => {
    expect(normalizeTinaProgress({
      reply: "What would you like to know?",
      shouldPublishUpdate: false,
      rewrite: "I finished the feature.",
      state: "complete",
      riskNote: "No blocker.",
    })).toEqual({
      reply: "What would you like to know?",
      shouldPublishUpdate: false,
      rewrite: "",
      state: "unclear",
      riskNote: "",
    });
  });

  it("retains a grounded progress summary and state", () => {
    const parsed = normalizeTinaProgress({
      reply: "I’ve shared that with the team.",
      shouldPublishUpdate: true,
      rewrite: "Completed the first draft and sent it for review.",
      state: "on_track",
      riskNote: "",
    });
    expect(parsed.shouldPublishUpdate).toBe(true);
    expect(parsed.rewrite).toContain("first draft");
    expect(parsed.state).toBe("on_track");
  });

  it("fails closed when the model claims an update but supplies no rewrite", () => {
    expect(normalizeTinaProgress({
      reply: "Thanks for checking in.", shouldPublishUpdate: true, rewrite: "   ", state: "blocked", riskNote: "",
    }).shouldPublishUpdate).toBe(false);
  });

  it("asks the model not to invent schedules or responsibilities", () => {
    const prompt = buildTinaProgressPrompt({
      projectId,
      context: context(),
    });
    expect(prompt).toContain("Do not invent deadlines, assignments, progress");
    expect(prompt).toContain("Do not call a project behind schedule");
    expect(prompt).toContain("Active project ID: " + projectId);
  });

  it("builds the request from one active project and keeps messages session-scoped", () => {
    const scoped = context();
    scoped.recentConversation.push({ author: "Student 2", role: "user", text: "I can check the graph." });
    const prompt = buildTinaProgressPrompt({ projectId, context: scoped });
    expect(prompt).toContain("Plant growth study");
    expect(prompt).toContain("Session-only conversation");
    expect(prompt).toContain("not a durable source of project facts");
    expect(prompt).not.toContain("other-project-private-canary");
    expect(prompt).not.toContain("personal-note-canary");
  });

  it("changes Tina's active context when a different project is selected", () => {
    const secondProjectId = "33333333-3333-4333-8333-333333333333";
    const secondSessionId = "44444444-4444-4444-8444-444444444444";
    const second = context("Water quality study", "Compare two water samples.");
    second.activeProject.id = secondProjectId;
    second.activeProject.sourceSessionId = secondSessionId;
    const prompt = buildTinaProgressPrompt({ projectId: secondProjectId, context: second });
    expect(prompt).toContain("Active project ID: " + secondProjectId);
    expect(prompt).toContain("Water quality study");
    expect(prompt).not.toContain(projectId);
    expect(prompt).not.toContain("Plant growth study");
  });

  it("rejects project context for a different active project and personal fields", () => {
    expect(() => buildTinaProgressPrompt({ projectId, context: { ...context(), activeProject: { ...context().activeProject, id: "33333333-3333-4333-8333-333333333333" } } })).toThrow();
    expect(() => buildTinaProgressPrompt({ projectId, context: { ...context(), personalNotes: "personal-note-canary" } as never })).toThrow();
  });

  it("rejects malformed or extra model fields", () => {
    expect(tinaProgressSchema.safeParse({
      reply: "Okay.", shouldPublishUpdate: false, rewrite: "", state: "unclear", riskNote: "", unexpected: true,
    }).success).toBe(false);
  });
});
