import { describe, expect, it } from "vitest";
import { appendCallTranscriptLine, callSummarySchema, finalTeammateTranscript, mapCallTasksToParticipants } from "./summary";

describe("Tina's task draft", () => {
  const participants = [
    { userId: "99a11111-1111-4111-8111-111111111111", displayName: "Student 1" },
    { userId: "99a22222-2222-4222-8222-222222222222", displayName: "Student 2" },
  ];

  it("validates explicit, inferred, and unclear tasks as separate confidence levels", () => {
    const parsed = callSummarySchema.parse({
      summary: "The team will prepare a review build.",
      openQuestions: ["Who will write the release notes?"],
      tasks: [
        { ownerName: "Student 1", task: "Prepare the review build", dueText: "Tomorrow", evidence: "I will prepare the review build tomorrow", certainty: "explicit" },
        { ownerName: "Student 2", task: "Check accessibility before release", dueText: null, evidence: "Student 2 can probably take the accessibility check", certainty: "inferred" },
      ],
    });
    expect(parsed.tasks).toHaveLength(2);
    expect(parsed.tasks[0].certainty).toBe("explicit");
    expect(parsed.tasks[1].certainty).toBe("inferred");
  });

  it("only assigns an exact, unambiguous participant name", () => {
    const summary = callSummarySchema.parse({
      summary: "Two items came up.", openQuestions: [], tasks: [
        { ownerName: "student 1", task: "Prepare the review build", dueText: null, evidence: "I will do the review build", certainty: "explicit" },
        { ownerName: "Student", task: "Write the release notes", dueText: null, evidence: "I can do notes", certainty: "explicit" },
        { ownerName: "Nobody", task: "Check the deployment", dueText: null, evidence: "Someone should check deployment", certainty: "inferred" },
      ],
    });
    const rows = mapCallTasksToParticipants(summary, participants);
    expect(rows[0].owner_user_id).toBe(participants[0].userId);
    expect(rows[1].owner_user_id).toBeNull();
    expect(rows[1].certainty).toBe("unclear");
    expect(rows[2].owner_name).toBe("Unassigned");
  });

  it("rejects extra fields and excessive task counts", () => {
    expect(() => callSummarySchema.parse({ summary: "x", openQuestions: [], tasks: [], approved: true })).toThrow();
    expect(() => callSummarySchema.parse({ summary: "x", openQuestions: [], tasks: Array.from({ length: 17 }, () => ({ ownerName: "", task: "Task item", dueText: null, evidence: "", certainty: "unclear" })) })).toThrow();
  });

  it("keeps partial and blank provider transcriptions out of the teammate transcript", () => {
    expect(finalTeammateTranscript({ transcript: "I will finish the", isFinal: false, itemId: "speech" })).toBeNull();
    expect(finalTeammateTranscript({ transcript: "   ", isFinal: true, itemId: "blank" })).toBeNull();
    expect(finalTeammateTranscript({ transcript: "I will finish the page tomorrow.", isFinal: true, itemId: "speech" })).toMatchObject({ role: "user", text: "I will finish the page tomorrow." });
  });

  it("replaces an interim transcript with its final version", () => {
    const interim = { role: "user" as const, text: "I will finish", itemId: "turn-1" };
    const final = { role: "user" as const, text: "I will finish the page tomorrow.", itemId: "turn-1" };
    expect(appendCallTranscriptLine([interim], final)).toEqual([final]);
  });
});
