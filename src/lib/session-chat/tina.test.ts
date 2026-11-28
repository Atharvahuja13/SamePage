import { describe, expect, it } from "vitest";
import { buildSessionChatPrompt } from "./tina";

const context = {
  sessionId: "2a915447-c138-44a7-9b63-1ad292aec60a",
  title: "Bridge design assignment",
  brief: "Build a paper bridge and explain how it supports weight.",
  triggeringQuestion: {
    id: "5ce9b842-d7b5-4088-b51c-b03db3a0a103",
    content: "Can you explain whether our bridge needs a working test or only a design?",
    createdAt: "2026-11-28T07:59:00.000Z",
  },
  recentMessages: [
    { speaker: "Alex", role: "member" as const, content: "I will build and test the bridge.", createdAt: "2026-11-28T08:00:00.000Z" },
    { speaker: "Sam", role: "member" as const, content: "I thought we were making a poster.", createdAt: "2026-11-28T08:01:00.000Z" },
  ],
  approvedAgreement: null,
};

describe("session chat Tina context", () => {
  it("uses only the supplied active session and recent conversation", () => {
    const prompt = buildSessionChatPrompt(context);
    expect(prompt).toContain(context.title);
    expect(prompt).toContain(context.triggeringQuestion.content);
    expect(prompt).toContain("Answer that message directly, even if it is older than the recent message history");
    expect(prompt).toContain("I will build and test the bridge.");
    expect(prompt).toContain("No private plans are included here.");
    expect(prompt).not.toContain("different session sentinel");
    expect(prompt).not.toContain("private plan sentinel");
  });

  it("makes the human approval boundary explicit", () => {
    const prompt = buildSessionChatPrompt(context);
    expect(prompt).toContain("You cannot assign work, change commitments, decide what the team agreed, approve an agreement");
    expect(prompt).toContain("Clearly call a recommendation a suggestion.");
  });

  it("includes an approved agreement only when the authorized caller supplies it", () => {
    const prompt = buildSessionChatPrompt({
      ...context,
      approvedAgreement: { objective: "One team builds and tests the paper bridge." },
    });
    expect(prompt).toContain("One team builds and tests the paper bridge.");
  });

  it("keeps the selected older question explicit even if it is absent from recent history", () => {
    const prompt = buildSessionChatPrompt({
      ...context,
      triggeringQuestion: { ...context.triggeringQuestion, content: "Please answer this older selected question." },
    });
    expect(prompt).toContain("Please answer this older selected question.");
  });

  it("rejects oversized or cross-shaped context", () => {
    expect(() => buildSessionChatPrompt({ ...context, recentMessages: Array(31).fill(context.recentMessages[0]) })).toThrow();
    expect(() => buildSessionChatPrompt({ ...context, otherProject: "not allowed" } as never)).toThrow();
  });
});
