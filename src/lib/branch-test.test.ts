import { describe, expect, it } from "vitest";
import { consolidateFindings, deterministicFindings, type ModelFinding } from "./branch-test";
import type { ParticipantPlan } from "./types";

const plans: ParticipantPlan[] = [
  {
    userId: "member-a", displayName: "Student A", deliverable: "I will build a native iOS app using SwiftUI.",
    approach: "The first version will run on an iPhone.", dependencies: "", assumptions: "", exclusions: "",
    acceptanceCriteria: "", deadline: "",
  },
  {
    userId: "member-b", displayName: "Leo", deliverable: "I will build a browser app using React.",
    approach: "The website should work on a laptop browser.", dependencies: "", assumptions: "", exclusions: "",
    acceptanceCriteria: "", deadline: "",
  },
];

const modelFinding = (overrides: Partial<ModelFinding> = {}): ModelFinding => ({
  title: "The main client platform differs",
  category: "primary_deliverable",
  classification: "potential_conflict",
  participantIds: ["member-a", "member-b"],
  evidence: [
    { userId: "member-a", excerpt: "I will build a native iOS app using SwiftUI." },
    { userId: "member-b", excerpt: "I will build a browser app using React." },
  ],
  whyItMatters: "The plans describe different client platforms.",
  clarification: "Should the first release target iOS, the browser, or both?",
  severity: "high",
  downstreamCount: 2,
  ...overrides,
});

describe("deterministic Branch Test validation", () => {
  it("confirms different platforms only when the brief explicitly allows one client", () => {
    const findings = deterministicFindings(plans, "The team will deliver exactly one client platform.");
    expect(findings).toHaveLength(1);
    expect(findings[0].classification).toBe("confirmed_contradiction");
    expect(findings[0].evidence.map((item) => item.excerpt)).toEqual(plans.map((plan) => plan.deliverable));
  });

  it("keeps platform differences potential when scope does not rule out coexistence", () => {
    const findings = deterministicFindings(plans, "Build a study companion for the showcase.");
    expect(findings).toHaveLength(1);
    expect(findings[0].classification).toBe("potential_conflict");
  });

  it("does not flag two client targets when the brief explicitly includes both", () => {
    expect(deterministicFindings(plans, "Build both a native iOS app and a browser app.")).toHaveLength(0);
  });

  it("groups a four-person platform mismatch into one finding", () => {
    const four = [
      ...plans,
      { ...plans[0], userId: "member-c", displayName: "Noor" },
      { ...plans[1], userId: "member-d", displayName: "Eli" },
    ];
    const findings = deterministicFindings(four, "The project must ship one primary client.");
    expect(findings).toHaveLength(1);
    expect(findings[0].participantIds).toHaveLength(4);
    expect(findings[0].evidence).toHaveLength(4);
  });

  it("does not call two different but compatible descriptions a platform conflict", () => {
    const compatible: ParticipantPlan[] = [
      { ...plans[0], deliverable: "I will create the web interface." },
      { ...plans[1], deliverable: "I am responsible for the browser UI." },
    ];
    expect(deterministicFindings(compatible, "Build the team project.")).toHaveLength(0);
  });

  it("flags opposite account assumptions as a potential conflict with exact evidence", () => {
    const accountPlans: ParticipantPlan[] = [
      { ...plans[0], deliverable: "Design onboarding for the study app.", approach: "Users can continue without accounts." },
      { ...plans[1], deliverable: "Build the study app API.", approach: "Users must log in before using the app." },
    ];
    const findings = deterministicFindings(accountPlans, "Build a study app.");
    expect(findings).toHaveLength(1);
    expect(findings[0].category).toBe("requirement");
    expect(findings[0].classification).toBe("potential_conflict");
    expect(findings[0].evidence[0].excerpt).toBe("Users can continue without accounts.");
    expect(findings[0].evidence[1].excerpt).toBe("Users must log in before using the app.");
  });

  it("ignores account comparisons when one plan is silent", () => {
    const accountPlans: ParticipantPlan[] = [
      { ...plans[0], deliverable: "Build the study app.", approach: "Users can continue without accounts." },
      { ...plans[1], deliverable: "Build the study app.", approach: "The app saves each learner's progress." },
    ];
    expect(deterministicFindings(accountPlans, "Build a study app.")).toHaveLength(0);
  });

  it("does not overstate a model finding as a confirmed contradiction", () => {
    const result = consolidateFindings([modelFinding({ classification: "confirmed_contradiction" })], [], plans);
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0].classification).toBe("potential_conflict");
  });

  it("merges model and rule findings for the same conflict even if the model quotes a shorter excerpt", () => {
    const model = modelFinding({ evidence: [
      { userId: "member-a", excerpt: "native iOS app using SwiftUI." },
      { userId: "member-b", excerpt: "browser app using React." },
    ] });
    const rules = deterministicFindings(plans, "The team will deliver exactly one client platform.");
    const result = consolidateFindings([model], rules, plans);
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0].classification).toBe("confirmed_contradiction");
    expect(result.findings[0].evidence).toHaveLength(2);
  });

  it("drops model evidence that does not appear in the submitted plan", () => {
    const result = consolidateFindings([modelFinding({ evidence: [{ userId: "member-a", excerpt: "This text was never submitted." }] })], [], plans);
    expect(result.findings).toHaveLength(0);
    expect(result.priorityFindingId).toBe("");
  });

  it("keeps quoted evidence tied to its actual participant", () => {
    const result = consolidateFindings([modelFinding({ evidence: [{ userId: "member-b", excerpt: "I will build a native iOS app using SwiftUI." }] })], [], plans);
    expect(result.findings).toHaveLength(0);
  });

  it("selects the foundational platform question before a lower-impact dependency question", () => {
    const dependency = modelFinding({
      title: "Dependency needs a decision", category: "dependency", severity: "medium", downstreamCount: 0,
      clarification: "Which API should be used?", evidence: [{ userId: "member-a", excerpt: "I will build a native iOS app using SwiftUI." }],
      participantIds: ["member-a"],
    });
    const result = consolidateFindings([dependency, modelFinding()], [], plans);
    expect(result.priorityQuestion).toBe("Should the first release target iOS, the browser, or both?");
    expect(result.otherOpenQuestions).toBe(1);
  });

  it("keeps compatible classifications visible without turning them into questions", () => {
    const compatible = modelFinding({ classification: "compatible", title: "Different wording, same browser UI", severity: "low" });
    const result = consolidateFindings([compatible], [], plans);
    expect(result.findings[0].classification).toBe("compatible");
    expect(result.priorityFindingId).toBe("");
    expect(result.otherOpenQuestions).toBe(0);
  });

  it("returns an insufficient-information response when the model found no supported conflict", () => {
    const result = consolidateFindings([], [], plans);
    expect(result.priorityQuestion).toContain("No actionable conflict");
  });

  it("produces a repeatable deterministic result for the same plans", () => {
    const first = deterministicFindings(plans, "The team will deliver exactly one client platform.");
    const second = deterministicFindings(plans, "The team will deliver exactly one client platform.");
    expect(second).toEqual(first);
  });
});

