import { describe, expect, it } from "vitest";
import {
  evaluateDecision,
  type EvaluationRule,
} from "../src/decisions/decision.service.js";

const baseRule: EvaluationRule = {
  id: "rule-1",
  logical_rule_id: "logical-rule-1",
  version: 1,
  name: "Minimum annual revenue",
  rule_type: "numeric-threshold",
  target_field: "annualRevenue",
  operator: ">=",
  threshold_json: "1000",
  evidence_passage: "Annual revenue must be at least 1000.",
  status: "validated",
};

describe("policy governance decision safeguards", () => {
  it("escalates a decision when a rule has been rejected", () => {
    const result = evaluateDecision(
      [{ ...baseRule, status: "rejected" }],
      { annualRevenue: 5000 },
    );

    expect(result.recommendation).toBe("ESCALATED");
    expect(result.ruleResults).toHaveLength(1);
    expect(result.ruleResults[0]).toMatchObject({
      ruleId: "rule-1",
      status: "MISSING_INFO",
      observedValue: 5000,
    });
    expect(result.ruleResults[0].explanation).toContain("was rejected");
    expect(result.escalationReasons).toContain(
      "Rejected policy rule requires administrator resolution: Minimum annual revenue.",
    );
  });

  it("does not allow an extracted rule to produce an automated approval", () => {
    const result = evaluateDecision(
      [{ ...baseRule, status: "extracted" }],
      { annualRevenue: 5000 },
    );

    expect(result.recommendation).toBe("ESCALATED");
    expect(result.escalationReasons).toContain(
      'Rule "Minimum annual revenue" has not been validated.',
    );
  });

  it("continues to evaluate a validated rule normally", () => {
    const result = evaluateDecision(
      [{ ...baseRule, status: "validated" }],
      { annualRevenue: 5000 },
    );

    expect(result.recommendation).toBe("APPROVED");
    expect(result.ruleResults[0].status).toBe("PASS");
    expect(result.escalationReasons).toEqual([]);
  });

  it("does not evaluate retired rules", () => {
    const result = evaluateDecision(
      [{ ...baseRule, status: "retired" }],
      { annualRevenue: 5000 },
    );

    expect(result.recommendation).toBe("ESCALATED");
    expect(result.ruleResults).toEqual([]);
    expect(result.escalationReasons).toContain(
      "No active policy rules are available.",
    );
  });

  it("escalates a mixed policy if any active rule has been rejected", () => {
    const secondRule: EvaluationRule = {
      ...baseRule,
      id: "rule-2",
      logical_rule_id: "logical-rule-2",
      name: "Minimum operating years",
      target_field: "operatingYears",
    };

    const result = evaluateDecision(
      [baseRule, { ...secondRule, status: "rejected" }],
      { annualRevenue: 5000, operatingYears: 8 },
    );

    expect(result.recommendation).toBe("ESCALATED");
    expect(result.ruleResults.map((rule) => rule.status)).toEqual([
      "PASS",
      "MISSING_INFO",
    ]);
  });
});
