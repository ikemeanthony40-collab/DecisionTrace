# ExecutionVerifier

**An independent decision-verification and policy-impact testing platform.**

ExecutionVerifier is a policy-driven decision platform that evaluates applications against structured policy rules, produces explainable recommendations, and provides a controlled human-review process for cases requiring additional attention.

It also provides a Policy Change Impact Lab for testing proposed policy changes against frozen historical application data. This allows administrators to examine the potential effects of alternative rules without activating the candidate policy or changing existing production decisions.

The system separates automated recommendations from human review decisions and maintains an auditable record of relevant activities.

## The Problem

Organisations make important decisions using policies, eligibility criteria, and operational rules. However, changing those rules can have consequences that are difficult to anticipate.

A proposed policy change may alter who qualifies, who is rejected, or which cases require human review. Organisations need a way to examine these effects before introducing changes into live operations.

ExecutionVerifier addresses this challenge through deterministic rule evaluation, explainable results, isolated policy-impact simulations, and an Independent Decision Testing panel for immediate stakeholder verification.

## The Solution

ExecutionVerifier provides three principal capabilities:

1. **Decision verification:** Evaluate application data against structured policy rules and produce deterministic, explainable recommendations.
2. **Policy impact testing:** Freeze a historical application cohort and evaluate it against a candidate policy snapshot in an isolated simulation environment.
3. **Independent Decision Testing:** Test judge-supplied applicant data and rules immediately — without creating a simulation run or modifying any production record — and view PASS, FAIL, and MISSING_INFO results on demand.

Simulation results are stored separately from production decision records. A simulation does not activate a candidate policy or create or modify production decisions.

## Key Features

- **Policy management:** Manage policies and their versioned rules.
- **Rule-based evaluation:** Evaluate application data against structured policy conditions.
- **Deterministic recommendations:** Produce `APPROVED`, `DENIED`, or `ESCALATED` outcomes.
- **Evidence snapshots:** Preserve the policy-rule evidence used during evaluation.
- **Human review:** Allow authorised reviewers to review escalated decisions and record actions with reasons.
- **Audit history:** Preserve important system, review, and simulation events.
- **Role-based access:** Separate administrator and reviewer permissions.
- **Policy Change Impact Lab:** Test candidate policy snapshots against frozen historical application cohorts.
- **Simulation integrity:** Verify frozen inputs and snapshots using cryptographic hashes.
- **Worker reliability:** Use controlled execution, leases, fencing, persistence, and reconciliation to manage simulation processing.
- **Explainable simulation results:** Inspect individual application outcomes, rule results, and aggregate metrics.
- **Independent Decision Testing:** Stateless rule evaluation panel for immediate stakeholder verification without side effects.
- **Production separation:** Keep simulation records separate from live policy and decision operations.

## How It Works

### Decision evaluation

1. An administrator manages a policy and its rules.
2. An application is submitted.
3. ExecutionVerifier evaluates the application data against the applicable validated rules.
4. The system records a recommendation:
   - `APPROVED` when applicable validated rules pass.
   - `DENIED` when a validated rule fails and no missing information requires escalation.
   - `ESCALATED` when information is missing or a rule requires human attention.
5. An authorised reviewer can review an escalated decision and record an action with a mandatory reason.
6. The original machine recommendation remains preserved, while review outcomes and audit records are stored separately.

### Policy Change Impact Lab

1. An administrator selects historical applications for a simulation cohort.
2. The system freezes the selected application inputs and relevant baseline information.
3. The administrator prepares a candidate policy snapshot.
4. The simulation evaluates the frozen applications against the candidate rules.
5. The system persists application-level results, rule-level results, and simulation audit events.
6. Reconciliation verifies execution consistency and calculates the final metrics.
7. The administrator can inspect the results without activating the candidate policy.

### Independent Decision Testing

The Policy Change Impact Lab includes an **Independent Decision Testing** panel (Section 3 of the lab interface).

An administrator supplies applicant data as JSON and defines one or more rules. The panel sends the request to `POST /api/simulations/test-rule` and displays the full rule-evaluation results immediately.

This endpoint:
- Forces all supplied rules to `validated` status for the test.
- Runs the same deterministic evaluator used in production simulations.
- Returns individual rule results (PASS, FAIL, MISSING_INFO), an overall recommendation, and detailed explanations.
- Does **not** create a simulation run, write to any simulation table, or modify any production record.

This allows administrators and judges to verify how specific rules would evaluate a given applicant without any effect on live data.

> **Note:** The `independent-judge-testing/` directory in this repository contains an extended specification prepared for a potential future workspace. That extended specification is **not** implemented and is not part of this submission. The implemented feature is the Independent Decision Testing panel described above.

## Flagship Demonstration

The completed demonstration evaluated a candidate policy against a synthetic cohort of 13 historical applications (Greenleaf Community Innovation Fund, policy version 1).

| Metric | Demonstration result |
|---|---:|
| Applications processed | 13 |
| Completed | 13 |
| Failed | 0 |
| Pending | 0 |
| Recommendation changes | 4 |
| Rule evaluations | 78 |
| PASS results | 71 |
| FAIL results | 3 |
| MISSING_INFO results | 4 |

The 13 applications produced the following recommendations under the candidate policy:

| Recommendation | Applications |
|---|---:|
| APPROVED | 7 |
| DENIED | 3 |
| ESCALATED | 3 |

The candidate policy produced **4 recommendation changes (30.77%)**: Case 5 APPROVED→ESCALATED, Case 11 ESCALATED→DENIED, Case 12 ESCALATED→APPROVED, Case 13 ESCALATED→APPROVED.

These figures describe the synthetic demonstration cohort only. They are not evidence of performance on a real-world population.

## Technology Stack

| Area | Technology |
|---|---|
| Frontend | React, TypeScript, Vite |
| Backend | Node.js, Express 5, TypeScript |
| Database | PostgreSQL |
| Database driver | `pg` |
| Authentication | JSON Web Tokens |
| Password hashing | `bcryptjs` |
| Validation | Zod |
| Automated testing | Vitest |
| Package management | pnpm |
| Development environment | Kiro IDE |

## Architecture Overview

ExecutionVerifier separates application decision operations from policy-impact simulation operations.

The decision evaluation service provides deterministic rule evaluation. The simulation service uses frozen application and policy snapshots and delegates candidate evaluation to the existing deterministic evaluator.

The Independent Decision Testing panel reuses the same deterministic evaluator in a stateless, side-effect-free path exposed at `POST /api/simulations/test-rule`.

The simulation workflow uses separate simulation-owned database tables for:

- Simulation runs
- Cohort members
- Application results
- Rule results
- Simulation audit events

The simulation workflow includes input integrity verification, controlled worker execution, persistence, failure handling, and reconciliation.

The architecture is designed so that testing a candidate policy does not require activating that policy or modifying production decision records.

See [ARCHITECTURE.md](ARCHITECTURE.md) for further technical details.

## Project Structure

```text
Kiroween2026/
|
|-- .kiro/
|   `-- specs/
|
|-- packages/
|   |-- backend/
|   |   |-- src/
|   |   |   |-- auth/
|   |   |   |-- db/
|   |   |   |-- decisions/
|   |   |   |-- policies/
|   |   |   `-- simulations/
|   |   |
|   |   |-- tests/
|   |   `-- package.json
|   |
|   `-- frontend/
|       |-- src/
|       `-- package.json
|
|-- README.md
|-- ARCHITECTURE.md
|-- DEMO-SCRIPT.md
|-- VERIFICATION.md
|-- SUBMISSION.md
|-- package.json
|-- pnpm-lock.yaml
`-- pnpm-workspace.yaml
```

The `.kiro` directory contains project specifications used during development.

The `independent-judge-testing/` directory contains an extended specification that was prepared but not implemented. It is not part of this submission.

## Prerequisites

Install the following before setting up the project:

- Node.js
- pnpm
- Git
- PostgreSQL

The project uses pnpm workspaces to manage its frontend and backend packages.

## Installation

Clone the repository using its current Git repository URL:

```powershell
git clone https://github.com/ikemeanthony40-collab/DecisionTrace ExecutionVerifier
cd ExecutionVerifier
```

Install dependencies:

```powershell
pnpm install
```

## Environment Configuration

Create a `.env` file in the project root directory.

Configure the following values, replacing the examples with your own credentials and database details:

```env
PORT=3001
DATABASE_URL=postgresql://USER:PASSWORD@HOST:5432/DATABASE?sslmode=require
JWT_SECRET=replace_with_a_random_secret_at_least_32_characters_long

ADMIN_USERNAME=choose_an_admin_username
ADMIN_PASSWORD=replace_with_a_strong_password_at_least_12_characters

REVIEWER_USERNAME=choose_a_reviewer_username
REVIEWER_PASSWORD=replace_with_a_different_strong_password_at_least_12_characters
```

Important:

- `JWT_SECRET` must contain at least 32 characters.
- Account passwords must contain at least 12 characters.
- `DATABASE_URL` must point to a PostgreSQL database.
- Keep database credentials and secret values private.
- Do not commit `.env` or expose its contents.
- The backend loads the root `.env` file when started from its package directory.
- `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `REVIEWER_USERNAME`, and `REVIEWER_PASSWORD` are read when accounts are **created during seeding**. Changing these variables after accounts have already been created does not update the stored credentials. To log in, use the credentials that matched these variables at the time the accounts were seeded — not necessarily the values currently in `.env`.

## Database Setup

ExecutionVerifier uses PostgreSQL for application persistence.

**Important limitation:** This repository does not currently provide a verified, complete fresh-database provisioning procedure. Setting up a new installation requires a separately verified schema-provisioning process before the application can start. No migration commands, schema creation commands, or seed commands are documented here, because none have been verified as a complete and safe general-purpose installation path.

Before attempting to run the application against a new database, verify independently that:

1. A dedicated PostgreSQL database has been provisioned.
2. The required application schema exists in that database.
3. The necessary user accounts and demo data have been created through a verified provisioning process.

Do not use the backend `seed` command against a production, recovery, or existing application database. It writes application data and is not a schema migration or a read-only verification command.

## Running the Application

From the project root:

```powershell
pnpm dev
```

The frontend and backend development servers start in parallel.

## Accessing the Application

Open the frontend in a browser:

**http://127.0.0.1:5173**

Log in using the credentials that match the accounts present in the database. These are the username and password values that were active in `.env` when the accounts were created. If the `.env` values have changed since accounts were seeded, use the original values — the application validates credentials against what is stored in the database, not against the current environment variables.

The backend API runs at:

**http://localhost:3001**

Health check (no authentication required):

**http://localhost:3001/api/health**

### Finding the Policy Change Impact Lab

After logging in as an administrator:

1. Navigate to the **Policy Change Impact Lab** section of the interface.
2. The lab contains three sections:
   - **Section 1 — Simulation Setup:** Select historical applications and prepare a candidate policy snapshot.
   - **Section 2 — Simulation Runs:** View completed and in-progress simulation runs with their aggregate metrics.
   - **Section 3 — Independent Decision Testing:** Supply applicant data as JSON, define one or more rules, and test them immediately without creating a simulation run.

## Automated Tests

Run the workspace test command from the project root:

```powershell
pnpm test
```

Run type checking:

```powershell
pnpm typecheck
```

Run the production build:

```powershell
pnpm build
```

The backend test suite includes decision evaluation, simulation processing, integrity verification, persistence behaviour, worker operations, reconciliation, HTTP route behaviour, and Independent Decision Testing.

## Simulation Worker

The simulation worker is a separate backend process.

Its execution requires the appropriate worker environment configuration, including:

- `SIMULATION_WORKER_ID`
- `SIMULATION_LEASE_SECONDS`

The worker is designed to perform a controlled processing pass and exit. It should only be started when there are authorised simulation runs ready for processing.

Do not start workers against production data or use the worker command as a general application startup command.

## Security and Operational Boundaries

ExecutionVerifier is designed around controlled decision operations and isolated simulation execution.

- Administrators and reviewers have separate permissions.
- API requests are validated before processing.
- Simulation inputs are frozen and integrity-checked.
- Simulation results are stored in simulation-owned tables.
- Candidate policy snapshots are not automatically activated.
- Simulation execution does not create or modify production decisions.
- Simulation audit events preserve relevant execution history.
- Independent Decision Testing is stateless and writes nothing to the database.
- Deterministic evaluation does not depend on an external AI service.

## Current Development Status

The following capabilities have been implemented and verified:

- Deterministic policy-rule evaluation.
- Administrator and reviewer access controls.
- Policy Change Impact Lab interface.
- Simulation creation and inspection APIs.
- Frozen simulation inputs and integrity checks.
- Worker execution and persistence.
- Failure handling and reconciliation.
- Completed 13-application flagship demonstration with 4 recommendation changes.
- **Independent Decision Testing** panel (`POST /api/simulations/test-rule`) in Section 3 of the Policy Change Impact Lab.

**Extended Independent Judge Testing Workspace:** The `independent-judge-testing/` directory contains a specification for a larger standalone workspace. That extended workspace has not been implemented and is not part of this submission. It is distinct from the implemented Independent Decision Testing panel described above.

## Project Objective

ExecutionVerifier aims to make policy-driven decisions more transparent, testable, and accountable.

By allowing organisations to examine proposed policy changes against frozen historical application data before implementation, and by providing an Independent Decision Testing panel for immediate rule verification, the platform supports more informed policy decisions while preserving the separation between simulation and live operations.

## Public Judge Demonstration

**Judge application:** https://decision-trace-beige.vercel.app/

**Backend health check:** https://decisiontrace-api.onrender.com/api/health

The public judge deployment was verified on 3 December 2026. The application loaded in a private browser session, administrator login succeeded, the completed 13-case synthetic simulation was visible, and Independent Decision Testing returned the expected passing and failing threshold results.

Judges must receive login credentials through a private channel. Do not publish passwords or database credentials in this repository.

The public demonstration uses a dedicated isolated judge database and synthetic cases. It is not a live production decision service.

For deployment topology, environment-variable precedence, database identity checks, judge access, and login troubleshooting, see [DEPLOYMENT-RUNBOOK.md](DEPLOYMENT-RUNBOOK.md).

## Demo Video

The project demonstration is available on YouTube:

https://youtu.be/wCSoFQe_dCk

The video demonstrates decision testing, policy-impact simulation, simulation results, and auditability.

## Development with Kiro

Kiro was used as an AI-assisted development environment during the development of ExecutionVerifier.

The repository preserves the specification artefacts used to guide the work, including requirements, design documents, and implementation tasks for the core decision platform and the Policy Change Impact Lab.

The development process used these specifications to structure implementation work and refine the application. The delivered system was then checked through automated tests, type verification, build checks, and live demonstration.

The decision evaluation and policy simulation logic are deterministic application functionality; their rule outcomes do not depend on a live AI service.
