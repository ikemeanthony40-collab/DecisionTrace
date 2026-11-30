# Simulation Data Flow and Persistence Specification

**Project:** ExecutionVerifier\
**Feature:** Policy Change Impact Lab\
**Specification:** `simulation-data-flow.md`\
**Status:** Implementation specification\
**Location:**
`.kiro/specs/policy-change-impact-lab/simulation-data-flow.md`\
**Depends on:** Policy Change Impact Lab requirements and design
specifications; Decision Trace deterministic evaluator

------------------------------------------------------------------------

## 1. Purpose

This specification defines how Policy Change Impact Lab simulations are
created, frozen, executed, persisted, retried, reconciled, compared, and
audited.

The Lab allows an Administrator to assess the likely effect of a
proposed policy change against a selected cohort of previously evaluated
applications. It must produce reproducible, traceable results without
changing historical decisions or activating the proposed policy.

The simulation subsystem is an analytical extension of
ExecutionVerifier. It reuses the existing deterministic evaluation logic
and preserves the integrity of the production decision workflow.

### 1.1 Primary objectives

The implementation SHALL:

1.  Capture an immutable snapshot of the selected cohort,
    applicant/application inputs, baseline decision outputs, original
    policy/rule versions, and proposed policy/rule versions.
2.  Execute candidate evaluations through the same deterministic
    evaluator used by normal decision evaluation.
3.  Persist simulation data separately from production decisions,
    reviews, policies, and audit history.
4.  Make run creation and execution safe under duplicate requests,
    worker restarts, retries, and partial failures.
5.  Produce reproducible per-application, per-rule, and aggregate impact
    results.
6.  Preserve sufficient provenance to explain exactly which input and
    rule versions produced each result.
7.  Prevent a simulation from submitting a real case, creating a
    production decision, modifying a review, or activating a policy.
8.  Provide verifiable reconciliation between run-level counts and
    persisted application-level results.

### 1.2 Non-goals

This specification does not authorize or define:

-   Changes to the existing production `submitCase()` workflow.
-   Rewriting or replacing the deterministic evaluator.
-   Automatic approval, denial, escalation, or review of real
    applications.
-   Automatic activation or publication of a proposed policy.
-   AI-generated decision outcomes or AI modification of deterministic
    results.
-   Changes to existing production decision records or historical audit
    entries.
-   Destructive database migrations, resets, or seed operations.
-   A new policy authoring workflow beyond the proposed-policy input
    already defined by the Lab design.

------------------------------------------------------------------------

## 2. Architectural invariants

These invariants are mandatory and take precedence over implementation
convenience.

### 2.1 One deterministic evaluator

The existing deterministic evaluator is the authoritative evaluation
engine. The Lab SHALL call the evaluator through a simulation-safe
service boundary and SHALL NOT maintain a second implementation of rule
evaluation or recommendation logic.

The current evaluator contract uses:

-   `RuleResultStatus`: `PASS`, `FAIL`, or `MISSING_INFO`.
-   `DecisionRecommendation`: `APPROVED`, `DENIED`, or `ESCALATED`.
-   `evaluateDecision` as the database-independent evaluation function
    identified in the existing Decision Trace design.

The implementation SHALL verify the current evaluator's actual exported
types and function signature before wiring the adapter. This document
does not authorize changing those existing contracts.

### 2.2 No production submission path

The simulation execution path MUST NOT call `decision.repository.ts`
`submitCase()` or any production case-submission service that creates a
real decision.

The Lab SHALL NOT:

-   Insert a production application/case.
-   Insert a production decision record.
-   Add an item to the production review queue.
-   Create or update a reviewer action.
-   Trigger production notifications or workflow hooks.
-   Write to production policy/rule records as a side effect of
    simulation.

The simulation adapter SHALL invoke the pure evaluator with frozen data
and persist only to simulation-owned persistence.

### 2.3 Historical immutability

A simulation is read-only with respect to its source records. Source
applications, historical decisions, reviews, policies, policy rules, and
audit records SHALL remain unchanged.

A simulation result is a new analytical record. It is not a replacement
decision and MUST NOT be represented as a real decision record.

### 2.4 Frozen-input reproducibility

After a run is accepted for execution, its cohort manifest and
evaluation inputs SHALL be immutable. Later edits to an application,
policy, rule, or proposed policy SHALL NOT alter an existing run.

A new proposed policy or a different cohort requires a new simulation
run.

### 2.5 Persistence isolation

Simulation run metadata, frozen snapshots, per-application results,
per-rule results, and simulation audit events SHALL be stored in a
simulation-owned persistence boundary.

The logical model in this document is not a declaration that physical
PostgreSQL tables already exist. Physical table names, column names,
indexes, constraints, and migration order MUST be reconciled with the
actual repository and current PostgreSQL schema before implementation.
Do not infer or invent existing table names from this specification.

### 2.6 AI boundary

AI may later summarize or explain already-persisted simulation findings.
AI SHALL NOT:

-   Evaluate rules.
-   Calculate recommendation outcomes or impact metrics.
-   Fill missing applicant fields.
-   Change a result status.
-   Resolve a failed or incomplete simulation.
-   Approve a proposed policy.
-   Activate or publish a policy.

All numbers, comparisons, transitions, and rule outcomes shown by the
Lab MUST derive from persisted deterministic results.

------------------------------------------------------------------------

## 3. Conceptual data model

The following entities describe the logical persistence contract. They
are conceptual names, not confirmed physical schema identifiers.

### 3.1 SimulationRun

Represents one complete simulation request and its lifecycle.

Required logical attributes:

  -----------------------------------------------------------------------
  Attribute                           Meaning
  ----------------------------------- -----------------------------------
  `id`                                Unique simulation run identifier

  `status`                            `QUEUED`, `RUNNING`, `COMPLETED`,
                                      `PARTIAL`, or `FAILED`

  `created_by`                        Administrator/user identifier that
                                      requested the run

  `created_at`                        Run creation timestamp

  `started_at`                        First successful execution claim
                                      timestamp, nullable until execution

  `completed_at`                      Terminal timestamp, nullable until
                                      terminal

  `request_key`                       Client/request idempotency key,
                                      scoped to the authenticated actor

  `cohort_definition_snapshot`        Immutable description of the cohort
                                      selection criteria

  `cohort_manifest`                   Immutable list of selected source
                                      record identifiers and snapshot
                                      references

  `cohort_count`                      Number of frozen cohort members

  `baseline_policy_snapshot`          Original policy identity/version
                                      and reproducibility metadata

  `candidate_policy_snapshot`         Proposed policy and rule snapshot
                                      used for evaluation

  `evaluator_version`                 Application/build or evaluator
                                      contract version used

  `input_schema_version`              Version of the frozen simulation
                                      input contract

  `execution_attempt`                 Number of execution attempts/claims

  `lease_owner`                       Current worker identity, nullable

  `lease_expires_at`                  Worker lease expiry, nullable

  `last_error_code`                   Sanitized machine-readable
                                      terminal/most recent error code,
                                      nullable

  `last_error_message`                Sanitized operational message,
                                      nullable

  `metrics_snapshot`                  Final aggregate metrics, nullable
                                      until finalization

  `created_at` / `updated_at`         Persistence timestamps
  -----------------------------------------------------------------------

The run SHALL also retain provenance needed to identify the exact
original and candidate policy/rule versions. If the repository uses a
stable logical rule identifier and a separate version, both SHALL be
captured.

### 3.2 SimulationApplicationResult

Represents the outcome for one frozen application within one run.

Required logical attributes:

  -----------------------------------------------------------------------
  Attribute                           Meaning
  ----------------------------------- -----------------------------------
  `id`                                Unique result identifier

  `simulation_run_id`                 Owning run

  `source_application_id`             Original application/case
                                      identifier

  `source_decision_id`                Original decision identifier, when
                                      one exists

  `ordinal`                           Stable position in the frozen
                                      cohort manifest

  `baseline_recommendation`           Original recorded recommendation

  `simulated_recommendation`          Candidate recommendation from the
                                      deterministic evaluator

  `recommendation_changed`            Whether the two recommendations
                                      differ

  `baseline_rule_results_snapshot`    Frozen original rule-level results,
                                      when available

  `simulated_rule_results_summary`    Candidate rule-level summary

  `input_snapshot_reference`          Reference to immutable frozen
                                      application input

  `result_status`                     `COMPLETED` or `FAILED` for this
                                      member

  `error_code`                        Sanitized failure code, nullable

  `error_message`                     Sanitized failure message, nullable

  `evaluated_at`                      Evaluation timestamp

  `created_at`                        Persistence timestamp
  -----------------------------------------------------------------------

A result row SHALL be unique for a given
`(simulation_run_id, source_application_id)` or the equivalent stable
cohort-member key. This uniqueness is a core idempotency safeguard.

A source application with no usable baseline decision, no required
source snapshot, or no compatible input schema SHALL not silently
disappear from the cohort. It SHALL be represented as a failed cohort
member or rejected before execution according to the run-creation
validation policy. The selected policy MUST be consistent for the whole
run and reflected in counts.

### 3.3 SimulationRuleResult

Represents the result of evaluating one candidate rule against one
frozen application.

Required logical attributes:

  ------------------------------------------------------------------------
  Attribute                            Meaning
  ------------------------------------ -----------------------------------
  `id`                                 Unique rule-result identifier

  `simulation_run_id`                  Owning run

  `simulation_application_result_id`   Parent application result

  `logical_rule_id`                    Stable rule identity, when
                                       available

  `rule_version`                       Candidate rule version

  `rule_name_snapshot`                 Rule name as evaluated

  `rule_type_snapshot`                 Rule type as evaluated

  `result_status`                      `PASS`, `FAIL`, or `MISSING_INFO`

  `evidence_snapshot`                  Exact evidence passage/result
                                       explanation returned by evaluator

  `failure_or_missing_reason`          Deterministic reason, if supplied

  `created_at`                         Persistence timestamp
  ------------------------------------------------------------------------

Rule results SHALL preserve the evaluator's output and provenance. They
SHALL NOT be reconstructed later from the current mutable rule record.

The exact evidence passage MUST be the evidence returned by the
deterministic evaluator and must remain traceable to the frozen
candidate rule. No generated or inferred evidence may be inserted into
the deterministic result.

### 3.4 SimulationAuditEvent

Represents an auditable Lab lifecycle or administrative event.

At minimum, record:

-   Simulation run requested.
-   Cohort frozen.
-   Simulation execution started.
-   Execution attempt/lease reclaimed, where relevant.
-   Simulation completed, partially completed, or failed.
-   Simulation result viewed or exported, if required by the existing
    audit policy.
-   Proposed policy approved for a separate activation workflow, if that
    workflow is later integrated.

Each event SHALL include actor or system identity, event type,
timestamp, run identifier, and a sanitized metadata payload. Audit
events are append-only. Simulation audit events MUST NOT be written as
if they were ordinary production decision or review events.

------------------------------------------------------------------------

## 4. Data-flow overview

``` mermaid
flowchart TD
    A[Administrator configures simulation] --> B[Validate request and authorization]
    B --> C[Resolve cohort from read-only source records]
    C --> D[Freeze cohort and input snapshots]
    D --> E[Persist QUEUED run and manifest]
    E --> F[Worker claims run]
    F --> G[Load frozen member input]
    G --> H[Simulation-safe evaluator adapter]
    H --> I[Existing deterministic evaluateDecision]
    I --> J[Persist application and rule results]
    J --> K{More cohort members?}
    K -->|Yes| G
    K -->|No| L[Reconcile counts and calculate metrics]
    L --> M[Finalize run status and metrics]
    M --> N[Lab reads persisted results]
```

The flow separates source-record reading, snapshot creation,
deterministic evaluation, and simulation persistence. The evaluator does
not own persistence and does not know whether it is called by a
production request or a simulation.

### 4.1 Creation and snapshot phase

1.  Authenticate the requester and verify Administrator authorization.
2.  Validate the proposed policy structure and cohort selection request.
3.  Resolve the requested cohort from eligible historical applications
    and their original decision records.
4.  Read the exact source application inputs, original decision
    recommendation, original rule results, and original policy/rule
    provenance required for comparison.
5.  Resolve the baseline policy version and candidate policy/rule
    version.
6.  Validate that all cohort members can be frozen under the current
    input schema and evaluator contract.
7.  Create immutable snapshot data and a stable manifest.
8.  Persist the run in `QUEUED` status, together with its cohort count
    and provenance.
9.  Record the creation/freeze audit event.
10. Return the run identifier and initial status to the caller.

The system MUST NOT begin evaluation before the frozen manifest and
snapshots are durably committed.

### 4.2 Execution phase

1.  A worker claims a `QUEUED` run or safely reclaims an expired
    execution lease.
2.  The worker transitions the run to `RUNNING` and records its
    attempt/lease metadata.
3.  It loads one frozen cohort member at a time or in bounded batches.
4.  It constructs evaluator input from the immutable application and
    candidate policy/rule snapshots.
5.  It invokes the existing deterministic evaluator through the
    simulation adapter.
6.  It validates the evaluator response against the expected contract.
7.  It persists the application result and all corresponding rule
    results atomically for that cohort member.
8.  It continues until all manifest members have a terminal member
    result.
9.  It reconciles persisted results against the frozen manifest.
10. It calculates metrics from persisted results and finalizes the run.

The worker MUST NOT keep a database transaction open while running the
evaluator. Evaluation is performed outside the persistence transaction;
a short transaction is used to persist the completed member result.

### 4.3 Read and presentation phase

The Lab interface SHALL read run metadata, application results, rule
results, and aggregate metrics from simulation persistence only.

The UI MUST distinguish:

-   Original/recorded recommendation.
-   Simulated/candidate recommendation.
-   Whether the recommendation changed.
-   Candidate rule-level outcomes.
-   Failed or unevaluated cohort members.
-   Aggregate metrics and their denominators.

A simulation result SHALL be labelled as a simulation and MUST NOT be
displayed as a production decision.

------------------------------------------------------------------------

## 5. Frozen-input contract

### 5.1 Cohort manifest

The cohort manifest is the authoritative list of applications included
in a run. It SHALL be deterministic, stable, and immutable.

Each member entry SHALL contain at least:

-   Stable source application/case identifier.
-   Original decision identifier, where applicable.
-   Stable ordinal.
-   Snapshot reference or immutable embedded snapshot.
-   Baseline recommendation and baseline decision provenance.
-   Snapshot creation timestamp.
-   Source record version/update marker, if the source system exposes
    one.

The manifest SHALL be persisted before the run is queued. Its count
SHALL be stored as `cohort_count`.

The same request retried with the same idempotency key SHALL return the
same run and manifest, not resolve a new cohort.

### 5.2 Application input snapshot

Freeze every field consumed by the evaluator, including:

-   Applicant/application data used by rules.
-   Field names and values, preserving distinctions between absent,
    null, empty, and non-empty values where the evaluator distinguishes
    them.
-   Relevant application dates and values in their original semantic
    form.
-   Any normalization already applied by the production evaluation
    contract.
-   Input schema version.
-   Source application identifier and source version marker.

Do not freeze unrelated secrets or credentials. Minimize personal
information to fields required for deterministic evaluation and
authorized explanation. Apply existing access controls to snapshots and
results.

### 5.3 Baseline snapshot

The baseline is the original recorded decision and its traceable rule
results, not a newly generated production decision.

Capture:

-   Original recommendation (`APPROVED`, `DENIED`, or `ESCALATED`).
-   Original rule result statuses (`PASS`, `FAIL`, `MISSING_INFO`).
-   Original policy identity and version.
-   Original rule identities and versions.
-   Original evaluation timestamp and decision identifier.
-   Existing evidence/result details required for comparison.

If a source record lacks sufficient baseline provenance, the
run-creation validator SHALL apply the documented eligibility policy
consistently. It MUST NOT fabricate baseline results.

Where a baseline replay is implemented for a diagnostic check, it SHALL
be clearly marked as a replay and kept separate from the original
recorded baseline. It MUST NOT overwrite the original baseline.

### 5.4 Candidate policy snapshot

Freeze the complete proposed policy/rule configuration that the
evaluator will use, including:

-   Candidate policy identifier or draft reference, if available.
-   Candidate policy version or immutable content hash.
-   Full evaluator-relevant policy/rule data.
-   Stable logical rule identifiers.
-   Rule versions.
-   Rule types, target fields, operators, thresholds, and exact evidence
    passages.
-   Candidate snapshot creation timestamp.
-   Input schema version and evaluator contract version.

The candidate snapshot SHALL be self-sufficient for later result
interpretation. A reference to a mutable draft alone is insufficient.

### 5.5 Snapshot integrity

The implementation SHOULD calculate a cryptographic content hash for
each canonical snapshot and the complete cohort manifest. Hash inputs
MUST use a stable canonical serialization, including explicit treatment
of nulls, absent values, key ordering, date/time representation, and
numeric representation.

The system SHALL verify snapshot hashes before execution and, where
practical, during result retrieval or export. A hash mismatch SHALL fail
closed: the affected member must not be evaluated using altered data,
and the run must record a controlled failure.

------------------------------------------------------------------------

## 6. Persistence boundaries and transaction design

### 6.1 Read/write ownership

  -----------------------------------------------------------------------
  Data category                       Simulation subsystem access
  ----------------------------------- -----------------------------------
  Existing applications/cases         Read-only

  Existing decision records           Read-only

  Existing review actions             Read-only

  Existing policies and rules         Read-only

  Existing production audit history   Read-only

  Frozen simulation run and manifest  Create; immutable after queueing
                                      except lifecycle metadata

  Simulation application results      Create once; immutable after
                                      successful persistence

  Simulation rule results             Create with parent result;
                                      immutable after persistence

  Simulation audit events             Append-only

  Production decision/review/policy   No writes
  records
  -----------------------------------------------------------------------

The simulation persistence layer SHALL use a dedicated
repository/service boundary. It SHALL not reuse production repositories
for writes.

### 6.2 Transaction A --- create and freeze a run

Run creation SHALL use one PostgreSQL transaction for the durable run
record, frozen manifest/snapshot references or snapshot records, and
initial simulation audit event.

The transaction SHALL:

1.  Validate that the idempotency key has not already created a run for
    the same actor.
2.  Persist the run and frozen cohort manifest.
3.  Persist or reference all required immutable snapshots.
4.  Persist the initial audit event.
5.  Commit the run in `QUEUED` status.

If any required snapshot or manifest persistence fails, the transaction
SHALL roll back. A queued run with a partially persisted manifest is not
valid.

The source cohort read and snapshot operation must have a defined
consistency strategy. Prefer a consistent database snapshot/transaction
for source reads where supported. If the source records cannot be read
under one consistent snapshot, capture source version markers and
revalidate them before committing the frozen manifest. Do not silently
mix source versions.

### 6.3 Transaction B --- claim a run

Claiming a run SHALL be atomic. Only one active worker lease may own a
run at a time.

The claim transaction SHALL:

-   Verify the run is `QUEUED`, or `RUNNING` with an expired lease
    eligible for recovery.
-   Set status to `RUNNING`.
-   Set worker/lease identity and expiry.
-   Increment the execution attempt.
-   Set `started_at` on the first claim only.
-   Append a start/reclaim audit event where required.
-   Commit before evaluation begins.

PostgreSQL row locking or an equivalent compare-and-set mechanism SHOULD
be used to prevent two workers claiming the same run. A worker that
cannot prove ownership SHALL not evaluate or persist results.

### 6.4 Transaction C --- persist one application result

Each application member SHALL be persisted in a short transaction.

The transaction SHALL:

1.  Confirm the worker still owns a valid run lease, or use a documented
    lease-fencing token.
2.  Insert the application result using its unique run/member key.
3.  Insert all rule results associated with that application result.
4.  Verify the rule-result set is internally consistent with the
    evaluator response.
5.  Commit the complete member result.

If any part fails, the transaction SHALL roll back the application
result and its rule results together. The worker may then retry the
member under the idempotency rules in Section 8.

No partial set of rule results may be exposed as a completed application
result.

### 6.5 Transaction D --- finalize a run

Finalization SHALL use a transaction to:

1.  Lock or otherwise safely claim finalization of the run.
2.  Reconcile the manifest count and persisted member outcomes.
3.  Verify that no member is still pending or actively being processed.
4.  Calculate or persist final aggregate metrics from durable member
    results.
5.  Set the terminal run status.
6.  Set `completed_at`.
7.  Clear the active worker lease.
8.  Append a terminal audit event.
9.  Commit.

If reconciliation fails, the run SHALL NOT be marked `COMPLETED`. It
remains recoverable or transitions to a controlled failure state
according to the failure policy.

------------------------------------------------------------------------

## 7. Run lifecycle and status semantics

The run status vocabulary is:

  -----------------------------------------------------------------------
  Status                  Meaning                 Terminal
  ----------------------- ----------------------- -----------------------
  `QUEUED`                Run and frozen manifest No
                          are committed;
                          execution has not been
                          claimed

  `RUNNING`               A worker owns an active No
                          execution lease

  `COMPLETED`             Every manifest member   Yes
                          has a successful result
                          and final
                          reconciliation passed

  `PARTIAL`               At least one member     Yes
                          succeeded and at least
                          one member failed;
                          reconciliation passed

  `FAILED`                Run-level failure       Yes
                          prevented a valid
                          complete or partial
                          result set
  -----------------------------------------------------------------------

### 7.1 Allowed transitions

``` mermaid
stateDiagram-v2
    [*] --> QUEUED
    QUEUED --> RUNNING
    RUNNING --> COMPLETED
    RUNNING --> PARTIAL
    RUNNING --> FAILED
    RUNNING --> RUNNING: expired lease reclaimed
```

No terminal run may transition back to `QUEUED` or `RUNNING`. A user
wishing to retry a terminal run SHALL create a new run with a new
idempotency key. Internal recovery of an interrupted non-terminal run is
permitted only through lease reclamation and member-level idempotency.

### 7.2 Status determination

Let:

-   `N` = frozen cohort count.
-   `S` = number of successful member results.
-   `F` = number of failed member results.
-   `P` = number of members with no terminal result.

A run may be finalized only when `P = 0` and `S + F = N`.

-   `COMPLETED` when `N > 0`, `S = N`, and `F = 0`.
-   `PARTIAL` when `S > 0`, `F > 0`, and `S + F = N`.
-   `FAILED` when a run-level failure prevents reliable finalization, or
    when `S = 0` and all members are terminal failures.

An empty cohort SHALL be rejected at creation unless the requirements
explicitly define an empty-cohort use case. Do not report an empty run
as successfully completed.

### 7.3 Run-level versus member-level failure

A member-level failure affects one application result and may allow the
run to continue. Examples include invalid frozen input for one member, a
deterministic evaluator exception isolated to one member, or a
member-specific persistence validation error.

A run-level failure prevents reliable continuation or finalization.
Examples include corrupted manifest/snapshot integrity, evaluator
contract incompatibility affecting the whole run, database
unavailability beyond the retry policy, or loss of run ownership that
cannot be safely recovered.

Failure messages stored for display MUST be sanitized. Do not persist
secrets, raw connection strings, authentication tokens, or unnecessary
personal data in error metadata.

------------------------------------------------------------------------

## 8. Idempotency, retries, and worker recovery

### 8.1 Run-creation idempotency

The create-run request SHALL require an idempotency key. The key SHALL
be unique within the authenticated actor/request scope.

The same actor submitting the same key again SHALL receive the existing
run identifier and status. The request SHALL NOT create a duplicate run
or silently refresh the cohort.

Reusing a key with a materially different request payload SHALL return a
conflict response. Store a canonical request hash to detect this
condition.

### 8.2 Member-result idempotency

Each cohort member has one stable key within a run. A unique persistence
constraint SHALL prevent duplicate application results for the same
member.

Rule results SHALL be persisted in the same transaction as their parent
application result. If the worker retries after an uncertain commit
outcome, it SHALL first check whether the member result already exists:

-   If a complete valid member result exists, treat the member as
    completed and do not evaluate it again.
-   If no member result exists, evaluate and persist it.
-   If a partial/corrupt member result is detected, do not append more
    rule results blindly; record a controlled integrity failure and
    reconcile through a safe repair procedure.

A successful member result is immutable. Reprocessing must not overwrite
it.

### 8.3 Retry policy

Retries SHALL be bounded and use backoff for transient infrastructure
failures. The precise maximum attempts and delay schedule are
configuration decisions to be set before implementation; they must not
be unbounded or silently guessed in code.

Retryable examples:

-   Temporary database connection failure.
-   Transient worker interruption before a member transaction commits.
-   Temporary lock contention.
-   A lease expiration where no valid member result was committed.

Non-retryable examples:

-   Snapshot hash mismatch.
-   Unsupported input schema version.
-   Invalid candidate rule configuration.
-   Evaluator contract mismatch.
-   Deterministic validation failure that will recur for the same frozen
    input.

Do not retry permanent data/contract failures as if they were
infrastructure failures.

### 8.4 Lease and fencing

A worker lease prevents simultaneous active execution. Lease ownership
SHALL be checked before writing results and before finalization.

A fencing token or monotonically increasing claim/attempt identifier
SHOULD accompany the lease so a stale worker cannot write after another
worker has reclaimed the run.

Lease expiration alone does not prove that the previous worker did no
work. Member-level uniqueness and commit checks remain mandatory.

### 8.5 Crash recovery

On restart, the worker service SHALL identify eligible `QUEUED` runs and
`RUNNING` runs whose leases have expired.

For a reclaimed run:

1.  Verify the manifest and snapshot hashes.
2.  Reconcile already persisted member results.
3.  Skip complete successful member results.
4.  Resume only members without a terminal result.
5.  Apply bounded retry rules to failed/incomplete members.
6.  Reconcile the full cohort before finalization.

Do not delete previous successful results to restart a run.

------------------------------------------------------------------------

## 9. Evaluator adapter and result contract

### 9.1 Simulation-safe adapter

A dedicated simulation adapter SHALL translate the frozen application
and candidate policy/rule snapshot into the existing evaluator's input
contract.

The adapter SHALL:

-   Be deterministic and side-effect-free apart from its explicit
    simulation persistence caller.
-   Avoid imports of production submission/write repositories.
-   Avoid network or AI calls.
-   Pass frozen data, not mutable source entities.
-   Validate the evaluator output before persistence.
-   Preserve evaluator rule statuses, recommendation, and exact evidence
    details.
-   Record the evaluator/build contract version used.

The existing `evaluateDecision` function is database-independent in the
Decision Trace design. Keep that property intact.

### 9.2 Recommendation contract

The candidate evaluator output SHALL use the established recommendation
values:

-   `APPROVED`
-   `DENIED`
-   `ESCALATED`

The recommendation mapping MUST remain consistent with the existing
evaluator rules:

-   `APPROVED` only when all applicable rule results are `PASS`.
-   `DENIED` when at least one rule result is `FAIL` and none is
    `MISSING_INFO`.
-   `ESCALATED` whenever at least one rule result is `MISSING_INFO`.

If the current implementation's actual contract differs, stop and
reconcile the design before implementation; do not silently change
production behavior to fit this document.

### 9.3 Rule-result contract

Candidate rule results SHALL use:

-   `PASS`
-   `FAIL`
-   `MISSING_INFO`

Each persisted rule result must identify the candidate rule version and
preserve the evaluator's evidence/result details. A rule outcome without
traceable rule identity/version is invalid for impact reporting.

### 9.4 Evaluator failure handling

If the evaluator throws or returns an invalid response for one member:

1.  Do not persist a successful recommendation for that member.
2.  Persist a member failure using a sanitized code/message if the
    persistence boundary is available.
3.  Continue with other members only when the error is isolated and the
    evaluator contract remains trustworthy.
4.  Escalate to a run-level failure when the error indicates a systemic
    evaluator or snapshot contract problem.

Do not convert evaluator errors into `ESCALATED`. `ESCALATED` is a valid
deterministic recommendation, not a generic error bucket.

------------------------------------------------------------------------

## 10. Impact metrics and comparison rules

All metrics SHALL be calculated from persisted simulation results and
the frozen manifest. The metric definitions and denominators SHALL be
visible to API consumers and the UI.

### 10.1 Cohort and execution counts

Persist and report:

-   `cohort_count`: total frozen cohort members.
-   `evaluated_count`: members with successful candidate evaluations.
-   `failed_count`: members with failed evaluations.
-   `pending_count`: members without terminal member results; must be
    zero for a terminal run.
-   `changed_count`: successful members whose candidate recommendation
    differs from the baseline.
-   `unchanged_count`: successful members whose candidate recommendation
    equals the baseline.

Required reconciliation:

`evaluated_count + failed_count + pending_count = cohort_count`

For a terminal run:

`pending_count = 0`

And:

`changed_count + unchanged_count = evaluated_count`

### 10.2 Recommendation distribution

For both baseline and candidate outcomes, report counts and rates for:

-   `APPROVED`
-   `DENIED`
-   `ESCALATED`

The denominator for outcome rates SHALL be `evaluated_count` when
comparing the same successfully evaluated members. If a baseline outcome
is unavailable for any successful candidate member, the run must expose
that condition and must not silently calculate a misleading paired
comparison.

### 10.3 Change rate

`change_rate = changed_count / evaluated_count`

`unchanged_rate = unchanged_count / evaluated_count`

When `evaluated_count = 0`, the rates SHALL be null/not available, not
zero.

### 10.4 Transition matrix

Persist a 3-by-3 baseline-to-candidate transition matrix using the
recommendation values. Each cell represents the number of successfully
evaluated cohort members moving from one baseline recommendation to one
candidate recommendation.

  Baseline  Candidate     APPROVED   DENIED   ESCALATED
  --------------------- ---------- -------- -----------
  APPROVED                   count    count       count
  DENIED                     count    count       count
  ESCALATED                  count    count       count

The sum of all matrix cells SHALL equal `evaluated_count` for a fully
paired comparison.

### 10.5 Rule-level impact

Rule comparison SHALL use stable `logical_rule_id` where the rule
lineage is known. Rule version changes must remain visible.

Report, where determinable:

-   Candidate rule results by status.
-   Rules added in the candidate policy.
-   Rules removed from the candidate policy.
-   Rules whose configuration/version changed.
-   Applications affected by each candidate rule.
-   Rule-result status changes for comparable logical rules.

If a baseline rule cannot be matched to a candidate rule, classify it as
added/removed/unmatched rather than assuming identity based only on
display name or array position.

### 10.6 Interpretation limits

The Lab reports what the candidate policy would have produced for the
frozen historical cohort under the deterministic evaluator. It does not
prove future real-world effects, applicant behavior changes, legal
compliance, fairness, or causal impact.

The UI and exported reports SHALL identify the cohort, policy versions,
evaluator version, run date, and failed-member count. Do not present
partial results as if they covered the entire cohort.

------------------------------------------------------------------------

## 11. Reconciliation and integrity checks

Reconciliation is required before a run can enter a terminal status.

### 11.1 Manifest-to-result reconciliation

For every manifest member, exactly one terminal member result must
exist:

-   One successful application result with its complete rule-result set;
    or
-   One failed application result.

No result may reference a member outside the manifest.

No duplicate result may exist for the same run/member key.

### 11.2 Rule-result reconciliation

For every successful application result:

-   The persisted rule results must correspond to the evaluator
    response.
-   Each result must reference a candidate rule identity/version.
-   No duplicate rule result may exist for the same application
    result/rule version identity.
-   Recommendation consistency must hold against the rule-result
    statuses.
-   Evidence must match the evaluator output and frozen candidate rule
    evidence.

Failed application results must not expose partial rule results as a
valid successful evaluation.

### 11.3 Aggregate reconciliation

Recalculate aggregates from persisted result rows and compare them with
the stored metrics snapshot.

At minimum verify:

-   Cohort count equals manifest member count.
-   Evaluated + failed + pending equals cohort count.
-   Terminal runs have zero pending members.
-   Changed + unchanged equals evaluated count.
-   Recommendation distribution counts equal evaluated count.
-   Transition matrix total equals evaluated count.
-   Rule-result aggregates match persisted rule-result rows.

If a mismatch is found, do not mark the run `COMPLETED`. Record a
reconciliation failure and preserve diagnostic details without changing
successful member results.

### 11.4 Reconciliation repeatability

Reconciliation SHALL be safe to run more than once. It must derive its
answer from immutable manifest and result data, not increment counters
blindly.

Aggregate metrics SHOULD be calculated from persisted results rather
than maintained as the only source of truth through mutable counters.
Cached counters may be used for progress display, but final metrics must
be independently recomputable.

------------------------------------------------------------------------

## 12. Security, privacy, and authorization

1.  Only an authorized Administrator may create or execute a policy
    impact simulation unless a later requirements change explicitly
    authorizes another role.
2.  Simulation result reads SHALL enforce the project's role-based
    access rules.
3.  The simulation subsystem SHALL use parameterized database operations
    and validate all request fields.
4.  Frozen application data and results SHALL receive access controls at
    least as restrictive as the source application data.
5.  Store only fields required for evaluation, audit, and authorized
    explanation.
6.  Do not persist passwords, JWTs, database connection strings, or
    unrelated secrets in snapshots, error payloads, audit metadata, or
    exports.
7.  Logs SHALL avoid dumping full applicant snapshots or
    credential-bearing configuration.
8.  Any export SHALL identify itself as a simulation report and include
    its run identifier and provenance.
9.  Retention and deletion rules for simulation snapshots/results must
    be aligned with the project's data-retention and privacy
    requirements before release. Do not implement automatic deletion
    without an approved retention policy.

------------------------------------------------------------------------

## 13. API and service boundary expectations

This specification defines behavior, not final route names. Exact
endpoint paths and DTO names must be reconciled with the Policy Change
Impact Lab API design before implementation.

The backend SHALL provide service operations equivalent to:

  -----------------------------------------------------------------------
  Operation                           Responsibility
  ----------------------------------- -----------------------------------
  Create simulation                   Validate request, freeze cohort and
                                      policy inputs, persist `QUEUED` run

  Get simulation                      Return run metadata, status,
                                      counts, provenance, and metrics
                                      when available

  List simulations                    Return authorized run summaries
                                      with pagination

  Execute/claim simulation            Internal worker operation; not an
                                      unrestricted public execution
                                      endpoint

  Get application results             Return paginated per-application
                                      comparisons

  Get rule results                    Return candidate rule-level
                                      outcomes for a member/run

  Reconcile simulation                Internal operation to verify
                                      persisted data and calculate final
                                      metrics

  Retry/recover simulation            Internal controlled recovery of
                                      non-terminal runs or eligible
                                      failed members
  -----------------------------------------------------------------------

The API SHALL NOT expose an operation that converts a simulation result
into a production decision or activates a proposed policy.

All list/detail endpoints SHALL scope data to authorized users and apply
pagination limits. Large cohorts must not be returned in a single
unbounded response.

------------------------------------------------------------------------

## 14. Observability and operational behavior

Operational logs and metrics SHOULD include:

-   Run identifier.
-   Worker/attempt identifier.
-   Current run status.
-   Cohort count and processed/success/failed counts.
-   Member ordinal or opaque member identifier.
-   Duration of snapshot, evaluation, persistence, and reconciliation
    phases.
-   Sanitized error code and retry classification.

Operational logs MUST NOT contain full applicant payloads, credentials,
raw database URLs, or unnecessary sensitive data.

The worker SHALL expose enough operational information to distinguish:

-   A run waiting in `QUEUED`.
-   A run actively processing.
-   A run with an expired lease.
-   A run stalled by retryable infrastructure failures.
-   A run failed by invalid or incompatible frozen data.
-   A run awaiting reconciliation/finalization.

Progress counters are advisory until final reconciliation. The final
status and metrics are authoritative.

------------------------------------------------------------------------

## 15. Proposed-policy activation boundary

A completed simulation is evidence for human review; it is not
authorization to activate the candidate policy.

The Lab SHALL:

1.  Keep candidate policy snapshots separate from active production
    policy records.
2.  Display simulation provenance and impact metrics to the
    Administrator.
3.  Require an explicit, separately authorized policy
    approval/activation workflow.
4.  Preserve the simulation run and results after any later activation.
5.  Record any later approval and activation as distinct events in the
    appropriate production audit workflow.
6.  Never activate a candidate policy as a side effect of simulation
    completion, result viewing, export, or AI explanation.

Any future integration with activation SHALL be specified separately and
SHALL preserve the boundary between simulation evidence and production
policy state.

------------------------------------------------------------------------

## 16. Testing requirements

The implementation SHALL include automated tests covering the following.

### 16.1 Creation and snapshot tests

-   Unauthorized users cannot create simulations.
-   Invalid candidate policy/rule input is rejected.
-   Empty cohort is rejected under the defined policy.
-   Cohort membership is frozen and stable.
-   Application inputs preserve absent, null, empty, and populated field
    distinctions.
-   Baseline recommendation and rule results are frozen.
-   Candidate policy/rule versions and evidence passages are frozen.
-   Later source-record changes do not alter an existing run.
-   Snapshot/manifest hash mismatch prevents evaluation.
-   Same idempotency key and same request returns the same run.
-   Same idempotency key with a different request returns a conflict.

### 16.2 Evaluator boundary tests

-   Simulation uses the existing deterministic evaluator.
-   Simulation adapter does not call production `submitCase()`.
-   Simulation adapter does not write production decisions, reviews,
    policies, or audit records.
-   No AI/network dependency is required for deterministic simulation.
-   `PASS`, `FAIL`, and `MISSING_INFO` are persisted correctly.
-   `APPROVED`, `DENIED`, and `ESCALATED` mapping matches the existing
    evaluator contract.
-   Evidence passages remain exact and traceable.
-   Evaluator exceptions do not become fabricated `ESCALATED` outcomes.

### 16.3 Persistence and transaction tests

-   Run and frozen manifest commit atomically.
-   Snapshot failure rolls back run creation.
-   A worker cannot claim a run already owned by another worker.
-   Application result and rule results commit atomically.
-   A failed rule-result insert does not leave a successful application
    result.
-   Duplicate member persistence is prevented.
-   Terminal run status and metrics commit atomically.
-   Simulation writes are isolated from production repositories.

### 16.4 Retry and recovery tests

-   Worker crash before member commit permits safe reprocessing.
-   Worker crash after member commit does not duplicate the result.
-   Expired lease can be reclaimed safely.
-   Stale worker cannot write after lease reclamation.
-   Retryable errors use bounded retry behavior.
-   Non-retryable contract/snapshot errors are not retried indefinitely.
-   Previously successful member results remain immutable during
    recovery.

### 16.5 Metrics and reconciliation tests

-   Counts reconcile to the cohort manifest.
-   Changed and unchanged counts reconcile to evaluated count.
-   Recommendation distribution totals reconcile.
-   All nine transition matrix cells are calculated correctly.
-   Rule-level added/removed/changed matching uses stable logical
    identity.
-   Rates are null/not available when the denominator is zero.
-   Partial results are labelled partial.
-   A mismatch prevents successful finalization.
-   Reconciliation can be repeated without changing results.

### 16.6 Immutability and activation tests

-   Original applications/cases are unchanged.
-   Original decisions and recommendation values are unchanged.
-   Original rule results and evidence are unchanged.
-   Original policies and rules are unchanged.
-   Review actions and review queue are unchanged.
-   Production audit history is unchanged by simulation evaluation.
-   Simulation completion does not activate a candidate policy.
-   Simulation results cannot be submitted as production decisions.

Tests that exercise database persistence SHALL use the dedicated
PostgreSQL test database configured through the project's `.env.test`
`DATABASE_URL`. They MUST NOT use the production, recovery, or existing
application database. Tests MUST NOT run the seed command against those
databases.

------------------------------------------------------------------------

## 17. Implementation sequence

Implement in the following order. Each phase must pass its acceptance
checks before the next phase is treated as complete.

### Phase 1 --- contract verification and persistence design

1.  Inspect the current Policy Change Impact Lab requirements and design
    specifications.
2.  Verify the current evaluator exports, input/output types, and rule
    identity/version model.
3.  Verify actual PostgreSQL connection and schema provisioning
    conventions.
4.  Map the conceptual entities in this document to the repository's
    actual schema conventions.
5.  Produce a reviewed physical data model and migration plan.
6.  Confirm transaction and test-database strategy.

**Exit criteria:** No guessed production table names or evaluator
signatures remain; physical schema proposal is reviewed before
migrations are written.

### Phase 2 --- simulation contracts and pure adapter

1.  Define simulation DTOs and internal types.
2.  Implement frozen-input validation and canonical hashing.
3.  Implement the simulation-safe adapter around the existing
    deterministic evaluator.
4.  Add tests proving the adapter has no production submission/write
    dependency.

**Exit criteria:** The adapter evaluates frozen fixtures
deterministically without database writes, AI calls, or production
submission calls.

### Phase 3 --- isolated persistence

1.  Implement simulation-owned persistence using the approved PostgreSQL
    schema.
2.  Implement atomic run creation and snapshot persistence.
3.  Implement run claiming/leases.
4.  Implement atomic member result/rule result persistence.
5.  Implement terminal finalization and audit events.

**Exit criteria:** Transaction, uniqueness, isolation, and concurrency
tests pass against the dedicated PostgreSQL test database.

### Phase 4 --- worker, retries, and reconciliation

1.  Implement bounded cohort processing.
2.  Implement member-level idempotency.
3.  Implement lease recovery and fencing.
4.  Implement run-level and member-level failure handling.
5.  Implement reconciliation and aggregate metric derivation.

**Exit criteria:** Crash/retry/recovery tests pass; terminal runs
reconcile exactly to the frozen manifest.

### Phase 5 --- API and Lab integration

1.  Implement authorized create/list/detail operations.
2.  Implement paginated application/rule result reads.
3.  Connect the Lab UI to persisted simulation data.
4.  Display run lifecycle, partial failures, provenance, and metric
    denominators.
5.  Clearly label all results as simulation-only.

**Exit criteria:** An Administrator can create a simulation and inspect
reproducible persisted results without changing production decisions or
policy state.

### Phase 6 --- security and release verification

1.  Run the full backend and frontend test suites using approved test
    configuration.
2.  Verify simulation/production persistence separation.
3.  Verify all immutability and no-activation tests.
4.  Review retention, authorization, export, and logging behavior.
5.  Complete a controlled end-to-end test using fictional sample
    applications.

**Exit criteria:** All acceptance checks pass and the simulation
subsystem is demonstrably isolated from production decision workflows.

------------------------------------------------------------------------

## 18. Decisions that must be confirmed before implementation

This specification establishes required behavior but intentionally does
not invent repository-specific physical details. The following must be
confirmed from the actual project before coding:

1.  Exact current evaluator function signature and exported type names.
2.  Exact source application, decision, policy, and rule schema
    identifiers and version fields.
3.  Whether all eligible historical applications have a stored baseline
    decision and complete rule results.
4.  The repository's established PostgreSQL migration/schema
    provisioning mechanism.
5.  Snapshot storage strategy: embedded JSONB, normalized
    simulation-owned records, or a reviewed hybrid.
6.  Maximum cohort size and appropriate batch/worker limits.
7.  Retry count, backoff schedule, lease duration, and worker
    concurrency.
8.  Approved snapshot/result retention and deletion policy.
9.  Exact API route names and request/response DTOs.
10. Whether candidate policies are persisted drafts or request-supplied
    immutable payloads in the current Lab design.

Any decision that changes the invariants in Section 2 requires an
explicit specification revision and review before implementation.

------------------------------------------------------------------------

## 19. Definition of done

The simulation data-flow and persistence implementation is complete only
when:

-   Every run has an immutable cohort manifest and frozen input/policy
    snapshots.
-   The existing deterministic evaluator is reused without duplicating
    its logic.
-   The production `submitCase()` path is never invoked by simulation.
-   Simulation persistence is isolated from production decision, review,
    and policy writes.
-   Run creation, member persistence, retries, and finalization are
    idempotent and transactionally safe.
-   Worker recovery cannot duplicate or overwrite successful results.
-   Every terminal run reconciles to its frozen cohort.
-   Impact metrics are reproducible from persisted results and use
    explicit denominators.
-   Historical records remain unchanged.
-   Candidate policy activation remains a separate, explicitly
    authorized process.
-   Automated tests prove the isolation, immutability, and
    failure-handling guarantees.
-   The actual physical schema and repository conventions have been
    verified before migrations or implementation are approved.

------------------------------------------------------------------------

## 20. Governing principle

**A simulation may create new analytical evidence, but it must never
rewrite the historical evidence from which it was derived or silently
change the production policy that governs future decisions.**
