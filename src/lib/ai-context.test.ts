import { describe, expect, it } from "vitest";
import { buildAgreementPrompt, buildBranchTestPrompt } from "./ai-context";
import { buildCallRealtimeInstructions, buildCallSummaryPrompt } from "./calls/summary";

const sessionA = "11111111-1111-4111-8111-111111111111";
const sessionB = "22222222-2222-4222-8222-222222222222";
const userA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const userB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const callA = "33333333-3333-4333-8333-333333333333";

describe("SamePage AI context boundaries", () => {
  it("assembles Branch Test from one authorized session only", () => {
    const prompt = buildBranchTestPrompt({
      sessionId: sessionA,
      title: "Plant growth study",
      brief: "Compare seedlings under different light levels.",
      plans: [
        { userId: userA, displayName: "Student 1", deliverable: "Create a digital simulation.", approach: "Model predicted growth.", dependencies: "", assumptions: "Model means computer model.", exclusions: "", acceptanceCriteria: "", deadline: "" },
        { userId: userB, displayName: "Student 2", deliverable: "Run a seedling experiment.", approach: "Measure real plants.", dependencies: "", assumptions: "Model means experiment.", exclusions: "", acceptanceCriteria: "", deadline: "" },
      ],
    });
    expect(prompt).toContain(sessionA);
    expect(prompt).toContain("Plant growth study");
    expect(prompt).toContain("Context boundaries are mandatory");
    expect(prompt).not.toContain(sessionB);
    expect(prompt).not.toContain("personal-note-canary");
    expect(prompt).not.toContain("unrelated-development-canary");
  });

  it("assembles the agreement from one session's saved plans and resolutions", () => {
    const prompt = buildAgreementPrompt({
      sessionId: sessionA,
      title: "Plant growth study",
      brief: "Compare seedlings under different light levels.",
      plans: [
        { participant: "Student 1", deliverable: "Measure plants." },
        { participant: "Student 2", deliverable: "Prepare the graph." },
      ],
      branchTest: { findings: [{ id: "same-session-finding" }] },
      resolutions: [{ finding_key: "same-session-finding", answer: "Use real seedlings.", state: "resolved", event_order: 1 }],
    });
    expect(prompt).toContain(sessionA);
    expect(prompt).toContain("Use real seedlings.");
    expect(prompt).toContain("Do not carry session-only conversation into durable agreement");
    expect(prompt).not.toContain(sessionB);
    expect(prompt).not.toContain("personal-note-canary");
  });

  it("keeps realtime Tina scoped to the current kickoff session", () => {
    const prompt = buildCallRealtimeInstructions({
      callId: callA, sessionId: sessionA, title: "Plant growth study", brief: "Compare light levels.",
      participants: [{ userId: userA, displayName: "Student 1" }, { userId: userB, displayName: "Student 2" }],
    });
    expect(prompt).toContain(sessionA);
    expect(prompt).toContain("listen only to this live call");
    expect(prompt).toContain("Personal context: none is provided");
    expect(prompt).not.toContain(sessionB);
    expect(prompt).not.toContain("personal-note-canary");
  });

  it("keeps the post-call request limited to this call's temporary transcript", () => {
    const prompt = buildCallSummaryPrompt({
      callId: callA, sessionId: sessionA, title: "Plant growth study", brief: "Compare light levels.",
      participants: [{ userId: userA, displayName: "Student 1" }, { userId: userB, displayName: "Student 2" }],
    }, "Student 1: I will prepare the seedlings.");
    expect(prompt).toContain(sessionA);
    expect(prompt).toContain("Temporary transcript from this call only");
    expect(prompt).toContain("I will prepare the seedlings");
    expect(prompt).not.toContain(sessionB);
    expect(prompt).not.toContain("personal-note-canary");
  });

  it("fails closed if an unsupported personal context is attached", () => {
    expect(() => buildBranchTestPrompt({
      sessionId: sessionA, title: "Plant growth study", brief: "", personalNotes: "personal-note-canary" as never,
      plans: [
        { userId: userA, displayName: "Student 1", deliverable: "Build a model.", approach: "", dependencies: "", assumptions: "", exclusions: "", acceptanceCriteria: "", deadline: "" },
        { userId: userB, displayName: "Student 2", deliverable: "Measure plants.", approach: "", dependencies: "", assumptions: "", exclusions: "", acceptanceCriteria: "", deadline: "" },
      ],
    } as never)).toThrow();
  });
});
