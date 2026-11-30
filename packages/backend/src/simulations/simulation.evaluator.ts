import {
  evaluateDecision,
  type DecisionEvaluation,
  type EvaluationRule,
} from "../decisions/decision.service.js";
import {
  SIMULATION_EVALUATOR_CONTRACT_VERSION,
  SimulationInputError,
  type FrozenCandidatePolicy,
  type FrozenSimulationMember,
  type SimulationEvaluation,
  type SimulationRule,
} from "./simulation.contracts.js";
import { createCanonicalSnapshot } from "./simulation.snapshot.js";

const RECOMMENDATIONS = new Set(["APPROVED", "DENIED", "ESCALATED"]);
const STATUSES = new Set(["PASS", "FAIL", "MISSING_INFO"]);

function assertNonBlank(value: unknown, field: string): asserts value is string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new SimulationInputError("INVALID_INPUT", `${field} must be a non-empty string.`);
  }
}

function validateRules(rules: readonly SimulationRule[]): void {
  if (!Array.isArray(rules)) {
    throw new SimulationInputError("INVALID_RULES", "Candidate rules must be an array.");
  }

  const ids = new Set<string>();
  for (const rule of rules) {
    assertNonBlank(rule.id, "rule.id");
    assertNonBlank(rule.logical_rule_id, "rule.logical_rule_id");
    assertNonBlank(rule.name, "rule.name");
    assertNonBlank(rule.target_field, "rule.target_field");
    assertNonBlank(rule.operator, "rule.operator");
    assertNonBlank(rule.evidence_passage, "rule.evidence_passage");

    if (!Number.isInteger(rule.version) || rule.version < 1) {
      throw new SimulationInputError("INVALID_RULE_VERSION", `Rule ${rule.id} has an invalid version.`);
    }
    if (ids.has(rule.id)) {
      throw new SimulationInputError("DUPLICATE_RULE_ID", `Duplicate candidate rule id: ${rule.id}.`);
    }
    ids.add(rule.id);

    if (
      rule.rule_type !== "required-field" &&
      rule.rule_type !== "numeric-threshold" &&
      rule.rule_type !== "date-condition"
    ) {
      throw new SimulationInputError("INVALID_RULE_TYPE", `Rule ${rule.id} has an unsupported type.`);
    }
    if (
      rule.status !== "extracted" &&
      rule.status !== "validated" &&
      rule.status !== "rejected" &&
      rule.status !== "retired"
    ) {
      throw new SimulationInputError("INVALID_RULE_STATUS", `Rule ${rule.id} has an invalid status.`);
    }
    if (rule.threshold_json !== null && typeof rule.threshold_json !== "string") {
      throw new SimulationInputError("INVALID_THRESHOLD", `Rule ${rule.id} has an invalid threshold.`);
    }
  }
}

function validateEvaluatorOutput(
  output: DecisionEvaluation,
  rules: readonly SimulationRule[]
): void {
  if (!output || !RECOMMENDATIONS.has(output.recommendation)) {
    throw new SimulationInputError("INVALID_EVALUATOR_OUTPUT", "Evaluator returned an invalid recommendation.");
  }
  if (!Array.isArray(output.escalationReasons) || !output.escalationReasons.every(
    (reason) => typeof reason === "string"
  )) {
    throw new SimulationInputError("INVALID_EVALUATOR_OUTPUT", "Evaluator returned invalid escalation reasons.");
  }
  if (!Array.isArray(output.ruleResults)) {
    throw new SimulationInputError("INVALID_EVALUATOR_OUTPUT", "Evaluator returned invalid rule results.");
  }

  const rulesById = new Map(rules.map((rule) => [rule.id, rule]));
  const seenResultIds = new Set<string>();

  for (const result of output.ruleResults) {
    if (
      !result ||
      typeof result.ruleId !== "string" ||
      !rulesById.has(result.ruleId) ||
      typeof result.ruleName !== "string" ||
      !STATUSES.has(result.status) ||
      typeof result.explanation !== "string"
    ) {
      throw new SimulationInputError("INVALID_EVALUATOR_OUTPUT", "Evaluator returned an untraceable or invalid rule result.");
    }
    if (seenResultIds.has(result.ruleId)) {
      throw new SimulationInputError("DUPLICATE_RULE_RESULT", `Evaluator returned duplicate results for ${result.ruleId}.`);
    }
    seenResultIds.add(result.ruleId);
  }
}

export function evaluateFrozenMember(
  member: FrozenSimulationMember,
  candidate: FrozenCandidatePolicy,
  evaluatedAt = new Date().toISOString()
): SimulationEvaluation {
  assertNonBlank(member.sourceCaseId, "sourceCaseId");
  assertNonBlank(member.sourceDecisionId, "sourceDecisionId");
  assertNonBlank(member.baselinePolicyVersionId, "baselinePolicyVersionId");
  assertNonBlank(member.sourceVersionMarker, "sourceVersionMarker");

  if (!Number.isInteger(member.ordinal) || member.ordinal < 0) {
    throw new SimulationInputError("INVALID_ORDINAL", "Member ordinal must be a non-negative integer.");
  }
  if (!RECOMMENDATIONS.has(member.baselineRecommendation)) {
    throw new SimulationInputError("INVALID_BASELINE", "Baseline recommendation is invalid.");
  }
  if (!member.applicantData || typeof member.applicantData !== "object" || Array.isArray(member.applicantData)) {
    throw new SimulationInputError("INVALID_APPLICANT_DATA", "Frozen applicant data must be an object.");
  }
  if (!candidate || !Array.isArray(candidate.rules)) {
    throw new SimulationInputError("INVALID_CANDIDATE", "Candidate policy snapshot is invalid.");
  }

  validateRules(candidate.rules);

  // Canonicalization rejects unsupported values and ensures the evaluator
  // receives a detached, immutable copy rather than a mutable source object.
  const frozenApplicant = createCanonicalSnapshot(member.applicantData).value;
  const frozenRules = createCanonicalSnapshot(candidate.rules).value as readonly SimulationRule[];

  const evaluatorRules: EvaluationRule[] = frozenRules.map((rule) => ({ ...rule }));
  const output = evaluateDecision(
    evaluatorRules,
    frozenApplicant as Record<string, unknown>
  );

  validateEvaluatorOutput(output, frozenRules);

  const rulesById = new Map(frozenRules.map((rule) => [rule.id, rule]));
  const ruleResults = output.ruleResults.map((result) => {
    const rule = rulesById.get(result.ruleId)!;
    return {
      candidateRuleId: rule.id,
      logicalRuleId: rule.logical_rule_id,
      ruleVersion: rule.version,
      ruleName: rule.name,
      ruleType: rule.rule_type,
      targetField: rule.target_field,
      operator: rule.operator,
      thresholdJson: rule.threshold_json,
      evidencePassage: rule.evidence_passage,
      status: result.status,
      observedValue: result.observedValue,
      explanation: result.explanation,
    };
  });

  return {
    recommendation: output.recommendation,
    escalationReasons: [...output.escalationReasons],
    recommendationChanged: output.recommendation !== member.baselineRecommendation,
    ruleResults,
    evaluatedAt,
    evaluatorContractVersion: SIMULATION_EVALUATOR_CONTRACT_VERSION,
  };
}
