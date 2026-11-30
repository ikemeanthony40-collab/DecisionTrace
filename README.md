# ExecutionVerifier

**An independent decision-verification and policy-impact testing platform.**

ExecutionVerifier is a policy-driven decision platform that evaluates applications against structured policy rules, produces explainable recommendations, and provides a controlled human-review process for cases requiring additional attention.

It also provides a Policy Change Impact Lab for testing proposed policy changes against frozen historical application data. This allows administrators to examine the potential effects of alternative rules without activating the candidate policy or changing existing production decisions.

The system separates automated recommendations from human review decisions and maintains an auditable record of relevant activities.

## The Problem

Organisations make important decisions using policies, eligibility criteria, and operational rules. However, changing those rules can have consequences that are difficult to anticipate.

A proposed policy change may alter who qualifies, who is rejected, or which cases require human review. Organisations need a way to examine these effects before introducing changes into live operations.

ExecutionVerifier addresses this challenge through deterministic rule evaluation, explainable results, and isolated policy-impact simulations.

## The Solution

ExecutionVerifier provides two principal capabilities:

1. **Decision verification:** Evaluate application data against structured policy rules and produce deterministic, explainable recommendations.
2. **Policy impact testing:** Freeze a historical application cohort and evaluate it against a candidate policy snapshot in an isolated simulation environment.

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
5. An authorised reviewer can review an escalated decision and record an action with a reason.
6. The original machine recommendation remains preserved, while review outcomes and audit records are stored separately.

### Policy Change Impact Lab

1. An administrator selects historical applications for a simulation cohort.
2. The system freezes the selected application inputs and relevant baseline information.
3. The administrator prepares a candidate policy snapshot.
4. The simulation evaluates the frozen applications against the candidate rules.
5. The system persists application-level results, rule-level results, and simulation audit events.
6. Reconciliation verifies execution consistency and calculates the final metrics.
7. The administrator can inspect the results without activating the candidate policy.

## Flagship Demonstration

The completed demonstration uses a synthetic cohort of eight historical applications.

| Metric | Demonstration result |
|---|---:|
| Applications processed | 8 |
| Completed | 8 |
| Failed | 0 |
| Pending | 0 |
| Recommendation changes | 0 |
| Rule evaluations | 48 |
| PASS results | 40 |
| FAIL results | 6 |
| MISSING_INFO results | 2 |

The eight applications produced the following recommendations under the candidate policy:

| Recommendation | Applications |
|---|---:|
| APPROVED | 2 |
| DENIED | 4 |
| ESCALATED | 2 |

In this demonstration, the candidate policy produced no recommendation changes across the eight applications.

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
git clone <YOUR-REPOSITORY-URL> ExecutionVerifier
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

ADMIN_USERNAME=admin
ADMIN_PASSWORD=replace_with_a_strong_password_at_least_12_characters

REVIEWER_USERNAME=reviewer
REVIEWER_PASSWORD=replace_with_a_different_strong_password_at_least_12_characters
```

Important:

- `JWT_SECRET` must contain at least 32 characters.
- Account passwords must contain at least 12 characters.
- `DATABASE_URL` must point to a PostgreSQL database.
- Keep database credentials and secret values private.
- `ADMIN_USERNAME` and `REVIEWER_USERNAME` are optional; the application uses default usernames if they are omitted.
- Do not commit `.env` or expose its contents.
- The backend loads the root `.env` file when started from its package directory.

## Database Setup

ExecutionVerifier uses PostgreSQL for application persistence.

Before starting the application with a new database:

1. Provision a dedicated PostgreSQL database.
2. Configure its connection string in the root `.env` file.
3. Install the required base application schema using the approved database setup procedure.
4. Verify that the required application tables exist before starting the application.
5. Initialise demo data only when using a dedicated, newly provisioned demonstration database.

**Important setup limitation:** The current repository contains an exported base schema creation function, but no verified application startup call or package script that invokes it. The simulation migration runner is specifically guarded for the development test database and must not be treated as a general-purpose production installation command.

The backend `seed` command writes application data. It is not a schema migration or a read-only verification command. Do not run it against a production, recovery, or existing application database.

## Running the Application

From the project root:

```powershell
pnpm dev
```

The frontend and backend development servers start in parallel.

Open the frontend:

**http://127.0.0.1:5173**

The backend API runs at:

**http://localhost:3001**

Health check:

**http://localhost:3001/api/health**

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

The backend test suite includes decision evaluation, simulation processing, integrity verification, persistence behaviour, worker operations, reconciliation, and HTTP route behaviour.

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
- Completed eight-application flagship demonstration.

**Independent Judge Testing Workspace:** This is a planned additional capability. It is not yet implemented or verified and should not be considered part of the currently completed demonstration.

## Project Objective

ExecutionVerifier aims to make policy-driven decisions more transparent, testable, and accountable.

By allowing organisations to examine proposed policy changes against frozen historical application data before implementation, the platform supports more informed policy decisions while preserving the separation between simulation and live operations.