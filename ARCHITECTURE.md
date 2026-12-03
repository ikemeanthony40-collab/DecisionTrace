# ExecutionVerifier — System Architecture

## 1. Overview

ExecutionVerifier is a policy-driven decision verification and policy-impact testing platform.

Its architecture separates four responsibilities:

1. Deterministic evaluation of application data against structured policy rules.
2. Human oversight of decisions requiring review.
3. Isolated simulation of candidate policy changes against frozen historical application data.
4. Stateless independent rule testing for immediate stakeholder verification.

The platform is designed to make decision outcomes explainable, preserve evaluation evidence, and allow proposed policy changes to be examined without changing live production decisions.

## 2. Architectural Principles

- **Deterministic evaluation:** Identical inputs and validated rules produce consistent evaluation results.
- **Separation of responsibilities:** Decision evaluation, human review, policy simulation, and independent testing have distinct responsibilities.
- **Frozen simulation inputs:** Application and policy inputs are captured when a simulation is created and verified before execution.
- **Integrity verification:** Cryptographic hashes detect changes to frozen simulation inputs.
- **Controlled execution:** Simulation workers use claims, leases, and fencing to coordinate processing.
- **Transactional persistence:** Related simulation results and status changes are persisted together.
- **Auditability:** Important operations and simulation lifecycle events are recorded.
- **Production isolation:** Candidate policy testing does not activate policies or modify production decisions.
- **Stateless independent testing:** Independent Decision Testing runs the evaluator in memory and writes nothing to the database.

## 3. High-Level System Architecture

```text
                  ADMINISTRATOR / REVIEWER
                            |
                            v
                   REACT FRONTEND
                     VITE / TS
                            |
                            v
                     EXPRESS API
                            |
            +---------------+---------------+
            |               |               |
            v               v               v
        AUTHENTICATION   DECISION         SIMULATION
        AND ROLES        SERVICES         ROUTES
                            |               |
                            v               v
                   DETERMINISTIC       SIMULATION
                    EVALUATOR          SERVICES
                            |               |
                            v               v
                     POSTGRESQL DATABASE
                            |
                            v
                  SIMULATION WORKER
                            |
                            v
                   RECONCILIATION
                            |
                            v
                  AUDIT AND RESULTS
```

The frontend communicates with the backend through HTTP APIs. The backend applies authentication, authorisation, validation, and service-level processing before accessing persistent data.

The simulation worker operates as a separate backend process rather than as part of the frontend request lifecycle.

The Independent Decision Testing endpoint (`POST /api/simulations/test-rule`) uses the deterministic evaluator directly without touching the database.

## 4. Technology Architecture

| Layer | Technology | Responsibility |
| :--- | :--- | :--- |
| Frontend | React | User interface |
| Frontend tooling | Vite | Development and production builds |
| Frontend language | TypeScript | Typed application development |
| Backend | Node.js | Server runtime |
| API framework | Express 5 | HTTP routing and middleware |
| Backend language | TypeScript | Service and domain implementation |
| Database | PostgreSQL | Persistent application and simulation data |
| Database driver | `pg` | PostgreSQL access |
| Authentication | JWT | Authenticated API access |
| Password hashing | bcryptjs | Password protection |
| Validation | Zod | Request and data validation |
| Testing | Vitest | Automated tests |
| Package management | pnpm | Workspace and dependency management |

## 5. Authentication and Access Control

ExecutionVerifier separates users into two application roles:

- **Administrator:** Manages policies and accesses administrative operations, including policy-impact simulations and Independent Decision Testing.
- **Reviewer:** Reviews decisions assigned for human attention and records review actions.

JWT authentication protects API access.

Authorisation middleware checks the user's role before protected operations are executed.

Request validation is performed before service operations so that invalid input is rejected rather than silently accepted.

## 6. Deterministic Decision Evaluator

The decision evaluator is the core rule-processing component. It evaluates application data against structured policy rules and is designed to operate independently of database access — it receives rules and application data and returns a structured evaluation.

The same evaluator is used by three separate paths:

- Production decision evaluation.
- Simulation worker processing of frozen cohort members.
- Independent Decision Testing (stateless, no database writes).

### Supported rule types

| Rule type | Purpose |
| :--- | :--- |
| `required-field` | Checks whether a required application field is present or satisfies the configured condition |
| `numeric-threshold` | Evaluates numeric application values against a configured threshold |
| `date-condition` | Evaluates date values against a configured date condition |

### Rule evaluation statuses

- `PASS`
- `FAIL`
- `MISSING_INFO`

### Decision recommendations

- `APPROVED`
- `DENIED`
- `ESCALATED`

The evaluator preserves rule-level outcomes and explanations so that the overall recommendation can be examined alongside the underlying conditions. Missing application information is not silently treated as a passing condition.

## 7. Human Review

The human-review process is separate from the automated recommendation.

When a decision requires additional attention, an authorised reviewer can examine the available information and record a review action with a mandatory reason. The original machine recommendation remains preserved.

This separation allows the system to distinguish between the automated evaluation result, the subsequent human review action, and the resulting audit history.

## 8. Policy Governance

Administrators manage policies and their versioned rules through the policy management interface.

Rules are created, validated, and associated with a policy version. The governance model tracks rule status and prevents unvalidated rules from being used in production evaluations.

A candidate policy for simulation is a snapshot of a policy version prepared for isolated testing. It is not activated by the act of creating or running a simulation.

## 9. Policy Change Impact Lab

The Policy Change Impact Lab provides an isolated environment for examining proposed policy changes — evaluating how a candidate policy would affect a selected cohort of historical applications without activating that candidate policy.

### Simulation lifecycle

```text
Administrator selects cohort
          |
          v
Candidate policy prepared
          |
          v
Simulation request validated
          |
          v
Inputs and baseline frozen
          |
          v
Canonical snapshots generated
          |
          v
Simulation run persisted
          |
          v
Worker claims eligible run
          |
          v
Frozen inputs verified
          |
          v
Candidate policy evaluated
          |
          v
Application and rule results persisted
          |
          v
Reconciliation performed
          |
          v
Final simulation status and metrics
```

### Simulation statuses

- `QUEUED`
- `RUNNING`
- `COMPLETED`
- `PARTIAL`
- `FAILED`

A completed run has all cohort members processed successfully. A partial run records a mixture of successful and failed terminal member outcomes. A failed run represents a terminal execution failure. Pending work remains running rather than being incorrectly reported as completed.

## 10. Frozen Inputs and Integrity Verification

The simulation creation process freezes:

- Application input data.
- Baseline recommendation.
- Baseline policy version.
- Baseline evaluation information.
- Candidate policy snapshot.
- Cohort membership.

Canonical snapshot generation produces stable representations and their SHA-256 hashes. The worker verifies the frozen information before evaluation. This integrity check helps detect unexpected changes and prevents altered inputs from being silently accepted for simulation processing.

## 11. Simulation Worker Reliability

The simulation worker is a separate backend execution process responsible for processing eligible simulation runs and their cohort members.

### Claims and concurrency control

Eligible runs are claimed transactionally using PostgreSQL row locking and `SKIP LOCKED`, preventing multiple workers from independently claiming the same eligible run.

### Leases

A worker claim includes a lease that limits how long the worker retains execution ownership without renewal.

### Fencing tokens

Fencing tokens prevent an expired or superseded worker from persisting results after another worker has acquired the work.

### Atomic persistence

Application results, rule results, member status changes, and related audit records are persisted through controlled transactions.

### Failure handling

The worker records processing failures and uses controlled status transitions.

### Reconciliation

After processing, reconciliation examines persisted member and result information, verifies consistency, and calculates aggregate metrics from stored results rather than relying on temporary worker memory.

## 12. Simulation Database Design

Simulation data is stored in dedicated simulation-owned tables, separate from production decision and review records.

| Table | Responsibility |
| :--- | :--- |
| `simulation_runs` | Simulation run information, status, configuration, and aggregate metrics |
| `simulation_cohort_members` | Frozen cohort membership and member-level execution information |
| `simulation_application_results` | Application-level evaluation outcomes |
| `simulation_rule_results` | Individual candidate rule evaluation results |
| `simulation_audit_events` | Simulation lifecycle and execution audit events |

This separation is central to the Policy Change Impact Lab's safety boundary. Simulation execution does not write to production decision tables.

## 13. Administrator Simulation APIs

The backend exposes authenticated administrator operations for simulation management.

The simulation API supports:

- Creating a simulation run.
- Listing simulation runs.
- Retrieving simulation details.
- Inspecting cohort member results.
- Retrieving simulation audit history.

The API validates incoming requests, checks administrator authorisation, and delegates persistence and execution preparation to the relevant backend services. Simulation creation supports idempotency controls to help prevent duplicate requests from creating unintended runs.

## 14. Independent Decision Testing

The Independent Decision Testing panel (Section 3 of the Policy Change Impact Lab) exposes a stateless endpoint: `POST /api/simulations/test-rule`. Access requires administrator authentication.

An administrator supplies:

- `applicantData` — arbitrary key-value applicant fields as JSON.
- `rules` — one or more rule definitions specifying type, field, operator, and threshold.

The endpoint:

1. Validates the request against a strict schema.
2. Forces all supplied rules to `validated` status for the test run.
3. Passes the rules and applicant data directly to the deterministic evaluator.
4. Returns individual rule results (PASS, FAIL, MISSING_INFO), an overall recommendation, and per-rule explanations.

No simulation run is created. No database table is written. No production record is modified.

> **Extended specification:** The `independent-judge-testing/` directory contains a specification for a larger standalone workspace. That extended specification is not implemented and is not part of this submission.

## 15. Auditability and Explainability

The simulation audit trail records important lifecycle events:

- `SIMULATION_REQUESTED`
- `COHORT_FROZEN`
- `EXECUTION_STARTED`
- `SIMULATION_COMPLETED`

Simulation results provide both aggregate metrics and individual application and rule outcomes, making it possible to examine not only the final recommendation but also the conditions that contributed to it.

## 16. Production Safety Boundary

The Policy Change Impact Lab is designed to test proposed policy changes without introducing them into live decision operations.

The simulation workflow:

- Uses frozen application and policy inputs.
- Stores results in simulation-owned tables.
- Does **not** activate candidate policies.
- Does **not** create production decisions.
- Does **not** modify existing production decisions.
- Does **not** create production review actions as a result of simulation processing.

The Independent Decision Testing endpoint is stateless and also writes nothing to the database.

The deterministic evaluation core does not require an external AI service to produce its results.

## 17. Flagship Demonstration Results

The completed flagship demonstration processed a synthetic cohort of 13 applications (Greenleaf Community Innovation Fund, policy version 1, run ID `5b01d17f-b8f9-4a61-ad11-4a808d333517`).

| Measurement | Result |
| :--- | ---: |
| Cohort size | 13 |
| Completed applications | 13 |
| Failed applications | 0 |
| Pending applications | 0 |
| Recommendation changes | 4 |
| Rule evaluations | 78 |
| PASS | 71 |
| FAIL | 3 |
| MISSING_INFO | 4 |

The candidate policy produced:

| Recommendation | Count |
| :--- | ---: |
| APPROVED | 7 |
| DENIED | 3 |
| ESCALATED | 3 |

Four applications changed recommendation: Case 5 APPROVED → ESCALATED, Case 11 ESCALATED → DENIED, Case 12 ESCALATED → APPROVED, Case 13 ESCALATED → APPROVED.

These are results from the synthetic demonstration cohort and should not be interpreted as real-world performance validation.

## 18. Testing and Verification

The project includes automated tests for the decision and simulation components, verified as **9 test files and 63 passing tests**.

Verified test coverage includes:

- Snapshot and input validation.
- Deterministic evaluation.
- Simulation creation and persistence behaviour.
- Worker claims and execution.
- Lease and fencing behaviour.
- Failure handling.
- Reconciliation.
- Integrity verification.
- Administrator API access and validation.
- Independent Decision Testing endpoint behaviour.

Backend type checking and production build verification passed. Frontend type checking and production build verification passed.

See `VERIFICATION.md` for the full verification record.

## 19. Current Implementation Status

The following capabilities are implemented and verified:

- Deterministic decision evaluation.
- Authentication and role-based access.
- Policy Change Impact Lab interface.
- Administrator simulation APIs.
- Frozen simulation inputs and integrity checks.
- Simulation worker execution and persistence.
- Failure handling and reconciliation.
- Simulation audit history.
- Completed 13-application flagship demonstration with 4 recommendation changes.
- Independent Decision Testing panel (`POST /api/simulations/test-rule`).

The `independent-judge-testing/` directory contains a specification for an extended standalone workspace. That extended workspace is not implemented and is not part of this submission.

## 20. Architectural Objective

ExecutionVerifier is designed to make policy-driven decision systems more transparent, testable, and accountable.

Its central architectural contribution is the separation of live decision operations from controlled policy-impact testing, combined with a stateless independent testing path for immediate stakeholder verification.

By preserving frozen inputs, deterministic evaluation, auditable execution, and production isolation, the platform provides a structured way to examine proposed policy changes before they are introduced into operational decision-making.