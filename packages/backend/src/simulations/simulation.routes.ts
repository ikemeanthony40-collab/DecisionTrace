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

export const simulationRouter = Router();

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