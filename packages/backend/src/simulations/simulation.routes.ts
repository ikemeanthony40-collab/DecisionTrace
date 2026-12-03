import { Router } from "express";
import { z } from "zod";
import {
  requireAuthentication,
  requireRole,
} from "../auth/auth.middleware.js";
import { createSimulationRun } from "./simulation.repository.js";
import {
  getSimulationRun,
  listSimulationRuns,
  listSimulationRunAudit,
  listSimulationRunMembers,
} from "./simulation.read.repository.js";
import type { FrozenCandidatePolicy } from "./simulation.contracts.js";
import {
  evaluateDecision,
  type EvaluationRule,
} from "../decisions/decision.service.js";

const ruleSchema = z.object({
  id: z.string().min(1),
  logical_rule_id: z.string().min(1),
  version: z.number().int().positive(),
  name: z.string().min(1),
  rule_type: z.enum([
    "required-field",
    "numeric-threshold",
    "date-condition",
  ]),
  target_field: z.string().min(1),
  operator: z.string().min(1),
  threshold_json: z.string().nullable(),
  evidence_passage: z.string().min(1),
  status: z.enum(["extracted", "validated", "rejected", "retired"]),
}).strict();

const createSimulationSchema = z.object({
  sourceCaseIds: z.array(z.string().min(1)).min(1),
  cohortDefinition: z.record(z.string(), z.unknown()),
  candidatePolicy: z.object({
    policyVersionId: z.string().nullable(),
    rules: z.array(ruleSchema),
  }).strict(),
}).strict().superRefine((value, context) => {
  if (new Set(value.sourceCaseIds).size !== value.sourceCaseIds.length) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["sourceCaseIds"],
      message: "Duplicate source case IDs are not permitted.",
    });
  }

  const ruleIds = value.candidatePolicy.rules.map((rule) => rule.id);
  if (new Set(ruleIds).size !== ruleIds.length) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["candidatePolicy", "rules"],
      message: "Duplicate candidate rule IDs are not permitted.",
    });
  }
});

// ---------------------------------------------------------------------------
// Independent test-rule validation schemas
//
// Operators matched exactly to the evaluator's implementation:
//   required-field    → "required" | "exists" | "=" | "!="
//   numeric-threshold → ">=" | "<=" | ">" | "<"
//   date-condition    → ">=" | "<=" | ">" | "<"
// ---------------------------------------------------------------------------

const REQUIRED_FIELD_OPS = ["required", "exists", "=", "!="] as const;
const COMPARISON_OPS = [">=", "<=", ">", "<"] as const;

const testRuleItemSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    rule_type: z.enum([
      "required-field",
      "numeric-threshold",
      "date-condition",
    ]),
    target_field: z.string().min(1),
    operator: z.string().min(1),
    threshold_json: z.string().nullable(),
  })
  .strict()
  .superRefine((rule, ctx) => {
    if (rule.rule_type === "required-field") {
      if (!(REQUIRED_FIELD_OPS as readonly string[]).includes(rule.operator)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["operator"],
          message: `Operator "${rule.operator}" is not supported for rule type "required-field". Supported: ${REQUIRED_FIELD_OPS.join(", ")}.`,
        });
      }
    } else {
      if (!(COMPARISON_OPS as readonly string[]).includes(rule.operator)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["operator"],
          message: `Operator "${rule.operator}" is not supported for rule type "${rule.rule_type}". Supported: ${COMPARISON_OPS.join(", ")}.`,
        });
      }
    }
  });

const testRuleBodySchema = z
  .object({
    applicantData: z.record(z.string(), z.unknown()),
    rules: z.array(testRuleItemSchema).min(1),
  })
  .strict()
  .superRefine((value, ctx) => {
    const ids = value.rules.map((r) => r.id);
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["rules"],
        message: "Duplicate rule IDs are not permitted.",
      });
    }
  });

export const simulationRouter = Router();

// ---------------------------------------------------------------------------
// POST /test-rule — stateless independent judge evaluation
//
// Accepts judge-supplied applicantData and configurable rules.
// Forces every rule to status "validated". Never writes to the database,
// creates simulation runs, or invokes workers.
// ---------------------------------------------------------------------------

simulationRouter.post(
  "/test-rule",
  requireAuthentication,
  requireRole("administrator"),
  (req, res, next) => {
    try {
      const parsed = testRuleBodySchema.safeParse(req.body);

      if (!parsed.success) {
        res.status(400).json({
          error: "Invalid test-rule request.",
          details: parsed.error.issues.map((issue) => ({
            path: issue.path.join("."),
            message: issue.message,
          })),
        });
        return;
      }

      // Build EvaluationRule objects using only the fields defined by the
      // interface. status is always "validated" — the client cannot supply it.
      const evaluationRules: EvaluationRule[] = parsed.data.rules.map(
        (rule) => ({
          id: rule.id,
          logical_rule_id: rule.id,
          version: 1,
          name: rule.name,
          rule_type: rule.rule_type,
          target_field: rule.target_field,
          operator: rule.operator,
          threshold_json: rule.threshold_json,
          evidence_passage: "",
          status: "validated" as const,
        })
      );

      const result = evaluateDecision(
        evaluationRules,
        parsed.data.applicantData
      );

      res.status(200).json({
        recommendation: result.recommendation,
        escalationReasons: result.escalationReasons,
        ruleResults: result.ruleResults,
      });
    } catch (error) {
      next(error);
    }
  }
);

simulationRouter.post(
  "/",
  requireAuthentication,
  requireRole("administrator"),
  async (req, res, next) => {
    try {
      const requestKey = req.get("Idempotency-Key")?.trim();

      if (!requestKey) {
        res.status(400).json({
          error: "The Idempotency-Key header is required.",
        });
        return;
      }

      const parsed = createSimulationSchema.safeParse(req.body);

      if (!parsed.success) {
        res.status(400).json({
          error: "Invalid simulation request.",
          details: parsed.error.issues.map((issue) => ({
            path: issue.path.join("."),
            message: issue.message,
          })),
        });
        return;
      }

      const candidatePolicy: FrozenCandidatePolicy = {
        policyVersionId: parsed.data.candidatePolicy.policyVersionId,
        rules: parsed.data.candidatePolicy.rules,
      };

      const result = await createSimulationRun({
        createdBy: req.user!.id,
        requestKey,
        sourceCaseIds: parsed.data.sourceCaseIds,
        cohortDefinition: parsed.data.cohortDefinition,
        candidatePolicy,
      });

      res.status(result.created ? 202 : 200).json({
        runId: result.runId,
        status: result.status,
        created: result.created,
      });
    } catch (error) {
      next(error);
    }
  }
);

simulationRouter.get(
  "/",
  requireAuthentication,
  requireRole("administrator"),
  async (_req, res, next) => {
    try {
      const runs = await listSimulationRuns();
      res.status(200).json({ runs });
    } catch (error) {
      next(error);
    }
  }
);

simulationRouter.get(
  "/:runId",
  requireAuthentication,
  requireRole("administrator"),
  async (req, res, next) => {
    try {
      const parsed = z.string().min(1).safeParse(req.params.runId);

      if (!parsed.success) {
        res.status(400).json({ error: "Invalid simulation run ID." });
        return;
      }

      const run = await getSimulationRun(parsed.data);

      if (!run) {
        res.status(404).json({ error: "Simulation run not found." });
        return;
      }

      res.status(200).json({ run });
    } catch (error) {
      next(error);
    }
  }
);

simulationRouter.get(
  "/:runId/members",
  requireAuthentication,
  requireRole("administrator"),
  async (req, res, next) => {
    try {
      const parsed = z.string().min(1).safeParse(req.params.runId);

      if (!parsed.success) {
        res.status(400).json({ error: "Invalid simulation run ID." });
        return;
      }

      const run = await getSimulationRun(parsed.data);

      if (!run) {
        res.status(404).json({ error: "Simulation run not found." });
        return;
      }

      const members = await listSimulationRunMembers(parsed.data);
      res.status(200).json({ runId: parsed.data, members });
    } catch (error) {
      next(error);
    }
  }
);

simulationRouter.get(
  "/:runId/audit",
  requireAuthentication,
  requireRole("administrator"),
  async (req, res, next) => {
    try {
      const parsed = z.string().min(1).safeParse(req.params.runId);

      if (!parsed.success) {
        res.status(400).json({ error: "Invalid simulation run ID." });
        return;
      }

      const run = await getSimulationRun(parsed.data);

      if (!run) {
        res.status(404).json({ error: "Simulation run not found." });
        return;
      }

      const events = await listSimulationRunAudit(parsed.data);
      res.status(200).json({ runId: parsed.data, events });
    } catch (error) {
      next(error);
    }
  }
);