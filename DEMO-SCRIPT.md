# ExecutionVerifier — 3-Minute Competition Demo

**Target duration:** 2 minutes 15 seconds
**Hard limit:** 3 minutes
**Format:** One continuous screen recording with narration

## 1. Opening and Dashboard

**Time: 0:00–0:20**

**Show:** Open the application dashboard and Policy Change Impact Lab.

**Say:**

"ExecutionVerifier helps organisations verify automated decisions and understand the consequences of changing policy rules before those changes affect live operations. It combines deterministic evaluation, policy-impact simulation, and independent rule testing."

## 2. Completed Simulation

**Time: 0:20–1:10**

**Show:** Open the completed flagship simulation. Display its status and summary metrics.

**Say:**

"This completed demonstration evaluated 13 synthetic historical applications. All 13 completed successfully, with zero failures.

The candidate policy changed four recommendations, a change rate of 30.77%.

The evaluation produced 71 PASS results, three FAIL results, and four MISSING_INFO results across 78 rule evaluations.

Administrators can also inspect individual application outcomes and compare baseline recommendations with candidate recommendations."

## 3. Independent Decision Testing

**Time: 1:10–1:45**

**Show:** Open Independent Decision Testing. Show the two already demonstrated threshold outcomes.

**Say:**

"ExecutionVerifier also supports independent rule testing.

Here, an applicant with annual turnover of 750,000 passes a threshold of 500,000 and receives APPROVED.

When the threshold increases to 800,000, the same applicant fails and receives DENIED.

This test does not create a simulation run or write to the database."

## 4. Auditability and Closing

**Time: 1:45–2:15**

**Show:** Display the simulation audit events, then return to the completed simulation summary.

**Say:**

"Every simulation preserves its lifecycle audit events and integrity evidence. Testing a candidate policy does not activate it or automatically change production decisions.

ExecutionVerifier makes policy-driven decisions more transparent, testable, explainable, and accountable."

## Recording Instructions

- Use the existing completed simulation: `5b01d17f-b8f9-4a61-ad11-4a808d333517`.
- Use the existing Independent Decision Testing demonstration results.
- Do not create another simulation or restart the worker.
- Prepare the relevant screens before recording.
- Avoid opening unrelated menus or searching for information during recording.
- Keep navigation and screen transitions within the allocated time.
- Do not expose passwords, credentials, or database connection details.
- Keep the final exported video below 3 minutes.