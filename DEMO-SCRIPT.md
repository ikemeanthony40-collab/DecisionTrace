# ExecutionVerifier — Flagship Demonstration Script



## 1\. Demonstration Objective



This demonstration presents ExecutionVerifier as an independent decision-verification and policy-impact testing platform.



The purpose is to show how an organisation can evaluate policy-driven decisions, examine proposed policy changes against historical application data, and measure their effects without activating a candidate policy or changing production decisions.



The demonstration focuses on the Policy Change Impact Lab and its completed eight-application simulation.



**Recommended demonstration duration:** 5–7 minutes.



## 2\. Opening — The Problem



**What to show:** Begin with the ExecutionVerifier application.



**What to say:**



"Organisations make important decisions using policies, eligibility criteria, and operational rules. However, changing those rules can affect who qualifies, who is rejected, and which cases require human attention.



The challenge is knowing what a proposed policy change will do before introducing it into live operations.



ExecutionVerifier addresses this problem by providing deterministic decision evaluation and an isolated environment for testing proposed policy changes against historical applications."



## 3\. Introduce the Application



**What to show:**



- The administrator interface.

- The policy management area.

- The available policy versions and rules.



**What to say:**



"ExecutionVerifier uses structured policy rules to evaluate application data and produce explainable recommendations.



Its decision engine produces three possible recommendations: APPROVED, DENIED, and ESCALATED.



Where additional human attention is required, the reviewer process remains separate from the original automated recommendation.



This separation preserves the distinction between automated evaluation and human oversight."



## 4\. Open the Policy Change Impact Lab



**What to show:**



Navigate to the Policy Change Impact Lab.



Show:



- Historical application selection.

- Source policy information.

- Candidate policy snapshot.

- Simulation runs.



**What to say:**



"The Policy Change Impact Lab is the central feature of this demonstration.



An administrator can select historical applications and prepare a candidate policy snapshot for testing.



Instead of changing the active policy, ExecutionVerifier freezes the relevant application inputs and policy information and evaluates the candidate against that frozen cohort."



## 5\. Explain the Simulation Process



**What to show:**



Show the candidate policy snapshot and, where available, the simulation details.



**What to say:**



"Before execution, the system preserves the application data, baseline information, and candidate policy snapshot.



It generates cryptographic hashes to help verify that the frozen inputs have not been altered.



A separate simulation worker processes the cohort. The worker uses controlled claims, leases, and fencing mechanisms to coordinate execution and protect against stale workers persisting results.



Results are persisted and reconciled before the simulation receives its final status."



## 6\. Show the Completed Flagship Simulation



**What to show:**



Open the completed flagship simulation.



Show its status and aggregate metrics.



**What to say:**



"For this demonstration, ExecutionVerifier processed a synthetic cohort of eight historical applications.



All eight applications completed successfully. There were no failed or pending applications.



The candidate policy produced no recommendation changes across this cohort.



This is important because the platform does not assume that a proposed policy change will alter outcomes. It measures what actually happens when the candidate rules are evaluated against the frozen data."



### Verified demonstration results



| Metric | Result |

|---|---:|

| Cohort size | 8 |

| Completed | 8 |

| Failed | 0 |

| Pending | 0 |

| Recommendation changes | 0 |

| Rule evaluations | 48 |

| PASS | 40 |

| FAIL | 6 |

| MISSING\_INFO | 2 |



### Recommendation distribution



| Recommendation | Applications |

|---|---:|

| APPROVED | 2 |

| DENIED | 4 |

| ESCALATED | 2 |



**Important:** These results come from the synthetic demonstration cohort. They do not establish real-world performance or prove that all future policy changes will have no effect.



## 7\. Inspect Individual Application Results



**What to show:**



Open the simulation's member results.



Show the baseline recommendation and candidate recommendation for the individual applications.



**What to say:**



"The aggregate metrics provide an overview, but decision-makers also need to understand individual outcomes.



ExecutionVerifier preserves application-level results so that an administrator can compare the baseline recommendation with the candidate recommendation for each application.



In this demonstration, all eight applications retain their original recommendation under the candidate policy.



The individual results make it possible to inspect the outcome rather than relying only on an aggregate figure."



## 8\. Inspect Rule-Level Results



**What to show:**



Open the rule results for an application.



Show the PASS, FAIL, and MISSING\_INFO outcomes and their explanations.



**What to say:**



"ExecutionVerifier also preserves the results of individual rule evaluations.



Across the eight applications, the system recorded 40 passing results, six failures, and two missing-information results.



This is important because a recommendation alone does not explain why a decision was reached.



The rule-level evidence provides a more detailed view of the conditions evaluated and the results produced."



## 9\. Show the Simulation Audit Trail



**What to show:**



Open the simulation audit history.



Show the recorded lifecycle events.



**What to say:**



"An auditable system must preserve more than the final result.



ExecutionVerifier records significant simulation lifecycle events, including the simulation request, cohort freezing, execution start, and completion.



Together with the frozen snapshots, integrity hashes, and persisted results, this provides a traceable record of the simulation."



## 10\. Demonstrate the Production Safety Boundary



**What to show:**



Show the completed simulation details and explain the separation between simulation records and production decision operations.



**What to say:**



"One of the most important architectural decisions in ExecutionVerifier is the separation between simulation and live decision operations.



Testing a candidate policy does not activate it.



The simulation uses frozen inputs and separate simulation-owned records. It does not create production decisions or modify existing production decisions.



This allows organisations to examine proposed policy changes without using live operational decisions as an experimental environment."



## 11\. Closing — The Value of ExecutionVerifier



**What to say:**



"ExecutionVerifier brings together deterministic decision evaluation, human oversight, evidence preservation, and isolated policy-impact testing.



Its Policy Change Impact Lab allows organisations to examine the consequences of proposed policy changes against historical application data before introducing those changes into operational systems.



The objective is straightforward: make policy-driven decisions more transparent, testable, explainable, and accountable.



ExecutionVerifier is not simply about producing a decision. It is about being able to examine, verify, and understand the decision process."



## 12\. Demonstration Integrity Notes



The following points must remain accurate during the presentation:



- Use the completed flagship simulation.

- Present the eight-application cohort as synthetic demonstration data.

- Do not claim that the candidate policy changed recommendations; it did not.

- Do not describe simulation execution as production policy activation.

- Do not claim that the platform has been validated on real-world applicant populations.

- Do not present the Independent Judge Testing Workspace as implemented; it remains pending.

- Do not start another simulation worker or create another simulation run during this demonstration.



## 13\. Final Judge Takeaway



ExecutionVerifier demonstrates how policy-driven decision systems can move beyond producing recommendations to providing a controlled, explainable, and auditable way to test proposed policy changes before implementation.
