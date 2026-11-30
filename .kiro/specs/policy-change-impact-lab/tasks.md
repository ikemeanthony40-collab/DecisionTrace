# Tasks: Policy Change Impact Lab

**Status:** Draft. Architecture discovery and owner approval gate implementation.

## Task 0 — Architecture discovery and baseline
- [ ] Read existing `.kiro` steering and specs.
- [ ] Inspect policy, rule, decision, case, snapshot and audit schemas.
- [ ] Trace policy ingestion and governance.
- [ ] Trace evaluation and persistence boundaries.
- [ ] Identify pure evaluation boundary or smallest safe extraction.
- [ ] Trace admin authorization and active-policy selection.
- [ ] Inspect frontend navigation and decision inspection.
- [ ] Identify test DB guard and migration conventions.
- [ ] Record reusable files, services, repositories, routes and tests.
- [ ] Record baseline commands/results provided by developer.

**Exit:** All design questions answered from repository evidence. No source/database changes.

## Task 1 — Data model and lifecycle
- [ ] Define proposal lifecycle and legal transitions.
- [ ] Define source-version relationship.
- [ ] Define isolated proposed-rule storage.
- [ ] Define simulation lifecycle.
- [ ] Define frozen cohort semantics.
- [ ] Define application/rule result persistence.
- [ ] Define retention and privacy minimisation.
- [ ] Define activation concurrency.
- [ ] Document exact schema changes and rollback plan.

**Exit:** Reviewed design and explicit approval before migration creation/execution.

## Task 2 — Pure simulation evaluation boundary
- [ ] Add characterization tests for existing evaluator.
- [ ] Identify/extract pure evaluation logic without semantic change.
- [ ] Ensure simulation never calls real submission persistence.
- [ ] Preserve rejected/extracted/validated/retired semantics.
- [ ] Add deterministic replay tests.

**Exit:** Evaluation runs from supplied applicant data and proposed rules without ordinary case/decision writes.

## Task 3 — Proposal service and persistence
- [ ] Implement proposal creation from source version.
- [ ] Implement proposal listing/retrieval.
- [ ] Implement isolated draft rule editing.
- [ ] Enforce lifecycle transitions.
- [ ] Add server-side admin authorization.
- [ ] Add proposal audit events.
- [ ] Prove active policy and rules remain unchanged.

**Exit:** Draft management is isolated.

## Task 4 — Simulation execution and persistence
- [ ] Freeze eligible historical cohort.
- [ ] Record source/proposed version IDs.
- [ ] Run deterministic evaluation.
- [ ] Persist simulation-only application results.
- [ ] Persist simulation-only rule results.
- [ ] Record status, counts, timestamps and evaluator identity.
- [ ] Implement bounded batches and failure/partial semantics.
- [ ] Implement retry/idempotency.
- [ ] Prove no ordinary submission, decision, review-action or historical snapshot writes occur.

**Exit:** Simulation is inspectable and does not mutate original records.

## Task 5 — Comparison and impact reporting
- [ ] Implement recommendation transition classification.
- [ ] Implement stable rule identity comparison.
- [ ] Identify added, removed, modified and status-changed rules.
- [ ] Calculate aggregate counts and percentages.
- [ ] Calculate transition matrix.
- [ ] Rank rules by affected outcomes.
- [ ] Handle empty, partial and failed runs.
- [ ] Add unit/service tests.

**Exit:** Aggregates reconcile with persisted individual results.

## Task 6 — Simulation API
- [ ] Add proposal endpoints using existing conventions.
- [ ] Add simulation launch/status/results endpoints.
- [ ] Add impact and rule-impact endpoints.
- [ ] Add pagination and input validation.
- [ ] Enforce administrator and object-level authorization.
- [ ] Add API integration and audit tests.

**Exit:** Secure API supports draft-to-report workflow.

## Task 7 — Impact Lab frontend
- [ ] Add proposal list.
- [ ] Add proposal workspace and draft rule editing.
- [ ] Add simulation launch confirmation and warning.
- [ ] Add run status/progress appropriate to execution model.
- [ ] Add aggregate report and transition matrix.
- [ ] Add changed/unchanged filters.
- [ ] Add rule-level drill-down.
- [ ] Add individual result view linked to original Decision DNA.
- [ ] Add loading/empty/error/partial states.
- [ ] Check accessibility and responsive layout.

**Exit:** Administrator can complete the flagship demonstration with real persisted data.

## Task 8 — Activation safeguards
- [ ] Implement explicit approval/rejection.
- [ ] Validate rule governance states.
- [ ] Check simulation completion/eligibility.
- [ ] Detect stale source version.
- [ ] Implement atomic activation using existing active-policy mechanism.
- [ ] Record activation/rejection audit events.
- [ ] Add concurrency, rollback and authorization tests.

**Exit:** Only an eligible, explicitly approved, non-stale proposal can activate.

## Task 9 — Regression and release verification
- [ ] Run targeted unit tests.
- [ ] Run API integration tests only after positively verifying `decisiontrace_test`.
- [ ] Run complete backend tests.
- [ ] Run root typecheck and build.
- [ ] Verify policy validation/rejection.
- [ ] Verify application submission and human review.
- [ ] Verify decision inspection.
- [ ] Verify historical records remain unchanged.
- [ ] Review migration/rollback, security and performance.

**Exit:** Tests/build pass; production and recovery DBs remain untouched.

## Deferred separate specifications

Do not start until the flagship is stable:
- Expanded Decision DNA visualisation.
- Policy Red-Team Simulator.
- Applicant Readiness Assistant.
- Appeals and reconsideration.
- Continuous Governance Observatory.
- Independent Verification Report.

## Implementation guardrails

- One bounded task at a time.
- No broad source rewrites.
- No unapproved database migrations or writes.
- No production/recovery DB testing.
- Preserve identifiers and legacy modules.
- Back up and verify files before edits under project operating rules.
- Report exact files changed, tests run/results and remaining risks after each task.
