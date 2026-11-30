# ExecutionVerifier — System Architecture



## 1. Overview



ExecutionVerifier is a policy-driven decision verification and policy-impact testing platform.



Its architecture separates three important responsibilities:



1\. Deterministic evaluation of application data against structured policy rules.

2\. Human oversight of decisions requiring review.

3\. Isolated simulation of candidate policy changes against frozen historical application data.



The platform is designed to make decision outcomes explainable, preserve evaluation evidence, and allow proposed policy changes to be examined without changing live production decisions.



## 2. Architectural Principles



The system follows these principles:



- **Deterministic evaluation:** Identical inputs and validated rules produce consistent evaluation results.

- **Separation of responsibilities:** Decision evaluation, human review, and policy simulation have distinct responsibilities.

- **Immutable simulation inputs:** Application and policy inputs are frozen when a simulation is created.

- **Integrity verification:** Cryptographic hashes are used to detect changes to frozen simulation inputs.

- **Controlled execution:** Simulation workers use claims, leases, and fencing to coordinate processing.

- **Transactional persistence:** Related simulation results and status changes are persisted together.

- **Auditability:** Important operations and simulation lifecycle events are recorded.

- **Production isolation:** Candidate policy testing does not activate policies or modify production decisions.



## 3. High-Level System Architecture



```text

&#x20;                   ADMINISTRATOR / REVIEWER

&#x20;                             |

&#x20;                             v

&#x20;                    REACT FRONTEND

&#x20;                      VITE / TS

&#x20;                             |

&#x20;                             v

&#x20;                      EXPRESS API

&#x20;                             |

&#x20;             +---------------+---------------+

&#x20;             |               |               |

&#x20;             v               v               v

&#x20;         AUTHENTICATION   DECISION         SIMULATION

&#x20;         AND ROLES        SERVICES         ROUTES

&#x20;                             |               |

&#x20;                             v               v

&#x20;                    DETERMINISTIC       SIMULATION

&#x20;                     EVALUATOR          SERVICES

&#x20;                             |               |

&#x20;                             v               v

&#x20;                      POSTGRESQL DATABASE

&#x20;                             |

&#x20;                             v

&#x20;                   SIMULATION WORKER

&#x20;                             |

&#x20;                             v

&#x20;                    RECONCILIATION

&#x20;                             |

&#x20;                             v

&#x20;                   AUDIT AND RESULTS

```



The frontend communicates with the backend through HTTP APIs. The backend applies authentication, authorization, validation, and service-level processing before accessing persistent data.



The simulation worker operates as a separate backend process rather than as part of the frontend request lifecycle.



## 4. Technology Architecture



| Layer | Technology | Responsibility |

|---|---|---|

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



- **Administrator:** Manages policies and accesses administrative operations, including policy-impact simulations.

- **Reviewer:** Reviews decisions assigned for human attention and records review actions.



JWT authentication protects API access.



Authorization middleware checks the user's role before protected operations are executed.



Request validation is performed before service operations so that invalid input is rejected rather than silently accepted.



## 6. Deterministic Decision Evaluation



The decision evaluator is the core rule-processing component.



It evaluates application data against structured policy rules.



The evaluator is designed to operate independently of database access. It receives rules and application data and returns a structured evaluation.



### Supported rule types



| Rule type | Purpose |

|---|---|

| `required-field` | Checks whether a required application field is present or satisfies the configured condition |

| `numeric-threshold` | Evaluates numeric application values against a configured threshold |

| `date-condition` | Evaluates date values against a configured date condition |



### Rule evaluation statuses



- `PASS`

- `FAIL`

- `MISSING\_INFO`



### Decision recommendations



- `APPROVED`

- `DENIED`

- `ESCALATED`



The evaluator preserves rule-level outcomes and explanations so that the overall recommendation can be examined alongside the underlying conditions.



Missing application information is not silently treated as a passing condition.



## 7. Human Review



The human-review process is separate from the automated recommendation.



When a decision requires additional attention, an authorised reviewer can examine the available information and record a review action with a mandatory reason.



The original machine recommendation remains preserved.



This separation allows the system to distinguish between:



- The automated evaluation result.

- The subsequent human review action.

- The resulting audit history.



## 8. Policy Change Impact Lab



The Policy Change Impact Lab provides an isolated environment for examining proposed policy changes.



Its purpose is to evaluate how a candidate policy would affect a selected cohort of historical applications without activating that candidate policy.



### Simulation lifecycle



```text

Administrator selects cohort

&#x20;         |

&#x20;         v

Candidate policy prepared

&#x20;         |

&#x20;         v

Simulation request validated

&#x20;         |

&#x20;         v

Inputs and baseline frozen

&#x20;         |

&#x20;         v

Canonical snapshots generated

&#x20;         |

&#x20;         v

Simulation run persisted

&#x20;         |

&#x20;         v

Worker claims eligible run

&#x20;         |

&#x20;         v

Frozen inputs verified

&#x20;         |

&#x20;         v

Candidate policy evaluated

&#x20;         |

&#x20;         v

Application and rule results persisted

&#x20;         |

&#x20;         v

Reconciliation performed

&#x20;         |

&#x20;         v

Final simulation status and metrics

```



### Simulation statuses



The simulation lifecycle supports:



- `QUEUED`

- `RUNNING`

- `COMPLETED`

- `PARTIAL`

- `FAILED`



A completed run has all cohort members processed successfully.



A partial run records a mixture of successful and failed terminal member outcomes.



A failed run represents a terminal execution failure.



Pending work remains running rather than being incorrectly reported as completed.



## 9. Frozen Inputs and Integrity Verification



Simulation results must be based on the inputs captured when the run was created.



The simulation creation process freezes relevant information, including:



- Application input data.

- Baseline recommendation.

- Baseline policy version.

- Baseline evaluation information.

- Candidate policy snapshot.

- Cohort membership.



Canonical snapshot generation produces stable representations of relevant data and their SHA-256 hashes.



The worker verifies the frozen information before relying on it for evaluation.



This helps detect unexpected changes to simulation inputs and prevents a simulation from silently evaluating altered data.



The simulation records retain the information required to explain what was evaluated.



## 10. Simulation Worker Reliability



The simulation worker is a separate backend execution process.



It is responsible for processing eligible simulation runs and their cohort members.



The worker architecture includes:



### Claims and concurrency control



Eligible runs are claimed transactionally using PostgreSQL row locking and `SKIP LOCKED`.



This prevents multiple workers from independently claiming the same eligible run.



### Leases



A worker claim includes a lease that limits how long the worker retains execution ownership without renewal.



### Fencing tokens



Fencing tokens help prevent an expired or superseded worker from persisting results after another worker has acquired the work.



### Atomic persistence



Application results, rule results, member status changes, and related audit records are persisted through controlled transactions.



### Failure handling



The worker records processing failures and uses controlled status transitions.



### Reconciliation



After processing, reconciliation examines persisted member and result information.



It verifies consistency and calculates aggregate metrics from stored results rather than relying only on temporary worker memory.



These controls support reliable execution, recovery, and auditable simulation outcomes.



## 11. Simulation Database Design



Simulation data is stored in dedicated simulation-owned tables.



| Table | Responsibility |

|---|---|

| `simulation\_runs` | Stores simulation run information, status, configuration, and aggregate metrics |

| `simulation\_cohort\_members` | Stores frozen cohort membership and member-level execution information |

| `simulation\_application\_results` | Stores application-level evaluation outcomes |

| `simulation\_rule\_results` | Stores individual candidate rule evaluation results |

| `simulation\_audit\_events` | Stores simulation lifecycle and execution audit events |



The simulation tables are separate from the existing production decision and review records.



This separation is central to the Policy Change Impact Lab's safety boundary.



## 12. Administrator Simulation APIs



The backend exposes authenticated administrator operations for simulation management.



The simulation API supports:



- Creating a simulation run.

- Listing simulation runs.

- Retrieving simulation details.

- Inspecting cohort member results.

- Retrieving simulation audit history.



The API validates incoming requests, checks administrator authorization, and delegates persistence and execution preparation to the relevant backend services.



Simulation creation also supports idempotency controls to help prevent duplicate requests from creating unintended runs.



## 13. Auditability and Explainability



ExecutionVerifier preserves information needed to inspect decision and simulation behaviour.



The simulation audit trail records important lifecycle events, including:



- `SIMULATION\_REQUESTED`

- `COHORT\_FROZEN`

- `EXECUTION\_STARTED`

- `SIMULATION\_COMPLETED`



Simulation results provide both aggregate metrics and individual application and rule outcomes.



This makes it possible to examine not only the final recommendation but also the conditions that contributed to it.



## 14. Production Safety Boundary



The Policy Change Impact Lab is designed to test proposed policy changes without introducing them into live decision operations.



The simulation workflow:



- Uses frozen application and policy inputs.

- Stores results in simulation-owned tables.

- Does not activate candidate policies.

- Does not create production decisions.

- Does not modify existing production decisions.

- Does not create production review actions as a result of simulation processing.



Simulation execution is therefore distinct from the normal application decision workflow.



The deterministic evaluation and simulation core does not require an external AI service to produce its results.



## 15. Flagship Demonstration Results



The completed flagship demonstration processed a synthetic cohort of eight applications.



| Measurement | Result |

|---|---:|

| Cohort size | 8 |

| Completed applications | 8 |

| Failed applications | 0 |

| Pending applications | 0 |

| Recommendation changes | 0 |

| Rule evaluations | 48 |

| PASS | 40 |

| FAIL | 6 |

| MISSING\_INFO | 2 |



The candidate policy produced:



| Recommendation | Count |

|---|---:|

| APPROVED | 2 |

| DENIED | 4 |

| ESCALATED | 2 |



No recommendation changed across the eight applications in this demonstration.



These are results from the synthetic demonstration cohort and should not be interpreted as real-world performance validation.



## 16. Testing and Verification



The project includes automated tests for the decision and simulation components.



Verified simulation test coverage includes:



- Snapshot and input validation.

- Deterministic evaluation.

- Simulation creation and persistence behaviour.

- Worker claims and execution.

- Lease and fencing behaviour.

- Failure handling.

- Reconciliation.

- Integrity verification.

- Administrator API access and validation.



The simulation test suite was verified with nine test files and 63 passing tests.



Backend type checking and build verification also passed. Frontend type checking and production build verification passed.



See `VERIFICATION.md` for the verification record.



## 17. Current Implementation Status



The following capabilities are implemented and verified:



- Deterministic decision evaluation.

- Authentication and role-based access.

- Policy Change Impact Lab interface.

- Administrator simulation APIs.

- Frozen simulation inputs and integrity checks.

- Simulation worker execution and persistence.

- Failure handling and reconciliation.

- Simulation audit history.

- Completed eight-application flagship demonstration.



The **Independent Judge Testing Workspace** is a planned additional capability. It is not yet implemented or verified and is not represented as a completed feature.



## 18. Architectural Objective



ExecutionVerifier is designed to make policy-driven decision systems more transparent, testable, and accountable.



Its central architectural contribution is the separation of live decision operations from controlled policy-impact testing.



By preserving frozen inputs, deterministic evaluation, auditable execution, and production isolation, the platform provides a structured way to examine proposed policy changes before they are introduced into operational decision-making.
