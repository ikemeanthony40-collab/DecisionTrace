import { randomUUID } from "node:crypto";
import { pool } from "../db/postgres.js";
import {
  SIMULATION_EVALUATOR_CONTRACT_VERSION,
  SIMULATION_INPUT_SCHEMA_VERSION,
  type FrozenApplicationInput,
  type FrozenCandidatePolicy,
} from "./simulation.contracts.js";
import { createCanonicalSnapshot } from "./simulation.snapshot.js";

type RunStatus = "QUEUED" | "RUNNING" | "COMPLETED" | "PARTIAL" | "FAILED";
type JsonRow = Record<string, unknown>;

export interface CreateSimulationRunInput {
  createdBy: string;
  requestKey: string;
  sourceCaseIds: string[];
  cohortDefinition: Record<string, unknown>;
  candidatePolicy: FrozenCandidatePolicy;
}

export interface CreateSimulationRunResult {
  runId: string;
  status: RunStatus;
  created: boolean;
}

function parseObject(value: unknown, label: string): Record<string, unknown> {
  let parsed = value;
  if (typeof parsed === "string") {
    try {
      parsed = JSON.parse(parsed) as unknown;
    } catch {
      throw new Error(`${label} contains invalid JSON.`);
    }
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`${label} must be a JSON object.`);
  }
  return parsed as Record<string, unknown>;
}

function pick(row: JsonRow, ...keys: string[]): unknown {
  for (const key of keys) {
    if (row[key] !== undefined && row[key] !== null) return row[key];
  }
  return undefined;
}

function requiredString(value: unknown, label: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`${label} is missing or invalid.`);
  }
  return value;
}

function asRecommendation(value: unknown): "APPROVED" | "DENIED" | "ESCALATED" {
  if (value === "APPROVED" || value === "DENIED" || value === "ESCALATED") return value;
  throw new Error("A source decision has no supported baseline recommendation.");
}

/**
 * Transaction A. Freezes the candidate policy, source application data, baseline
 * decision evidence and cohort manifest. Production records are SELECT-only;
 * writes are restricted to the three simulation-owned tables.
 */
export async function createSimulationRun(
  input: CreateSimulationRunInput,
): Promise<CreateSimulationRunResult> {
  if (!input.createdBy || !input.requestKey) {
    throw new Error("createdBy and requestKey are required.");
  }
  if (!Array.isArray(input.sourceCaseIds) || input.sourceCaseIds.length === 0) {
    throw new Error("A simulation cohort cannot be empty.");
  }
  if (new Set(input.sourceCaseIds).size !== input.sourceCaseIds.length) {
    throw new Error("A simulation cohort cannot contain duplicate case IDs.");
  }
  if (!input.candidatePolicy || !Array.isArray(input.candidatePolicy.rules)) {
    throw new Error("A candidate policy with a rules array is required.");
  }

  const requestSnapshot = createCanonicalSnapshot({
    sourceCaseIds: input.sourceCaseIds,
    cohortDefinition: input.cohortDefinition,
    candidatePolicy: input.candidatePolicy,
  });
  const candidateSnapshot = createCanonicalSnapshot(input.candidatePolicy);
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))",
      [input.createdBy, input.requestKey],
    );

    const existing = await client.query<{
      id: string;
      status: RunStatus;
      request_hash: string;
    }>(
      `SELECT id, status, request_hash
         FROM simulation_runs
        WHERE created_by = $1 AND request_key = $2
        FOR UPDATE`,
      [input.createdBy, input.requestKey],
    );

    if (existing.rowCount && existing.rows[0]) {
      const prior = existing.rows[0];
      if (prior.request_hash !== requestSnapshot.sha256) {
        throw new Error("Idempotency conflict: this request key was already used with different input.");
      }
      await client.query("COMMIT");
      return { runId: prior.id, status: prior.status, created: false };
    }

    const members: Array<{
      id: string;
      ordinal: number;
      sourceCaseId: string;
      sourceDecisionId: string;
      baselinePolicyVersionId: string;
      baselineRecommendation: "APPROVED" | "DENIED" | "ESCALATED";
      applicantData: Record<string, unknown>;
      baselinePolicySnapshot: JsonRow[];
      baselineResultsSnapshot: JsonRow[];
      sourceVersionMarker: string;
      inputHash: string;
      baselineHash: string;
    }> = [];

    for (let index = 0; index < input.sourceCaseIds.length; index += 1) {
      const sourceCaseId = input.sourceCaseIds[index]!;
      const caseResult = await client.query<{ source_row: JsonRow }>(
        `SELECT to_jsonb(c) AS source_row
           FROM cases c
          WHERE c.id::text = $1
          FOR SHARE`,
        [sourceCaseId],
      );
      const caseRow = caseResult.rows[0]?.source_row;
      if (!caseRow) throw new Error(`Source case ${sourceCaseId} does not exist.`);

      const applicantData = parseObject(
        pick(caseRow, "applicant_data_json", "applicantData", "applicant_data"),
        `Applicant data for case ${sourceCaseId}`,
      );

      const decisionResult = await client.query<{ source_row: JsonRow }>(
        `SELECT to_jsonb(d) AS source_row
           FROM decisions d
          WHERE d.case_id::text = $1
          ORDER BY d.created_at DESC, d.id DESC
          LIMIT 1
          FOR SHARE`,
        [sourceCaseId],
      );
      const decisionRow = decisionResult.rows[0]?.source_row;
      if (!decisionRow) {
        throw new Error(`Source case ${sourceCaseId} has no baseline decision; no run was created.`);
      }

      const sourceDecisionId = requiredString(pick(decisionRow, "id"), "Source decision ID");
      const baselineRecommendation = asRecommendation(
        pick(decisionRow, "recommendation", "decision", "outcome"),
      );
      const baselinePolicyVersionId = requiredString(
        pick(decisionRow, "policy_version_id", "policyVersionId", "policy_version_id"),
        "Baseline policy version ID",
      );

      const policyResult = await client.query<{ source_row: JsonRow }>(
        `SELECT to_jsonb(s) AS source_row
           FROM decision_rule_snapshots s
          WHERE s.decision_id::text = $1
          ORDER BY s.id
          FOR SHARE`,
        [sourceDecisionId],
      );
      const ruleResult = await client.query<{ source_row: JsonRow }>(
        `SELECT to_jsonb(r) AS source_row
           FROM rule_results r
          WHERE r.decision_id::text = $1
          ORDER BY r.id
          FOR SHARE`,
        [sourceDecisionId],
      );

      const baselinePolicySnapshot = policyResult.rows.map((row) => row.source_row);
      const baselineResultsSnapshot = ruleResult.rows.map((row) => row.source_row);
      const sourceVersionMarker = String(
        pick(caseRow, "updated_at", "version", "created_at") ?? "unversioned",
      );
      const frozenInput: FrozenApplicationInput = {
        sourceCaseId,
        sourceDecisionId,
        applicantData,
        baselineRecommendation,
        baselinePolicyVersionId,
        sourceVersionMarker,
      };
      const inputHash = createCanonicalSnapshot(frozenInput).sha256;
      const baselineHash = createCanonicalSnapshot({
        baselineRecommendation,
        baselinePolicyVersionId,
        baselinePolicySnapshot,
        baselineResultsSnapshot,
      }).sha256;

      members.push({
        id: randomUUID(),
        ordinal: index + 1,
        sourceCaseId,
        sourceDecisionId,
        baselinePolicyVersionId,
        baselineRecommendation,
        applicantData,
        baselinePolicySnapshot,
        baselineResultsSnapshot,
        sourceVersionMarker,
        inputHash,
        baselineHash,
      });
    }

    const manifestSnapshot = createCanonicalSnapshot({
      requestHash: requestSnapshot.sha256,
      candidateHash: candidateSnapshot.sha256,
      members: members.map((member) => ({
        ordinal: member.ordinal,
        sourceCaseId: member.sourceCaseId,
        sourceDecisionId: member.sourceDecisionId,
        inputHash: member.inputHash,
        baselineHash: member.baselineHash,
      })),
    });
    const runId = randomUUID();

    await client.query(
      `INSERT INTO simulation_runs (
         id, created_by, status, request_key, request_hash,
         cohort_definition_json, cohort_count,
         candidate_policy_snapshot_json, candidate_hash, manifest_hash,
         evaluator_version, input_schema_version,
         execution_attempt, created_at, updated_at
       ) VALUES (
         $1, $2, 'QUEUED', $3, $4,
         $5::jsonb, $6,
         $7::jsonb, $8, $9,
         $10, $11,
         0, NOW(), NOW()
       )`,
      [
        runId,
        input.createdBy,
        input.requestKey,
        requestSnapshot.sha256,
        JSON.stringify(input.cohortDefinition),
        members.length,
        candidateSnapshot.canonicalJson,
        candidateSnapshot.sha256,
        manifestSnapshot.sha256,
        SIMULATION_EVALUATOR_CONTRACT_VERSION,
        SIMULATION_INPUT_SCHEMA_VERSION,
      ],
    );

    for (const member of members) {
      await client.query(
        `INSERT INTO simulation_cohort_members (
           id, simulation_run_id, ordinal, source_case_id, source_decision_id,
           baseline_policy_version_id, baseline_recommendation,
           applicant_data_snapshot_json, baseline_results_snapshot_json,
           baseline_policy_snapshot_json, input_hash, baseline_hash,
           source_version_marker, member_status
         ) VALUES (
           $1, $2, $3, $4, $5, $6,
           $7, $8::jsonb, $9::jsonb,
           $10::jsonb, $11, $12, $13, 'PENDING'
         )`,
        [
          member.id,
          runId,
          member.ordinal,
          member.sourceCaseId,
          member.sourceDecisionId,
          member.baselinePolicyVersionId,
          member.baselineRecommendation,
          JSON.stringify(member.applicantData),
          JSON.stringify(member.baselineResultsSnapshot),
          JSON.stringify(member.baselinePolicySnapshot),
          member.inputHash,
          member.baselineHash,
          member.sourceVersionMarker,
        ],
      );
    }

    await client.query(
      `INSERT INTO simulation_audit_events (
         id, simulation_run_id, actor_id, actor_type, event_type, summary, details_json
       )
       VALUES
         ($1, $2, $3, 'USER', 'SIMULATION_REQUESTED', $4, $5::jsonb),
         ($6, $2, $3, 'USER', 'COHORT_FROZEN', $7, $8::jsonb)`,
      [
        randomUUID(),
        runId,
        input.createdBy,
        "Simulation requested",
        JSON.stringify({ requestKey: input.requestKey, cohortCount: members.length }),
        randomUUID(),
        "Simulation cohort frozen",
        JSON.stringify({ manifestHash: manifestSnapshot.sha256 }),
      ],
    );

    await client.query("COMMIT");
    return { runId, status: "QUEUED", created: true };
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // Keep the original failure as the surfaced error.
    }
    throw error;
  } finally {
    client.release();
  }
}
