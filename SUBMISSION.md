# ExecutionVerifier

## An Independent Decision-Verification and Policy-Impact Testing Platform

**Event:** Kiroween 2026
**Project:** ExecutionVerifier

### Project Overview

ExecutionVerifier is a decision-verification platform designed to help organisations understand, test and evaluate the effects of decision rules and policy changes before those changes influence live decisions.

It combines deterministic decision evaluation, policy governance, historical-case simulation, independent rule testing, integrity verification and auditable execution in one controlled environment.

Its central objective is straightforward: organisations should be able to examine the consequences of a proposed policy change before applying it to real-world decision-making.

### The Problem

Organisations increasingly rely on automated rules to support decisions involving eligibility, financial assistance, applications, compliance and access to services.

However, changing a decision rule can produce consequences that are difficult to anticipate.

A seemingly small policy adjustment may change who qualifies, who is rejected or which cases require human review.

Without a controlled way to test those changes against historical cases, organisations risk introducing unintended outcomes into live decision processes.

### Our Solution

ExecutionVerifier provides a controlled environment in which decision rules can be evaluated and proposed policy changes can be tested against historical application data.

The platform separates simulation from production decision-making.

It enables administrators to:

- Evaluate application data against structured decision rules.
- Examine the evidence and conditions behind individual rule outcomes.
- Compare baseline policy outcomes with candidate policy outcomes.
- Measure changes across a historical application cohort.
- Inspect application-level and rule-level simulation results.
- Review an audit trail of simulation activity.
- Verify the integrity of frozen inputs through cryptographic hashes.
- Test independently supplied applicant data against administrator-defined rules.

### Core Capabilities

**1. Deterministic Decision Evaluation**

ExecutionVerifier evaluates application data against structured decision rules. Rule outcomes include PASS, FAIL and MISSING_INFO, while final recommendations include APPROVED, DENIED and ESCALATED.

**2. Policy Governance**

The platform supports policy ingestion and structured rule governance, including rule validation and lifecycle statuses. Evidence passages used to validate extracted rules must correspond to the underlying policy text.

**3. Policy Change Impact Lab**

The Policy Change Impact Lab tests candidate policy rules against a defined cohort of historical applications.

The simulation workflow freezes relevant inputs, verifies their integrity, processes the cohort through deterministic evaluation and records the resulting outcomes.

Worker coordination, leases, fencing, idempotency, failure handling and reconciliation support reliable execution and recovery.

Simulation records are kept separate from live decision-making records. A simulation does not automatically activate a proposed policy or modify production decisions.

**4. Independent Decision Testing**


The application includes an Independent Decision Testing panel that allows an administrator to supply applicant data and define test rules independently of the historical simulation cohort.

For example, an applicant with annual turnover of 750,000 can be evaluated against a minimum turnover threshold of 500,000. The rule passes and the resulting recommendation is APPROVED.

Increasing the threshold to 800,000 causes the rule to fail and the recommendation becomes DENIED.

This testing operation does not create a simulation run or write a decision to the application database.

**5. Auditability and Integrity**

Simulation execution records include auditable events and cryptographic hashes for the candidate policy and cohort manifest. These records support examination of the inputs and results of each simulation.

### Flagship Demonstration

The live demonstration on 3 December 2026 evaluated a candidate policy against 13 synthetic historical application cases in an isolated judge database.

The completed simulation reported:

| Measure | Verified outcome |
|---|---:|
| Applications processed | 13 |
| Completed | 13 |
| Failed | 0 |
| Pending | 0 |
| Rule evaluations | 78 |
| PASS | 71 |
| FAIL | 3 |
| MISSING_INFO | 4 |
| Recommendation changes | 4 |
| Recommendation change rate | 30.77% |

The final recommendation distribution was:

| Recommendation | Applications |
|---|---:|
| APPROVED | 7 |
| DENIED | 3 |
| ESCALATED | 3 |

Four applications changed recommendation under the candidate policy:

- One changed from APPROVED to ESCALATED.
- One changed from ESCALATED to DENIED.
- Two changed from ESCALATED to APPROVED.

The demonstration exposed individual application outcomes, rule-level results, integrity hashes and the simulation audit trail.

These are measured results from a synthetic demonstration dataset, not claims about a real organisation's production portfolio.

### Technical Foundation

ExecutionVerifier is built with:

- TypeScript
- React
- Vite
- Node.js
- Express
- PostgreSQL
- SQLite
- Zod
- Vitest

The deterministic evaluation core does not depend on a live AI service to calculate rule outcomes.

The application includes authenticated API access, administrator and reviewer roles, structured request validation, simulation processing and audit records.

### Safety and Governance

ExecutionVerifier is designed around a critical separation: testing a policy must not itself change production decisions.

The simulation workflow uses frozen inputs and simulation-owned records. Its results do not automatically activate policies or modify live decisions.

Independent Decision Testing is also isolated from simulation-run creation and does not write production decisions.

The flagship demonstration was conducted against a dedicated judge environment using synthetic data.

### Practical Impact

ExecutionVerifier can support organisations that need greater control and transparency when changing automated decision rules.

Potential applications include:

- Financial eligibility and lending assessments.
- Public assistance and social programme administration.
- Insurance eligibility and claims assessment.
- Compliance and regulatory decision workflows.
- Institutional application and approval processes.

Its broader value is the ability to examine policy consequences before implementation, rather than discovering unintended outcomes after deployment.

### Verification

The implementation has been checked through automated backend tests, TypeScript verification, build checks and a live demonstration.

The simulation route test suite most recently passed all 34 tests. The broader simulation test evidence records 63 passing tests across nine test files.

The live demonstration confirmed backend health, administrator access, completed simulation execution, result reconciliation, audit records and independent rule testing.

### Public Judge Access

**Application:** https://decision-trace-beige.vercel.app/

**Backend health:** https://decisiontrace-api.onrender.com/api/health

The public judge demonstration was verified on 3 December 2026. Administrator login, the completed 13-case synthetic simulation, and both passing and failing Independent Decision Testing examples were exercised in a private browser session.

Judges should receive the login credentials privately. The demonstration uses an isolated judge database and synthetic application data; it is not a live production decision service.

Deployment configuration, database identity checks, environment-variable precedence, and troubleshooting are documented in `DEPLOYMENT-RUNBOOK.md`.
### Project Scope

The delivered application includes the deterministic decision-evaluation platform, policy governance, the Policy Change Impact Lab and the Independent Decision Testing panel described in this document.

The Independent Decision Testing panel is part of the delivered application. It is distinct from a separate extended Independent Judge Testing Workspace specification.

The demonstration uses synthetic data and an isolated judge environment. No claim is made that the demonstration constitutes production deployment or validation against a real organisation's portfolio.

### Open Source

ExecutionVerifier is distributed under the MIT License. The repository contains the project source code, implementation documentation, Kiro specifications and verification material.

### Closing Statement

**ExecutionVerifier moves policy evaluation beyond rule inspection into measurable, reproducible and auditable policy-impact testing.**

It gives organisations a controlled way to ask an essential question before changing a live decision system:

*What would this policy change actually do to the cases we have already seen?*

### Demo Video

**YouTube demonstration:** https://youtu.be/wCSoFQe_dCk

The demonstration presents the implemented application, including Independent Decision Testing, the completed 13-case Policy Change Impact simulation, recommendation changes, integrity hashes, and the simulation audit trail.

### How Kiro Was Used

Kiro was used as an AI-assisted development environment for ExecutionVerifier.

The project repository includes Kiro specification artefacts for the core decision platform and the Policy Change Impact Lab. These include requirements, architecture and design material, and implementation task breakdowns.

The specifications provided a structured basis for planning and implementing the application's decision-evaluation and policy-simulation capabilities. Development was iterative, with implementation checks including automated tests, TypeScript verification, build checks, and live demonstration.

The final decision evaluation and simulation processes are deterministic. They do not require a live AI service to calculate rule outcomes.
