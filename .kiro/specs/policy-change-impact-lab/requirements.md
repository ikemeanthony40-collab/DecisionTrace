# Requirements: Policy Change Impact Lab

**Project:** ExecutionVerifier
**Feature:** Policy Change Impact Lab
**Status:** Draft for Kiro review
**Priority:** Flagship milestone

## 1. Purpose

Enable an authorised administrator to create an isolated draft policy version, replay eligible historical applications against that proposed version, compare simulated outcomes with original recorded decisions, inspect rules associated with changed outcomes, and explicitly approve or reject the proposal.

Simulation must never mutate historical decisions or activate a proposal as a side effect.

## 2. Existing capabilities and constraints

Extend the existing ExecutionVerifier architecture. Preserve PostgreSQL, policy ingestion and rule extraction, rule validation/rejection, the deterministic evaluator, APPROVED/DENIED/ESCALATED recommendations, PASS/FAIL/MISSING_INFO rule semantics, historical snapshots, authentication and roles, human review, audit events, decision inspection, existing routes and workflows, internal package names, and legacy modules.

Do not assume a policy-version or simulation subsystem is absent. Inspect the actual schema and code first.

## 3. Functional requirements

### REQ-01 — Isolated draft policy

An authorised administrator can create a draft proposal from an existing policy/version.

Acceptance:
- Proposal has a stable ID, source version reference, creator, timestamps and lifecycle status.
- Draft rule edits cannot mutate active policy rules.
- Source version is captured to detect stale proposals.
- Creation is audited.
- Existing decisions and snapshots remain unchanged.

### REQ-02 — Draft rule management

Administrators can add, edit, retire or remove draft rules according to lifecycle rules.

Acceptance:
- Draft changes are version-scoped.
- Rule identity/provenance is preserved where appropriate.
- Evidence and review status are visible.
- Unvalidated rules cannot silently qualify for activation.
- Existing rejected/extracted/validated/retired semantics remain intact.
- Mutations are authorised and audited.

### REQ-03 — Historical simulation

Administrators can run a simulation against eligible historical applications using a draft version.

Acceptance:
- Simulation is distinct from real application submission.
- It uses preserved historical applicant inputs and proposed rules.
- It uses the authoritative deterministic evaluator, or a pure evaluation boundary with identical semantics.
- It does not call the real case-submission workflow.
- It does not create ordinary cases, decisions, review actions or case-submission audit events.
- It does not update historical applicant, case, decision, snapshot or rule-result records.
- It records simulation ID, initiator, source/draft versions, evaluator identity/version where available, cohort and result counts, status and timestamps.
- Partial/failed runs are explicit and cannot masquerade as completed reports.
- Cohort eligibility, freezing, pagination/batch limits and retry/idempotency are defined.
- Identical frozen inputs, rules and evaluator version produce identical results.

### REQ-04 — Outcome comparison

For each application, compare original and simulated recommendations, policy versions, rule-level outcomes and escalation reasons.

Acceptance:
- Changed and unchanged outcomes are distinguishable.
- Rule comparison uses stable rule identities, not display names.
- Added, removed, materially changed and status-changed rules are identified.
- Simulated outcomes are clearly labelled and never overwrite original recommendations.
- Multiple contributing rules are shown without unsupported single-cause claims.

### REQ-05 — Aggregate impact report

Report:
- Evaluated, changed and unchanged application counts.
- Simulated APPROVED, DENIED and ESCALATED counts.
- Original-to-simulated transition matrix.
- Percentage affected.
- Rules associated with the largest number of changed outcomes.

All metrics derive from persisted simulation results. Empty cohorts, partial runs and zero denominators are handled explicitly. Never fabricate production metrics.

### REQ-06 — Rule-level impact

Administrators can inspect a selected rule's original/proposed definition, affected applications, original/simulated statuses, observed values, explanations and contribution to changed recommendations.

### REQ-07 — Approval, rejection and activation

Simulation never activates a proposal.

Activation requires:
- Completed eligible simulation.
- Explicit authorised administrator action.
- Required rule governance checks.
- Source-version freshness check.
- Atomic activation and audit event.

Stale proposals are blocked. Rejection records actor, timestamp and reason. A failed or incomplete simulation cannot satisfy activation requirements.

### REQ-08 — Decision lineage

Simulation results link to original applications and decisions. Original lineage remains immutable. Machine recommendation and human review action remain distinct.

### REQ-09 — Security

Enforce existing roles server-side on every endpoint. Enforce object-level access where organisational scoping exists. Never trust client-supplied actor IDs, statuses, source versions or metrics. Validate inputs and bound batch sizes.

### REQ-10 — Usability

Provide distinct draft, running, completed, failed, partial, stale, approved, rejected and active states. Explain that simulation does not affect real applications. Support drill-down from aggregate impact to individual result and original decision lineage.

## 4. Out of scope for this feature slice

Do not implement AI final approval, autonomous activation, historical decision rewriting, applicant readiness, appeals, continuous anomaly monitoring, cross-organisation analytics not already supported by the tenancy model, blockchain claims or unverified compliance/fairness certification.

## 5. Definition of done

An administrator can create and edit an isolated draft, run a safe historical replay, inspect individual and aggregate differences, understand rule-level contributions, and explicitly activate or reject the proposal. Tests prove simulation does not mutate original records or create real-submission side effects. Existing workflows remain functional.
