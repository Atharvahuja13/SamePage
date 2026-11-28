import { describe, expect, it } from "vitest";
import { agreementOutputSchema, analysisJsonSchema, analysisOutputSchema } from "./ai-schema";

describe("structured AI output validation", () => {
  it("rejects an incomplete model response", () => {
    expect(analysisOutputSchema.safeParse({ intents: [], findings: [{ title: "missing required fields" }] }).success).toBe(false);
  });

  it("rejects an unsupported status rather than storing it", () => {
    const field = { value: "browser app", status: "approved_by_ai", sourceExcerpt: "I will make a browser app." };
    const intent = {
      userId: "member-a", deliverable: field, owner: field, platform: field, approach: field,
      mustHave: [], mustNotHave: [], dependencies: [], inputs: [], outputs: [], completionCriteria: [], deadline: field, assumptions: [], uncertainties: [],
    };
    expect(analysisOutputSchema.safeParse({ intents: [intent], findings: [] }).success).toBe(false);
  });

  it("produces a Gemini-compatible schema without an unsupported JSON Schema dialect key", () => {
    expect((analysisJsonSchema as Record<string, unknown>).$schema).toBeUndefined();
    expect((analysisJsonSchema as Record<string, unknown>).type).toBe("object");
  });

  it("requires all agreement sections to be structured lists or strings", () => {
    expect(agreementOutputSchema.safeParse({ objective: "A goal", requirements: "not an array" }).success).toBe(false);
  });
});

