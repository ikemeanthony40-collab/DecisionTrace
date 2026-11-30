import { describe, expect, it } from "vitest";
import { evaluateFrozenMember } from "../../src/simulations/simulation.evaluator.js";
import {
  createCanonicalSnapshot,
  verifyCanonicalSnapshot,
} from "../../src/simulations/simulation.snapshot.js";
import type {
  FrozenCandidatePolicy,
  FrozenSimulationMember,
  SimulationRule,
} from "../../src/simulations/simulation.contracts.js";

const rule: SimulationRule = {
  id: "candidate-rule-1",
  logical_rule_id: "minimum-age",
  version: 2,
  name: "Minimum age",
  rule_type: "numeric-threshold",
  target_field: "age",
  operator: ">=",
  threshold_json: "18",
  evidence_passage: "Applicants must be at least 18 years old.",
  status: "validated",
};

const member: FrozenSimulationMember = {
  sourceCaseId: "case-1",
  sourceDecisionId: "decision-1",
  ordinal: 0,
  applicantData: { age: 17 },
  baselineRecommendation: "APPROVED",
  baselinePolicyVersionId: "baseline-policy-1",
  sourceVersionMarker: "2026-01-01T00:00:00.000Z",
  inputHash: "fixture-input-hash",
  baselineHash: "fixture-baseline-hash",
};

const candidate: FrozenCandidatePolicy = {
  policyVersionId: "candidate-policy-2",
  rules: [rule],
};

describe("simulation evaluator adapter", () => {
  it("uses the existing evaluator and preserves candidate rule provenance", () => {
    const result = evaluateFrozenMember(member, candidate, "2026-01-02T00:00:00.000Z");

    expect(result.recommendation).toBe("DENIED");
    expect(result.recommendationChanged).toBe(true);
    expect(result.ruleResults).toHaveLength(1);
    expect(result.ruleResults[0]).toMatchObject({
      candidateRuleId: rule.id,
      logicalRuleId: rule.logical_rule_id,
      ruleVersion: rule.version,
      status: "FAIL",
      evidencePassage: rule.evidence_passage,
    });
  });

  it("preserves production evaluator semantics for rejected candidate rules", () => {
    const rejectedRule: SimulationRule = {
      ...rule,
      status: "rejected",
    };

    const result = evaluateFrozenMember(
      { ...member, applicantData: { age: 17 } },
      { ...candidate, rules: [rejectedRule] },
      "2026-01-02T00:00:00.000Z"
    );

    expect(result.recommendation).toBe("ESCALATED");
    expect(result.escalationReasons).toContain(
      'Rejected policy rule requires administrator resolution: Minimum age.'
    );
    expect(result.ruleResults).toHaveLength(1);
    expect(result.ruleResults[0]).toMatchObject({
      candidateRuleId: rejectedRule.id,
      status: "MISSING_INFO",
      observedValue: 17,
      explanation: 'Rule "Minimum age" was rejected during policy review and cannot be used for an automated decision.',
    });
  });
  it("does not mutate the frozen member or candidate", () => {
    const beforeMember = JSON.stringify(member);
    const beforeCandidate = JSON.stringify(candidate);

    evaluateFrozenMember(member, candidate);

    expect(JSON.stringify(member)).toBe(beforeMember);
    expect(JSON.stringify(candidate)).toBe(beforeCandidate);
  });

  it("rejects duplicate candidate rule identifiers", () => {
    expect(() => evaluateFrozenMember(member, {
      ...candidate,
      rules: [rule, { ...rule, logical_rule_id: "other-rule" }],
    })).toThrow(/Duplicate candidate rule id/);
  });

  it("rejects malformed frozen applicant values before evaluation", () => {
    expect(() => evaluateFrozenMember({
      ...member,
      applicantData: { age: Number.NaN },
    }, candidate)).toThrow(/Non-finite number/);
  });

  it("rejects an evaluator input with an invalid baseline recommendation", () => {
    expect(() => evaluateFrozenMember({
      ...member,
      baselineRecommendation: "PENDING" as never,
    }, candidate)).toThrow(/Baseline recommendation is invalid/);
  });
});

describe("canonical snapshot hashing", () => {
  it("produces stable hashes regardless of object key insertion order", () => {
    const a = createCanonicalSnapshot({ z: 1, nested: { b: 2, a: 1 } });
    const b = createCanonicalSnapshot({ nested: { a: 1, b: 2 }, z: 1 });

    expect(a.canonicalJson).toBe(b.canonicalJson);
    expect(a.sha256).toBe(b.sha256);
    expect(verifyCanonicalSnapshot(a)).toBe(true);
  });

  it("distinguishes an absent property from an explicit null", () => {
    const absent = createCanonicalSnapshot({ field: "value" });
    const explicitNull = createCanonicalSnapshot({ field: "value", optional: null });

    expect(absent.sha256).not.toBe(explicitNull.sha256);
  });

  it("rejects circular data", () => {
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;

    expect(() => createCanonicalSnapshot(cyclic)).toThrow(/Circular reference/);
  });
});
