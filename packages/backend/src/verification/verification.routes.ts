
import { Router } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { pool } from "../db/postgres.js";
import {
  requireAuthentication,
  requireRole,
} from "../auth/auth.middleware.js";
import {
  getAvailableVerificationProviders,
  verifyOrganisation,
} from "./verification.service.js";

export const verificationRouter = Router();

const verificationSchema = z.object({
  decisionId: z.string().uuid(),
});

verificationRouter.get(
  "/providers",
  requireAuthentication,
  requireRole("reviewer", "administrator"),
  (_req, res) => {
    res.json({
      providers: getAvailableVerificationProviders(),
    });
  }
);

// Verify the organisation details saved with the original application.
verificationRouter.post(
  "/organisation",
  requireAuthentication,
  requireRole("reviewer", "administrator"),
  async (req, res, next) => {
    try {
      const parsed = verificationSchema.safeParse(req.body);

      if (!parsed.success) {
        res.status(400).json({
          error: "A valid decision ID is required.",
          details: parsed.error.issues,
        });
        return;
      }

      const decisionResult = await pool.query(
        `SELECT
           d.id AS decision_id,
           c.applicant_data_json
         FROM decisions d
         JOIN cases c ON c.id = d.case_id
         WHERE d.id = $1`,
        [parsed.data.decisionId]
      );

      const decision = decisionResult.rows[0] as
        | {
            decision_id: string;
            applicant_data_json: string;
          }
        | undefined;

      if (!decision) {
        res.status(404).json({
          error: "Decision not found.",
        });
        return;
      }

      const applicantData = JSON.parse(
        decision.applicant_data_json
      ) as Record<string, unknown>;

      if (applicantData.applicant_category === "individual") {
        res.status(409).json({
          error: "Organisation verification does not apply to individual applicants.",
        });
        return;
      }

      if (applicantData.organisation_registered !== "Yes") {
        res.status(409).json({
          error: "Only organisations marked as registered can be verified.",
        });
        return;
      }

      if (
        typeof applicantData.organisation_name !== "string" ||
        applicantData.organisation_name.trim().length < 2
      ) {
        res.status(400).json({
          error: "The saved application does not contain a valid organisation name.",
        });
        return;
      }

      if (
        typeof applicantData.country !== "string" ||
        !/^[A-Za-z]{2}$/.test(applicantData.country.trim())
      ) {
        res.status(400).json({
          error: "The saved application does not contain a valid two-letter country code.",
        });
        return;
      }

      const registrationNumber =
        typeof applicantData.organisation_registration_number === "string"
          ? applicantData.organisation_registration_number.trim()
          : "";

      const legalForm =
        typeof applicantData.legal_form === "string"
          ? applicantData.legal_form.trim()
          : "";

      // External provider calls happen before opening the database transaction.
      const verification = await verifyOrganisation({
        country: applicantData.country.trim().toUpperCase(),
        organisationName: applicantData.organisation_name.trim(),
        ...(registrationNumber ? { registrationNumber } : {}),
        ...(legalForm ? { legalForm } : {}),
      });

      const reviewerId = req.user!.id;
      const recordId = randomUUID();
      const auditId = randomUUID();
      const checkedAt = verification.checkedAt || new Date().toISOString();

      const matchedRecordJson = verification.matchedRecord
        ? JSON.stringify(verification.matchedRecord)
        : null;

      const client = await pool.connect();
      let transactionStarted = false;

      try {
        await client.query("BEGIN");
        transactionStarted = true;

        await client.query(
          `INSERT INTO organisation_verification_records (
             id,
             decision_id,
             reviewer_id,
             provider,
             country,
             organisation_name,
             registration_number,
             legal_form,
             status,
             checked_at,
             evidence_summary,
             reason,
             matched_record_json,
             created_at
           ) VALUES (
             $1, $2, $3, $4, $5, $6, $7,
             $8, $9, $10, $11, $12, $13, $14
           )`,
          [
            recordId,
            decision.decision_id,
            reviewerId,
            verification.provider,
            verification.country,
            verification.organisationName,
            verification.registrationNumber ?? null,
            legalForm || null,
            verification.status,
            checkedAt,
            verification.evidenceSummary,
            verification.reason ?? null,
            matchedRecordJson,
            checkedAt,
          ]
        );

        await client.query(
          `INSERT INTO audit_events (
             id,
             event_type,
             actor_id,
             summary,
             details_json,
             created_at
           ) VALUES ($1, $2, $3, $4, $5, $6)`,
          [
            auditId,
            "organisation-verification",
            reviewerId,
            `Organisation verification ${verification.status} for decision ${decision.decision_id}.`,
            JSON.stringify({
              decisionId: decision.decision_id,
              verificationRecordId: recordId,
              provider: verification.provider,
              country: verification.country,
              status: verification.status,
            }),
            checkedAt,
          ]
        );

        await client.query("COMMIT");
        transactionStarted = false;
      } catch (error) {
        if (transactionStarted) {
          await client.query("ROLLBACK");
        }
        throw error;
      } finally {
        client.release();
      }

      res.status(201).json({
        verification: {
          id: recordId,
          decisionId: decision.decision_id,
          ...verification,
          checkedAt,
        },
      });
    } catch (error) {
      next(error);
    }
  }
);

// Retrieve all verification attempts for a decision.
verificationRouter.get(
  "/organisation/:decisionId/history",
  requireAuthentication,
  requireRole("reviewer", "administrator"),
  async (req, res, next) => {
    try {
      const decisionId = z.string().uuid().safeParse(
        req.params.decisionId
      );

      if (!decisionId.success) {
        res.status(400).json({
          error: "A valid decision ID is required.",
        });
        return;
      }

      const result = await pool.query(
        `SELECT
           v.id,
           v.decision_id,
           v.reviewer_id,
           u.username AS reviewer_username,
           v.provider,
           v.country,
           v.organisation_name,
           v.registration_number,
           v.legal_form,
           v.status,
           v.checked_at,
           v.evidence_summary,
           v.reason,
           v.matched_record_json,
           v.created_at
         FROM organisation_verification_records v
         JOIN users u ON u.id = v.reviewer_id
         WHERE v.decision_id = $1
         ORDER BY v.checked_at DESC, v.created_at DESC`,
        [decisionId.data]
      );

      res.json({
        history: result.rows.map((row) => ({
          ...row,
          matchedRecord: row.matched_record_json
            ? JSON.parse(row.matched_record_json)
            : null,
          matched_record_json: undefined,
        })),
        count: result.rows.length,
      });
    } catch (error) {
      next(error);
    }
  }
);
