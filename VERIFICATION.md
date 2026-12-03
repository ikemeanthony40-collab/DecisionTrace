# ExecutionVerifier — Verification Record

**Project:** ExecutionVerifier
**Verification date:** 3 December 2026
**Purpose:** Record the implementation checks, test results, live demonstration evidence, integrity information, and known limitations of the project.

## 1. Verification Summary

The deterministic decision evaluation core, administrator simulation APIs, Policy Change Impact Lab, Independent Decision Testing panel, and flagship demonstration have been implemented and verified to the extent recorded below.

| Area | Recorded result |
|---|---|
| Simulation and decision test suite | 9 test files; 63 tests passed |
| Backend typecheck | Passed |
| Backend build | Passed |
| Frontend typecheck | Passed |
| Frontend build | Passed |
| Administrator simulation APIs | Route behaviour covered by the simulation test suite |
| Policy Change Impact Lab | Browser workflow verified |
| Independent Decision Testing | Browser workflow verified |
| Flagship simulation | Completed successfully: 13 of 13 synthetic applications |
| Simulation failures | 0 |
| Recommendation changes | 4 |

These results describe the checks actually performed. They should not be interpreted as a claim that every possible deployment environment or production scenario has been tested.

## 2. Simulation Engine Verification

The simulation engine was tested for:

- Frozen application and policy inputs.
- Canonical snapshot creation and hash verification.
- Candidate policy integrity.
- Cohort manifest integrity.
- Worker claiming, leases, and fencing.
- Successful and failed member persistence.
- Idempotent processing.
- Run reconciliation and terminal status handling.
- Recovery and integrity checks for previously processed members.

The recorded automated test suite completed with **9 test files and 63 passing tests**.

## 3. Administrator API Verification

The administrator simulation routes were tested for:

- Administrator access.
- Reviewer access restrictions.
- Request validation.
- Idempotency handling.
- Simulation creation and listing.
- Simulation detail and member results.
- Audit event retrieval.
- Not-found and error handling.

The simulation route tests are included in the recorded simulation test suite. The results above do not claim a separate, additional test count.

## 4. Frontend Verification

The application was opened and checked in the browser.

Verified Policy Change Impact Lab workflow elements included:

- Loading the available policy and its rules.
- Selecting historical application cases.
- Reviewing and editing the candidate policy snapshot.
- Creating a simulation request.
- Viewing simulation runs.
- Opening simulation details.
- Inspecting member-level results and audit events.

The Independent Decision Testing panel was also exercised in the browser. It accepts applicant data and a rule for independent evaluation without creating a simulation run.

The frontend typecheck and production build passed.

## 5. Flagship Demonstration Evidence

The flagship demonstration was performed live on 3 December 2026 using a dedicated, isolated judge database in the ExecutionVerifier-Judge Neon project.

The demonstration used **13 synthetic historical application cases** under the Greenleaf Community Innovation Fund policy, version 1.

**Completed run ID:**

`5b01d17f-b8f9-4a61-ad11-4a808d333517`

**Recorded run outcome:**

| Measure | Result |
|---|---:|
| Total cohort members | 13 |
| Completed | 13 |
| Failed | 0 |
| Pending | 0 |
| Recommendation changes | 4 |
| Comparable baseline cases | 13 |
| Recommendation change rate | 30.77% |
| Rule evaluations | 78 |

**Rule evaluation results:**

| Result | Count |
|---|---:|
| PASS | 71 |
| FAIL | 3 |
| MISSING_INFO | 4 |

**Final recommendations:**

| Recommendation | Count |
|---|---:|
| APPROVED | 7 |
| DENIED | 3 |
| ESCALATED | 3 |

Four applications received a different recommendation under the candidate policy compared with the baseline:

- Case 5: APPROVED to ESCALATED.
- Case 11: ESCALATED to DENIED.
- Case 12: ESCALATED to APPROVED.
- Case 13: ESCALATED to APPROVED.

The completed run displayed four audit events:

1. SIMULATION_REQUESTED
2. COHORT_FROZEN
3. EXECUTION_STARTED
4. SIMULATION_COMPLETED

The worker processed all 13 cohort members, with zero failures. The run reached the COMPLETED state and was successfully finalized.

The demonstration data is synthetic. It is not evidence of validation against a live organisation's production portfolio.

## 6. Independent Decision Testing Verification

The Independent Decision Testing panel was exercised separately from the cohort simulation workflow.

The test used the following synthetic applicant data:

- Applicant: Acme Ventures Ltd.
- Annual turnover: 750,000.
- Years trading: 4.
- Incorporation date: 15 March 2020.
- Applicant category: SME.
- Outstanding CCJs: false.

The annual-turnover rule was tested twice:

**First evaluation:** The rule required annual turnover to be greater than or equal to 500,000.

- Observed value: 750,000.
- Rule result: PASS.
- Recommendation: APPROVED.

**Second evaluation:** The threshold was changed to 800,000.

- Observed value: 750,000.
- Rule result: FAIL.
- Recommendation: DENIED.
- Explanation: `750000 does not satisfy threshold >= 800000.`

This demonstrated that an administrator can test the effect of a rule change independently without creating a cohort simulation run.

The endpoint is `POST /api/simulations/test-rule`. It requires administrator authentication, evaluates the supplied inputs in memory, and does not write to the database.

## 7. Integrity Evidence

The completed flagship run recorded the following SHA-256 hashes.

**Candidate policy hash**

`75a8402354f845a3e9cdd612436a1278c623d2ca68029fd5b432529f12b1bffd`

**Cohort manifest hash**

`809aa2fb39b8c3b768e9fed512f772c0d56d5d0cf47f7a35571dcd1468ce8f9b`

These SHA-256 hashes identify the candidate policy snapshot and frozen cohort manifest recorded for this simulation run. They provide integrity evidence for the inputs used during execution.

## 8. Production Safety Verification

The flagship demonstration was performed using a dedicated, isolated judge database in the ExecutionVerifier-Judge Neon project.

The simulation workflow keeps its execution records separate from production decision-making.

The simulation workflow did not:

- Activate a production policy.
- Create or change a production decision.
- Modify production review outcomes.
- Use simulation results to automatically change live decisions.

Independent Decision Testing also operates without database writes.

The deterministic decision evaluation core does not require a live AI service or network call to calculate its rule outcomes.

The demonstration results are based on synthetic application data and must not be represented as production validation.

## 9. Known Limitations and Pending Work

The following items must remain clearly distinguished from completed and verified functionality:

1. **Extended Independent Judge Testing Workspace:** The separate extended workspace specification and implementation instructions have been prepared. That workspace itself has not been implemented or verified. This is distinct from the implemented and demonstrated Independent Decision Testing panel described in Section 6.

2. **Fresh database setup:** A complete, verified clean-install database initialization procedure has not yet been wired into the project scripts. The isolated demonstration database was prepared separately.

3. **Production validation:** The flagship demonstration uses synthetic cases. No claim of live production portfolio validation is made.

4. **Deployment scope:** The public Vercel and Render judge demonstration deployment was verified on 3 December 2026, including health, administrator login, the completed 13-case simulation, and Independent Decision Testing. This verifies the judge demonstration environment, not a production decision deployment.

5. **Frontend automated tests:** No frontend automated test suite is claimed in this verification record.

## 10. Overall Assessment

ExecutionVerifier's core deterministic evaluation, policy-impact simulation, and Independent Decision Testing functionality has been implemented and verified through automated checks and a live demonstration.

The separate extended Independent Judge Testing Workspace and a fully automated clean-install database setup remain documented limitations. These limitations do not change the verified results reported in this record.