import type {
  DecisionRecommendation,
  EvaluationRule,
  RuleResultStatus,
} from "../decisions/decision.service.js";

export const SIMULATION_INPUT_SCHEMA_VERSION = "1";
export const SIMULATION_EVALUATOR_CONTRACT_VERSION = "decision-evaluator-v1";

export type SimulationRule = EvaluationRule;

export interface FrozenApplicationInput {
  sourceCaseId: string;
  sourceDecisionId: string;
  applicantData: Record<string, unknown>;
  baselineRecommendation: DecisionRecommendation;
  baselinePolicyVersionId: string;
  sourceVersionMarker: string;
}

export interface FrozenCandidatePolicy {
  policyVersionId: string | null;
  rules: readonly SimulationRule[];
}

export interface FrozenSimulationMember extends FrozenApplicationInput {
  ordinal: number;
  inputHash: string;
  baselineHash: string;
}

export interface SimulationRuleOutcome {
  candidateRuleId: string;
  logicalRuleId: string;
  ruleVersion: number;
  ruleName: string;
  ruleType: SimulationRule["rule_type"];
  targetField: string;
  operator: string;
  thresholdJson: string | null;
  evidencePassage: string;
  status: RuleResultStatus;
  observedValue: unknown;
  explanation: string;
}

export interface SimulationEvaluation {
  recommendation: DecisionRecommendation;
  escalationReasons: string[];
  recommendationChanged: boolean;
  ruleResults: SimulationRuleOutcome[];
  evaluatedAt: string;
  evaluatorContractVersion: string;
}

export interface CanonicalSnapshot<T> {
  value: T;
  canonicalJson: string;
  sha256: string;
}

export class SimulationInputError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "SimulationInputError";
    this.code = code;
  }
}
