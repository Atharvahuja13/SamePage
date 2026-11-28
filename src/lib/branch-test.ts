import type {
  BranchTestResult,
  Evidence,
  Finding,
  FindingCategory,
  FindingClass,
  NormalizedIntent,
  ParticipantPlan,
} from "./types";

export type ModelFinding = Omit<Finding, "id">;

const allText = (p: ParticipantPlan) => [
  p.deliverable,
  p.approach,
  p.dependencies,
  p.assumptions,
  p.exclusions,
  p.acceptanceCriteria,
  p.deadline,
].filter(Boolean).join("\n");

function excerptContaining(plan: ParticipantPlan, terms: RegExp): string {
  for (const field of [plan.deliverable, plan.approach, plan.dependencies, plan.assumptions, plan.exclusions, plan.acceptanceCriteria, plan.deadline]) {
    const sentence = field.split(/(?<=[.!?])\s+|\n/).find((part) => terms.test(part));
    if (sentence) return sentence.trim().slice(0, 500);
  }
  return "";
}

function platformFor(plan: ParticipantPlan): { value: string; evidence: string } | null {
  const web = /\b(browser|web(?:site| application| app)|website|react web|next\.js|web frontend)\b/i;
  const native = /\b(native (?:ios|iphone|mobile)|ios app|swiftui|swift app|android app|native android)\b/i;
  const ios = /\b(native (?:ios|iphone)|ios app|swiftui|swift app)\b/i;
  const android = /\b(android app|native android|kotlin app)\b/i;
  const text = allText(plan);
  const values = [
    ios.test(text) ? "native iOS app" : null,
    android.test(text) ? "native Android app" : null,
    !ios.test(text) && !android.test(text) && native.test(text) ? "native mobile app" : null,
    web.test(text) ? "browser application" : null,
  ].filter((value): value is string => Boolean(value));
  if (!values.length) return null;
  return { value: [...new Set(values)].sort().join(" + "), evidence: excerptContaining(plan, /\b(ios|iphone|swiftui|android|kotlin|browser|web|website|react web|next\.js)\b/i) };
}

function authPosition(plan: ParticipantPlan): { value: "required" | "not required"; evidence: string } | null {
  const text = allText(plan);
  const requires = /\b(require(?:s|d)? (?:users? to |a )?log ?in|must (?:log ?in|authenticate)|authentication required|users? (?:must|need to) create an account|sign-in required|login before)\b/i;
  const avoids = /\b(no (?:user )?accounts?|without (?:user )?accounts?|no login|no sign[- ]?in|guest access|anonymous access|does not require (?:an )?account)\b/i;
  if (requires.test(text) && avoids.test(text)) return null;
  if (requires.test(text)) return { value: "required", evidence: excerptContaining(plan, requires) };
  if (avoids.test(text)) return { value: "not required", evidence: excerptContaining(plan, avoids) };
  return null;
}

const scopeIsSingleDeliverable = (brief: string) =>
  /\b(single|one|only one|exactly one)\s+(primary\s+)?(client|application|app|platform|deliverable)\b/i.test(brief) ||
  /\b(one|single)\s+(?:native|browser|web)\s+(?:app|application)\b/i.test(brief);

const scopeExplicitlyAllowsBothClients = (brief: string) =>
  /\bboth\s+(?:a\s+)?(?:native|mobile|ios)[\s\S]{0,32}(?:web|browser)\b/i.test(brief) ||
  /\bboth\s+(?:web|browser)[\s\S]{0,32}(?:native|mobile|ios)\b/i.test(brief) ||
  /\b(?:native|mobile|ios)[\s\S]{0,24}(?:and|plus)\s+(?:a\s+)?(?:web|browser)\b/i.test(brief) ||
  /\b(?:web|browser)[\s\S]{0,24}(?:and|plus)\s+(?:native|mobile|ios)\b/i.test(brief);

function asFinding(input: Omit<Finding, "id">): Finding {
  const seed = `${input.category}|${[...input.participantIds].sort().join(",")}|${input.title}|${input.evidence.map((item) => `${item.userId}:${item.excerpt}`).sort().join("|")}`;
  let hash = 2166136261;
  for (let index = 0; index < seed.length; index++) hash = Math.imul(hash ^ seed.charCodeAt(index), 16777619);
  return { ...input, id: `finding-${(hash >>> 0).toString(36)}` };
}

export function deterministicFindings(plans: ParticipantPlan[], brief: string): Finding[] {
  const findings: Finding[] = [];
  const platforms = plans.map((plan) => ({ plan, platform: platformFor(plan) })).filter((x): x is { plan: ParticipantPlan; platform: NonNullable<ReturnType<typeof platformFor>> } => Boolean(x.platform));
  const distinctPlatforms = new Set(platforms.map((item) => item.platform.value));
  if (distinctPlatforms.size > 1 && !scopeExplicitlyAllowsBothClients(brief)) {
    const className: FindingClass = scopeIsSingleDeliverable(brief) ? "confirmed_contradiction" : "potential_conflict";
    const evidence: Evidence[] = platforms.map(({ plan, platform }) => ({ userId: plan.userId, excerpt: platform.evidence }));
    findings.push(asFinding({
      title: "Different primary platform assumptions",
      category: "primary_deliverable",
      classification: className,
      participantIds: platforms.map(({ plan }) => plan.userId),
      evidence,
      whyItMatters: className === "confirmed_contradiction"
        ? "The brief limits the work to one primary client, while these plans name different platforms. Their interfaces and delivery paths cannot both be the single primary deliverable as written."
        : "These plans name different platforms. That can be intentional, but the project brief does not say whether both clients are in scope.",
      clarification: "What is the primary deliverable: a native mobile app, a browser app, or both?",
      severity: "high",
      downstreamCount: Math.max(1, platforms.length - 1),
    }));
  }

  const authPlans = plans.map((plan) => ({ plan, auth: authPosition(plan) })).filter((x): x is { plan: ParticipantPlan; auth: NonNullable<ReturnType<typeof authPosition>> } => Boolean(x.auth));
  for (let i = 0; i < authPlans.length; i++) {
    for (let j = i + 1; j < authPlans.length; j++) {
      const left = authPlans[i];
      const right = authPlans[j];
      if (left.auth.value === right.auth.value) continue;
      findings.push(asFinding({
        title: "Different account requirements",
        category: "requirement",
        classification: "potential_conflict",
        participantIds: [left.plan.userId, right.plan.userId],
        evidence: [
          { userId: left.plan.userId, excerpt: left.auth.evidence },
          { userId: right.plan.userId, excerpt: right.auth.evidence },
        ],
        whyItMatters: "One plan describes account-free access and another requires sign-in. These could apply to different parts of the product, so the intended access boundary needs to be made explicit.",
        clarification: "Should users be able to use the core experience without an account, or is sign-in required before access?",
        severity: "high",
        downstreamCount: 2,
      }));
    }
  }
  return findings;
}

function evidenceIsVerbatim(evidence: Evidence, plans: ParticipantPlan[]) {
  const plan = plans.find((candidate) => candidate.userId === evidence.userId);
  if (!plan || evidence.excerpt.trim().length < 8) return false;
  return allText(plan).toLocaleLowerCase().includes(evidence.excerpt.trim().toLocaleLowerCase());
}

function priority(finding: Finding) {
  const severity = { high: 3, medium: 2, low: 1 }[finding.severity];
  const foundation = ["primary_deliverable", "scope"].includes(finding.category) ? 3 : 0;
  const dependency = finding.category === "dependency" ? 2 : 0;
  const classWeight = finding.classification === "confirmed_contradiction" ? 2 : finding.classification === "potential_conflict" ? 1 : 0;
  return severity + foundation + dependency + classWeight + Math.min(3, Math.max(0, finding.downstreamCount));
}

export function consolidateFindings(
  modelFindings: ModelFinding[],
  deterministic: Finding[],
  plans: ParticipantPlan[],
): { findings: Finding[]; priorityQuestion: string; priorityFindingId: string; otherOpenQuestions: number } {
  const validModel = modelFindings
    .filter((finding) => finding.participantIds.length >= 1 && finding.participantIds.every((id) => plans.some((plan) => plan.userId === id)))
    .filter((finding) => finding.evidence.length > 0 && finding.evidence.every((item) => finding.participantIds.includes(item.userId) && evidenceIsVerbatim(item, plans)))
    .map((finding) => asFinding({
      ...finding,
      // The model cannot label a contradiction as confirmed. That label is
      // reserved for explicit, deterministic checks against stated scope.
      classification: finding.classification === "confirmed_contradiction" ? "potential_conflict" : finding.classification,
    }));

  const merged: Finding[] = [];
  for (const finding of [...validModel, ...deterministic]) {
    const participants = [...finding.participantIds].sort().join(",");
    const existingIndex = merged.findIndex((current) => {
      if (current.category !== finding.category || [...current.participantIds].sort().join(",") !== participants) return false;
      return current.evidence.some((left) => finding.evidence.some((right) => {
        if (left.userId !== right.userId) return false;
        const a = left.excerpt.toLocaleLowerCase().replace(/\s+/g, " ").trim();
        const b = right.excerpt.toLocaleLowerCase().replace(/\s+/g, " ").trim();
        return a.includes(b) || b.includes(a);
      }));
    });
    if (existingIndex < 0) { merged.push(finding); continue; }
    const current = merged[existingIndex];
    const preferred = finding.classification === "confirmed_contradiction" && current.classification !== "confirmed_contradiction" ? finding : current;
    const evidenceByParticipant = new Map<string, Evidence>();
    for (const item of [...current.evidence, ...finding.evidence]) {
      const existing = evidenceByParticipant.get(item.userId);
      if (!existing || item.excerpt.length > existing.excerpt.length) evidenceByParticipant.set(item.userId, item);
    }
    merged[existingIndex] = { ...preferred, evidence: [...evidenceByParticipant.values()] };
  }
  const findings = merged;
  const open = findings.filter((finding) => finding.classification === "confirmed_contradiction" || finding.classification === "potential_conflict");
  const ranked = [...open].sort((a, b) => priority(b) - priority(a) || a.title.localeCompare(b.title));
  const selected = ranked[0];
  return {
    findings,
    priorityQuestion: selected?.clarification ?? "No actionable conflict was supported by the submitted plans. Review the compatible and uncertain items together.",
    priorityFindingId: selected?.id ?? "",
    otherOpenQuestions: Math.max(0, ranked.length - 1),
  };
}

export function buildBranchTestResult(
  model: { intents: NormalizedIntent[]; findings: ModelFinding[] },
  plans: ParticipantPlan[],
  brief: string,
  modelName: string,
  promptVersion: string,
): BranchTestResult {
  const deterministic = deterministicFindings(plans, brief);
  const consolidated = consolidateFindings(model.findings, deterministic, plans);
  const planIds = new Set(plans.map((plan) => plan.userId));
  const intents = model.intents.filter((intent) => planIds.has(intent.userId));
  return {
    intents,
    ...consolidated,
    model: modelName,
    promptVersion,
    method: "gemini+deterministic-validation",
    limitation: "Branch Test compares stated plans and the supporting excerpts. It cannot verify what the team intended but did not write; people still decide whether a flagged difference matters.",
  };
}

export function getFieldEvidence(intent: NormalizedIntent, category: FindingCategory): string[] {
  const selected = category === "primary_deliverable" ? [intent.deliverable, intent.platform]
    : category === "implementation_assumption" ? [intent.approach, intent.platform]
      : category === "deadline" ? [intent.deadline]
        : category === "acceptance_criteria" ? intent.completionCriteria
          : category === "dependency" ? intent.dependencies
            : category === "requirement" ? [...intent.mustHave, ...intent.mustNotHave]
              : [intent.deliverable];
  return selected.map((field) => field.sourceExcerpt).filter(Boolean);
}

