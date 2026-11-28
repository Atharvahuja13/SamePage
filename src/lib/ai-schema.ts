import { z } from "zod";

const status = z.enum(["confirmed", "inferred", "unknown", "disputed"]);
const field = z.object({
  value: z.string(),
  status,
  sourceExcerpt: z.string(),
}).strict();

export const normalizedIntentSchema = z.object({
  userId: z.string(),
  deliverable: field,
  owner: field,
  platform: field,
  approach: field,
  mustHave: z.array(field),
  mustNotHave: z.array(field),
  dependencies: z.array(field),
  inputs: z.array(field),
  outputs: z.array(field),
  completionCriteria: z.array(field),
  deadline: field,
  assumptions: z.array(field),
  uncertainties: z.array(z.string()),
}).strict();

export const modelFindingSchema = z.object({
  title: z.string(),
  category: z.enum(["primary_deliverable", "implementation_assumption", "requirement", "responsibility", "dependency", "deadline", "acceptance_criteria", "scope"]),
  classification: z.enum(["confirmed_contradiction", "potential_conflict", "compatible", "insufficient_information"]),
  participantIds: z.array(z.string()),
  evidence: z.array(z.object({ userId: z.string(), excerpt: z.string() }).strict()),
  whyItMatters: z.string(),
  clarification: z.string(),
  severity: z.enum(["high", "medium", "low"]),
  downstreamCount: z.number().int(),
}).strict();

export const analysisOutputSchema = z.object({
  intents: z.array(normalizedIntentSchema),
  findings: z.array(modelFindingSchema),
}).strict();

export const agreementOutputSchema = z.object({
  objective: z.string(),
  primaryDeliverable: z.string(),
  requirements: z.array(z.string()),
  exclusions: z.array(z.string()),
  responsibilities: z.array(z.string()),
  dependencies: z.array(z.string()),
  deadlines: z.array(z.string()),
  acceptanceCriteria: z.array(z.string()),
  openQuestions: z.array(z.string()),
}).strict();

function geminiCompatibleSchema(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(geminiCompatibleSchema);
  if (!schema || typeof schema !== "object") return schema;
  const entries = Object.entries(schema as Record<string, unknown>)
    .filter(([key]) => key !== "$schema")
    .map(([key, value]) => [key, geminiCompatibleSchema(value)]);
  return Object.fromEntries(entries);
}

export const analysisJsonSchema = geminiCompatibleSchema(z.toJSONSchema(analysisOutputSchema));
export const agreementJsonSchema = geminiCompatibleSchema(z.toJSONSchema(agreementOutputSchema));

