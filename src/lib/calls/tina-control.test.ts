import { describe, expect, it } from "vitest";
import {
  decodeTinaRequest,
  decodeTinaStatus,
  encodeTinaRequest,
  encodeTinaStatus,
  isTeamSignoff,
  isTinaCallout,
  tinaReplyInstructions,
  voiceTinaIntent,
} from "./tina-control";

describe("Tina's in-call controls", () => {
  it("round-trips bounded request and completion messages", () => {
    const request = { type: "request", requestId: "request_12345678", action: "quiz" } as const;
    const status = { type: "complete", requestId: request.requestId, action: request.action } as const;
    expect(decodeTinaRequest(encodeTinaRequest(request))).toEqual(request);
    expect(decodeTinaStatus(encodeTinaStatus(status))).toEqual(status);
  });

  it("marks browser-detected voice commands so server transcription does not answer twice", () => {
    const request = { type: "request", requestId: "voice_12345678", action: "final-briefing", source: "voice" } as const;
    expect(decodeTinaRequest(encodeTinaRequest(request))).toEqual(request);
    expect(decodeTinaRequest(encodeTinaRequest({ ...request, source: "unexpected" } as never))).toBeNull();
  });

  it("rejects malformed or oversized control messages", () => {
    expect(decodeTinaRequest(new TextEncoder().encode("not json"))).toBeNull();
    expect(decodeTinaRequest(encodeTinaRequest({ type: "request", requestId: "short", action: "quiz" } as never))).toBeNull();
    expect(decodeTinaRequest(new Uint8Array(513))).toBeNull();
    expect(decodeTinaStatus(new TextEncoder().encode(JSON.stringify({ type: "complete", requestId: "request_12345678", action: "end-call" })))).toBeNull();
  });

  it.each([
    "Tina?",
    "Hey Tina",
    "Tina, quiz us on what you heard",
    "Could you summarize what you learned, Tina?",
    "Tina, can you clarify the owners?",
  ])("recognizes a direct Tina callout: %s", (text) => {
    expect(isTinaCallout(text)).toBe(true);
  });

  it("recognizes explicit team requests when speech recognition drops Tina’s name", () => {
    expect(isTinaCallout("Quiz us on what you heard", false)).toBe(true);
    expect(isTinaCallout("Give us a readback", false)).toBe(true);
  });

  it.each([
    "Okay guys, bye",
    "I have to head out now",
    "I gotta go now",
    "I need to hop off",
    "I'm gonna head out",
    "I have to run",
    "I may have to go",
    "I've got to jump to my next call",
    "I have another meeting",
    "I'm late for my next meeting",
    "I'm gonna go",
    "Let's wrap things up",
    "Let's call it here",
    "We've covered everything",
    "That's all I have",
    "Thanks, everyone",
    "I'll let you all get back to work",
    "I'm done for today",
    "We have to wrap",
    "I have a hard stop",
    "I need to disconnect",
    "It's time to go",
    "Take care",
    "I need to leave for class",
  ])("recognizes a team sign-off: %s", (text) => {
    expect(isTeamSignoff(text)).toBe(true);
  });

  it("does not treat ordinary phrases as sign-offs or callouts", () => {
    expect(isTeamSignoff("By the way, I found another idea")).toBe(false);
    expect(isTeamSignoff("I need to run the tests before we finish")).toBe(false);
    expect(isTeamSignoff("Thanks for the update, one more thing")).toBe(false);
    expect(isTeamSignoff("We're done reviewing the API response, but I have a question")).toBe(false);
    expect(isTeamSignoff("Let's call it from the API")).toBe(false);
    expect(isTeamSignoff("Take care of the branch before merge")).toBe(false);
    expect(isTinaCallout("The team should quiz each other")).toBe(false);
  });

  it("recognizes spoken requests before the transcript is final", () => {
    expect(voiceTinaIntent("Quiz us on what you heard", false)).toBe("quiz");
    expect(voiceTinaIntent("Okay guys, bye", false)).toBe("final-briefing");
    expect(voiceTinaIntent("Thanks, everyone", false)).toBe("final-briefing");
    expect(voiceTinaIntent("We're done", false)).toBeNull();
    expect(voiceTinaIntent("We're done", true)).toBe("final-briefing");
    expect(voiceTinaIntent("Tina", false)).toBeNull();
    expect(voiceTinaIntent("Tina?", true)).toBe("quiz");
    expect(voiceTinaIntent("By the way, I found another idea", false)).toBeNull();
  });

  it("requires the final readback to lead with Wait and stay grounded in the call", () => {
    const instructions = tinaReplyInstructions("final-briefing", "Student A: I will finish the graph tomorrow.");
    expect(instructions).toContain("Start by saying “Wait!”");
    expect(instructions).toContain("Student A: I will finish the graph tomorrow.");
    expect(instructions).toContain("Do not invent work");
  });
});
