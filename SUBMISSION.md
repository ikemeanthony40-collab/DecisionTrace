# ExecutionVerifier



## An Independent Decision-Verification and Policy-Impact Testing Platform



### Project Overview



ExecutionVerifier is a decision-verification platform designed to help organisations understand, test, and evaluate the effects of decision rules and policy changes before those changes influence live decisions.



It combines deterministic rule evaluation, policy governance, historical-case simulation, integrity verification, and auditable execution into one controlled environment.



Its central objective is straightforward: organisations should be able to examine the consequences of a proposed policy change before applying it to real-world decision-making.



### The Problem



Organisations increasingly rely on automated rules to support decisions involving eligibility, financial assistance, applications, compliance, and access to services.



However, changing a decision rule can produce consequences that are difficult to anticipate.



A seemingly small policy adjustment may change who qualifies, who is rejected, or which cases require human review.



Without a controlled way to test those changes against historical cases, organisations risk introducing unintended outcomes into live decision processes.



### Our Solution



ExecutionVerifier provides a controlled environment in which decision rules can be evaluated and proposed policy changes can be tested against frozen historical application data.



The platform separates simulation from production decision-making.



It enables administrators to:



* Evaluate application data against validated decision rules.
* Examine the evidence and conditions behind individual rule outcomes.
* Compare baseline policy outcomes with candidate policy outcomes.
* Measure changes across a historical application cohort.
* Inspect application-level and rule-level simulation results.
* Review an audit trail of simulation activity.
* Verify the integrity of frozen inputs through cryptographic hashes.



### Core Innovation



The distinguishing feature of ExecutionVerifier is its controlled Policy Change Impact Lab.



Rather than merely displaying what a policy says, the platform tests what that policy does when applied to a defined group of historical cases.



The simulation engine freezes the relevant application and policy inputs, verifies their integrity, processes the cohort through deterministic evaluation, and records the resulting outcomes.



Worker coordination, leases, fencing, idempotency, failure handling, and reconciliation support reliable execution and recovery.



The result is a reproducible and inspectable record of how a candidate policy performed against the selected cohort.



### Flagship Demonstration



The completed demonstration evaluated a candidate policy against eight synthetic historical application cases.



Recorded results:



| Measure | Outcome |

|---|---:|

| Applications evaluated | 8 |

| Completed | 8 |

| Failed | 0 |

| Pending | 0 |

| Rule evaluations | 48 |

| PASS | 40 |

| FAIL | 6 |

| MISSING\_INFO | 2 |

| Recommendation changes | 0 |



The eight cases retained their original recommendations under the tested candidate policy.



The demonstration also exposed individual case outcomes, rule-level results, integrity hashes, and the simulation audit trail.



These are measured results from the demonstration dataset, not claims about a live production deployment.



### Technical Foundation



ExecutionVerifier is built with:



* TypeScript
* React
* Vite
* Node.js
* Express
* PostgreSQL
* Zod
* Vitest



The deterministic evaluation core does not depend on a live AI service to calculate rule outcomes.



This provides predictable evaluation behaviour and makes the results independently inspectable.



### Safety and Governance



ExecutionVerifier is designed around a critical separation: testing a policy must not itself change production decisions.



The simulation workflow uses frozen inputs and simulation-owned records. Its results do not automatically activate policies or modify live decisions.



The flagship demonstration was conducted against a dedicated test database using synthetic data.



### Practical Impact



ExecutionVerifier can support organisations that need greater control and transparency when changing automated decision rules.



Potential applications include:



* Financial eligibility and lending assessments.
* Public assistance and social programme administration.
* Insurance eligibility and claims assessment.
* Compliance and regulatory decision workflows.
* Institutional application and approval processes.



Its broader value is the ability to examine policy consequences before implementation, rather than discovering unintended outcomes after deployment.



### Project Status



The deterministic evaluation engine, simulation execution workflow, administrator simulation APIs, Policy Change Impact Lab, and flagship demonstration have been implemented and verified through recorded tests and browser checks.



The Independent Judge Testing Workspace has been specified but remains pending implementation and verification.



Fresh database initialization and independent production-like deployment verification also remain outstanding.



### Closing Statement



**ExecutionVerifier moves policy evaluation beyond rule inspection into measurable, reproducible, and auditable policy-impact testing.**



It gives organisations a controlled way to ask an essential question before changing a live decision system:



*What would this policy change actually do to the cases we have already seen?*
