export type SessionPhase = "collecting" | "analyzing" | "resolving" | "approving";
export type IntentStatus = "confirmed" | "inferred" | "unknown" | "disputed";
export type FindingClass =
  | "confirmed_contradiction"
  | "potential_conflict"
  | "compatible"
  | "insufficient_information";
export type FindingCategory =
  | "primary_deliverable"
  | "implementation_assumption"
  | "requirement"
  | "responsibility"
  | "dependency"
  | "deadline"
  | "acceptance_criteria"
  | "scope";

export type ParticipantPlan = {
  userId: string;
  displayName: string;
  deliverable: string;
  approach: string;
  dependencies: string;
  assumptions: string;
  exclusions: string;
  acceptanceCriteria: string;
  deadline: string;
};

export type Evidence = { userId: string; excerpt: string };
export type StructuredField = { value: string; status: IntentStatus; sourceExcerpt: string };
export type NormalizedIntent = {
  userId: string;
  deliverable: StructuredField;
  owner: StructuredField;
  platform: StructuredField;
  approach: StructuredField;
  mustHave: StructuredField[];
  mustNotHave: StructuredField[];
  dependencies: StructuredField[];
  inputs: StructuredField[];
  outputs: StructuredField[];
  completionCriteria: StructuredField[];
  deadline: StructuredField;
  assumptions: StructuredField[];
  uncertainties: string[];
};

export type Finding = {
  id: string;
  title: string;
  category: FindingCategory;
  classification: FindingClass;
  participantIds: string[];
  evidence: Evidence[];
  whyItMatters: string;
  clarification: string;
  severity: "high" | "medium" | "low";
  downstreamCount: number;
};

export type BranchTestResult = {
  intents: NormalizedIntent[];
  findings: Finding[];
  priorityQuestion: string;
  priorityFindingId: string;
  otherOpenQuestions: number;
  model: string;
  promptVersion: string;
  method: "gemini+deterministic-validation";
  limitation: string;
};

export type AgreementBody = {
  objective: string;
  primaryDeliverable: string;
  requirements: string[];
  exclusions: string[];
  responsibilities: string[];
  dependencies: string[];
  deadlines: string[];
  acceptanceCriteria: string[];
  openQuestions: string[];
};

