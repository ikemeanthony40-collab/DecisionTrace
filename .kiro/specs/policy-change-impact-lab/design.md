# Design: Policy Change Impact Lab

**Status:** Draft for architecture validation. This document is a design proposal, not an assertion about the current schema.

## 1. Design goals

- Isolate proposed policy versions from active policy data.
- Reuse the deterministic evaluator without duplicating semantics.
- Replay historical applications without real submission side effects.
- Persist frozen, inspectable simulation inputs and outputs.
- Make activation explicit, authorised, stale-safe and auditable.
- Extend existing patterns rather than introduce a parallel architecture.

## 2. Mandatory repository discovery

Before finalising this design, inspect:
- `packages/backend/src/decisions/decision.service.ts`
- `packages/backend/src/decisions/decision.repository.ts`
- Policy routes, services and repositories under `packages/backend/src/policies/`
- Existing decision routes and inspection endpoint
- PostgreSQL schema and migrations
- Policy rule and decision snapshot types
- Authentication middleware and role enforcement
- Audit-event conventions
- Frontend navigation, administrator history and decision inspection
- Existing tests and test-database identity guard

Record actual findings. Do not infer table names, route shapes or response contracts from this proposal.

## 3. Conceptual data model

Names below are conceptual. Reuse existing entities where possible.

### Policy proposal
Potential attributes: ID, policy family/reference, source version ID, proposed version label/number, lifecycle status, creator, timestamps, approval/rejection metadata and reason.

### Proposed rules
Use existing rule semantics and preserve stable/logical identity, version, type, target, operator, threshold, evidence, governance status and accountability metadata. Proposed edits must not mutate active rules.

### Simulation run
Potential attributes: ID, proposal ID, source/proposed version IDs, initiator, status, evaluator identity/version, frozen cohort metadata, counts, start/completion timestamps and safe failure summary.

### Simulation application result
Potential attributes: simulation ID, case ID, original decision ID, original and simulated recommendations, changed flag, version references, simulated escalation reasons and timestamp.

### Simulation rule result
Potential attributes: simulation result ID, rule/logical IDs, rule version/name/status, result, observed value and explanation. Preserve enough information to inspect the run even if the proposal is later edited or archived.

## 4. Historical replay architecture

### 4.1 Separate simulation from submission

Do not call `submitCase()` from simulation if it persists cases, decisions, snapshots, rule results or ordinary audit events.

Identify the pure evaluation boundary. If evaluation is coupled to persistence, add characterization tests and extract the smallest pure function while preserving behavior.

Simulation flow:
1. Freeze eligible historical applicant inputs and source decision references.
2. Load frozen proposal rules.
3. Invoke deterministic evaluation.
4. Construct simulation-only results.
5. Persist only simulation entities.
6. Never write ordinary case/decision/review-action records.

### 4.2 Cohort definition

Resolve and document eligibility: completed decisions, withdrawn/deleted/incomplete records, demo/test records, missing original decisions and concurrent changes.

Freeze cohort membership at run start. Decide whether applicant inputs are copied into protected simulation snapshots or referenced through immutable records. Minimise sensitive data.

### 4.3 Determinism and failure

Record evaluator identity/version. Same frozen inputs, rules and evaluator version must produce identical results.

Represent queued/running/completed/failed/partial/cancelled states only as supported by the execution model. Define retry/idempotency. Do not present partial results as complete. Avoid sensitive data in logs.

## 5. Outcome and rule comparison

Recommendation transitions:

| Original | Simulated | Classification |
|---|---|---|
| APPROVED | APPROVED | Unchanged |
| APPROVED | DENIED | Changed |
| APPROVED | ESCALATED | Changed |
| DENIED | APPROVED | Changed |
| DENIED | DENIED | Unchanged |
| DENIED | ESCALATED | Changed |
| ESCALATED | APPROVED | Changed |
| ESCALATED | DENIED | Changed |
| ESCALATED | ESCALATED | Unchanged |

Rule comparison must identify unchanged, modified, added, removed/retired and governance-status-changed rules. Match by stable/logical IDs, never display names alone. Where multiple rules contribute, show all relevant results rather than asserting a single cause.

## 6. Impact calculations

Compute from persisted simulation results:
- evaluated count
- changed and unchanged counts
- simulated recommendation counts
- original-to-simulated transition counts
- affected percentage
- rules associated with most changed outcomes

Define the zero-cohort convention. Clearly label partial runs; do not silently combine incomplete results with completed-run totals.

## 7. API concepts

Adapt to existing route conventions and avoid conflicts:
- `POST /api/policies/:policyId/proposals`
- `GET /api/policies/:policyId/proposals`
- `GET /api/policy-proposals/:proposalId`
- `PATCH /api/policy-proposals/:proposalId`
- `POST /api/policy-proposals/:proposalId/rules`
- `PATCH /api/policy-proposals/:proposalId/rules/:ruleId`
- `POST /api/policy-proposals/:proposalId/simulations`
- `GET /api/policy-simulations/:simulationId`
- `GET /api/policy-simulations/:simulationId/results`
- `GET /api/policy-simulations/:simulationId/impact`
- `GET /api/policy-simulations/:simulationId/rules/:ruleId`
- Approval/rejection/activation endpoints following existing conventions.

These are proposals, not final commitments. Enforce auth and object-level access server-side. Do not trust client-supplied counts, actor IDs, statuses or source versions.

## 8. Activation and concurrency

Activation is separate from simulation. In one transaction:
1. Lock or safely verify policy/version state.
2. Confirm proposal eligibility and completed required simulation.
3. Confirm required rules satisfy governance.
4. Confirm source version is still current.
5. Activate using the existing active-policy mechanism.
6. Persist activation audit event.
7. Commit.

Rollback everything if any invariant fails. Do not introduce a competing active-policy mechanism.

## 9. Frontend design

Extend existing administrator navigation and styles.

### Proposal list
Policy, source version, proposal version, lifecycle, latest simulation and permitted actions.

### Proposal workspace
Source summary, proposed rules, evidence, governance status, editing and simulation controls. Prominent draft/not-active notice.

### Simulation launch
Cohort explanation, count if available, explicit warning that no real decisions will be changed, duplicate-run protection.

### Simulation report
Aggregate metrics, transition matrix, changed/unchanged filters, rule impact ranking and drill-through.

### Individual result
Original decision, simulated recommendation, rule comparison, escalation reasons, explicit simulation label and link to original Decision DNA.

### Activation review
Simulation eligibility, unresolved governance issues, source freshness, explicit confirmation and rejection reason.

Implement loading, empty, partial and error states. Do not redesign unrelated screens.

## 10. Security and operational safeguards

- Administrator-only mutation and activation.
- Object-level authorization on every proposal/simulation resource.
- Never trust client actor IDs or statuses.
- Avoid logging applicant data or credentials.
- Bound cohort size and paginate results.
- Define safe duplicate-run/idempotency behavior.
- Preserve audit history and historical data.
- Integration tests must positively verify `decisiontrace_test`.
- Never run migrations/seeds against production or recovery DBs.
- Obtain explicit approval before database writes or migrations.

## 11. Testing strategy

### Unit
Transition matrix, changed classification, metrics, stable rule matching, lifecycle transitions, stale source detection and activation eligibility.

### Service
Draft isolation, deterministic replay, rejected-rule escalation, no submission persistence, retry idempotency and incomplete-run handling.

### Integration
Authorization, proposal lifecycle, simulation persistence, historical immutability, report accuracy, stale activation, atomic activation/audit and object-level access.

### Regression
Preserve existing application submission, reviewer workflow, policy validation/rejection and decision inspection.

## 12. Questions Kiro must resolve from repository evidence

1. Does policy schema already support versions?
2. Are rules attached to policy IDs, version IDs or both?
3. Are historical applicant inputs replayable?
4. Are snapshots sufficient to reproduce original evaluator inputs?
5. Can evaluator run without repository writes?
6. What is the active-policy selection mechanism?
7. Does the app have organisation/tenant boundaries?
8. What are the audit schema and event conventions?
9. Which frontend components should be extended?
10. What are the migration and rollback conventions?

Do not implement until these are answered in architecture findings.
