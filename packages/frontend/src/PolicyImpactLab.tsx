import { useEffect, useMemo, useState } from "react";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:3001/api";

interface Policy {
  id: string;
  policy_key: string;
  version: number;
  title: string;
  status: string;
}

interface HistoricalDecision {
  id: string;
  caseId: string;
  recommendation: string;
  decisionCreatedAt: string;
  applicantData: Record<string, unknown>;
}

interface PolicyRule {
  id: string;
  logical_rule_id: string;
  version: number;
  name: string;
  rule_type: "required-field" | "numeric-threshold" | "date-condition";
  target_field: string;
  operator: string;
  threshold: unknown;
  evidence_passage: string;
  status: "extracted" | "validated" | "rejected" | "retired";
}

interface CandidateRule {
  id: string;
  logical_rule_id: string;
  version: number;
  name: string;
  rule_type: "required-field" | "numeric-threshold" | "date-condition";
  target_field: string;
  operator: string;
  threshold_json: string | null;
  evidence_passage: string;
  status: "extracted" | "validated" | "rejected" | "retired";
}

interface SimulationRun {
  id: string;
  status: string;
  cohort_count: number;
  member_count?: number;
  completed_count?: number;
  failed_count?: number;
  pending_count?: number;
  evaluator_version?: string;
  candidate_hash?: string;
  manifest_hash?: string;
  metrics_json?: unknown;
  last_error_code?: string | null;
  last_error_message?: string | null;
  created_at: string;
  started_at?: string | null;
  completed_at?: string | null;
}

interface SimulationMember {
  id: string;
  ordinal: number;
  source_case_id: string;
  source_decision_id: string;
  baseline_recommendation: string;
  member_status: string;
  simulated_recommendation?: string | null;
  recommendation_changed?: boolean | null;
  escalation_reasons_json?: unknown;
  failure_code?: string | null;
  failure_message?: string | null;
  rule_results?: Array<{
    id: string;
    ruleName: string;
    logicalRuleId: string;
    status: string;
    observedValue: unknown;
    explanation: string;
  }>;
}

interface AuditEvent {
  id: string;
  actor_type: string;
  event_type: string;
  summary: string;
  details_json: unknown;
  created_at: string;
}

async function request<T>(
  path: string,
  token: string,
  options: RequestInit = {}
): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    signal: options.signal ?? AbortSignal.timeout(30000),
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(
      (data as { error?: string }).error ||
      `Request failed (${response.status}).`
    );
  }
  return data as T;
}

function dateLabel(value?: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function valueLabel(value: unknown) {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

export default function PolicyImpactLab({
  token,
  policies,
  history,
}: {
  token: string;
  policies: Policy[];
  history: HistoricalDecision[];
}) {
  const [selectedPolicyId, setSelectedPolicyId] = useState("");
  const [candidateRules, setCandidateRules] = useState<CandidateRule[]>([]);
  const [selectedCases, setSelectedCases] = useState<string[]>([]);
  const [runs, setRuns] = useState<SimulationRun[]>([]);
  const [selectedRunId, setSelectedRunId] = useState("");
  const [runDetail, setRunDetail] = useState<SimulationRun | null>(null);
  const [members, setMembers] = useState<SimulationMember[]>([]);
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [detailTab, setDetailTab] = useState<"members" | "audit">("members");

  // Keep one entry per case. History is ordered newest decision first.
  const cases = useMemo(() => {
    const unique = new Map<string, HistoricalDecision>();
    for (const item of history) {
      if (item.caseId && !unique.has(item.caseId)) unique.set(item.caseId, item);
    }
    return [...unique.values()];
  }, [history]);

  const selectedPolicy = policies.find((item) => item.id === selectedPolicyId);

  async function loadRuns(preferredId?: string) {
    const result = await request<{ runs: SimulationRun[] }>(
      "/simulations",
      token
    );
    setRuns(result.runs || []);
    const nextId = preferredId || selectedRunId || result.runs?.[0]?.id || "";
    setSelectedRunId(nextId);
    return nextId;
  }

  async function loadRun(runId: string) {
    if (!runId) {
      setRunDetail(null);
      setMembers([]);
      setEvents([]);
      return;
    }

    const [detail, memberData, auditData] = await Promise.all([
      request<{ run: SimulationRun }>(`/simulations/${runId}`, token),
      request<{ members: SimulationMember[] }>(`/simulations/${runId}/members`, token),
      request<{ events: AuditEvent[] }>(`/simulations/${runId}/audit`, token),
    ]);

    setRunDetail(detail.run);
    setMembers(memberData.members || []);
    setEvents(auditData.events || []);
  }

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");

    request<{ runs: SimulationRun[] }>("/simulations", token)
      .then((result) => {
        if (cancelled) return;
        const loaded = result.runs || [];
        setRuns(loaded);
        if (loaded[0]?.id) setSelectedRunId(loaded[0].id);
      })
      .catch((reason) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : "Unable to load simulations.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => { cancelled = true; };
  }, [token]);

  useEffect(() => {
    if (!selectedRunId) {
      setRunDetail(null);
      setMembers([]);
      setEvents([]);
      return;
    }

    let cancelled = false;
    setLoading(true);
    Promise.all([
      request<{ run: SimulationRun }>(`/simulations/${selectedRunId}`, token),
      request<{ members: SimulationMember[] }>(`/simulations/${selectedRunId}/members`, token),
      request<{ events: AuditEvent[] }>(`/simulations/${selectedRunId}/audit`, token),
    ])
      .then(([detail, memberData, auditData]) => {
        if (cancelled) return;
        setRunDetail(detail.run);
        setMembers(memberData.members || []);
        setEvents(auditData.events || []);
      })
      .catch((reason) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : "Unable to load run details.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => { cancelled = true; };
  }, [selectedRunId, token]);

  useEffect(() => {
    if (!selectedPolicyId) {
      setCandidateRules([]);
      return;
    }

    let cancelled = false;
    setError("");
    request<{ rules: PolicyRule[] }>(`/policies/${selectedPolicyId}`, token)
      .then((result) => {
        if (cancelled) return;
        setCandidateRules((result.rules || []).map((rule) => ({
          id: rule.id,
          logical_rule_id: rule.logical_rule_id,
          version: rule.version,
          name: rule.name,
          rule_type: rule.rule_type,
          target_field: rule.target_field,
          operator: rule.operator,
          threshold_json: rule.threshold === null || rule.threshold === undefined
            ? null
            : JSON.stringify(rule.threshold),
          evidence_passage: rule.evidence_passage,
          status: rule.status,
        })));
      })
      .catch((reason) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : "Unable to load policy rules.");
      });

    return () => { cancelled = true; };
  }, [selectedPolicyId, token]);

  useEffect(() => {
    if (!selectedPolicyId && policies.length) {
      const active = policies.find((policy) => policy.status === "active");
      setSelectedPolicyId((active || policies[0]).id);
    }
  }, [policies, selectedPolicyId]);

  function toggleCase(caseId: string) {
    setSelectedCases((current) =>
      current.includes(caseId)
        ? current.filter((id) => id !== caseId)
        : [...current, caseId]
    );
  }

  function updateRule(index: number, patch: Partial<CandidateRule>) {
    setCandidateRules((current) =>
      current.map((rule, position) =>
        position === index ? { ...rule, ...patch } : rule
      )
    );
  }

  async function createRun() {
    setError("");
    setNotice("");

    if (!selectedCases.length) {
      setError("Select at least one historical application.");
      return;
    }
    if (!selectedPolicyId) {
      setError("Select a policy version for the candidate snapshot.");
      return;
    }

    let rules: CandidateRule[];
    try {
      rules = candidateRules.map((rule) => {
        if (rule.threshold_json !== null && rule.threshold_json.trim() !== "") {
          JSON.parse(rule.threshold_json);
        }
        return rule;
      });
    } catch {
      setError("A candidate rule contains invalid threshold JSON. Correct it before creating the simulation.");
      return;
    }

    setCreating(true);
    try {
      const result = await request<{
        runId: string;
        status: string;
        created: boolean;
      }>("/simulations", token, {
        method: "POST",
        headers: { "Idempotency-Key": window.crypto.randomUUID() },
        body: JSON.stringify({
          sourceCaseIds: selectedCases,
          cohortDefinition: {
            source: "administrator-selected-decision-history",
            selectedCaseCount: selectedCases.length,
            policyVersionId: selectedPolicyId,
          },
          candidatePolicy: {
            policyVersionId: selectedPolicyId,
            rules: rules.map((rule) => ({
              ...rule,
              threshold_json: rule.threshold_json?.trim() || null,
            })),
          },
        }),
      });

      setNotice(
        `Simulation ${result.runId} was accepted with status ${result.status}. The frozen cohort and candidate policy are stored separately from production records.`
      );
      setSelectedCases([]);
      setCreating(false);

      void loadRuns(result.runId).catch((reason) => {
        setError(
          reason instanceof Error
            ? `Run created, but the list could not refresh: ${reason.message}`
            : "Run created, but the list could not refresh. Use Refresh data."
        );
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to create simulation.");
    } finally {
      setCreating(false);
    }
  }

  async function refreshAll() {
    setError("");
    setLoading(true);
    try {
      await loadRuns();
      if (selectedRunId) await loadRun(selectedRunId);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Refresh failed.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="impact-lab">
      <div className="impact-lab-intro">
        <div>
          <p className="impact-eyebrow">SIMULATION WORKSPACE · ADMINISTRATOR</p>
          <h2>Policy Change Impact Lab</h2>
          <p>Test a frozen candidate policy against historical applications. Production policies and decisions remain unchanged.</p>
        </div>
        <button className="secondary-button" onClick={() => void refreshAll()} disabled={loading}>
          {loading ? "Refreshing…" : "Refresh data"}
        </button>
      </div>

      {error && <div className="error-message" role="alert">{error}</div>}
      {notice && <div className="success-message" role="status">{notice}</div>}

      <div className="impact-safety-note">
        <strong>Simulation-only boundary</strong>
        <span>Creating a run freezes its inputs and queues work. It does not activate a policy, create production decisions, or start a worker.</span>
      </div>

      <div className="impact-grid">
        <section className="content-card impact-panel">
          <div className="section-heading">
            <div>
              <h2>1. Historical cohort</h2>
              <p>Select cases with recorded baseline decisions.</p>
            </div>
            <span className="impact-count">{selectedCases.length} selected</span>
          </div>

          <div className="impact-selection-actions">
            <button type="button" className="text-button" onClick={() => setSelectedCases(cases.map((item) => item.caseId))}>
              Select all ({cases.length})
            </button>
            <button type="button" className="text-button" onClick={() => setSelectedCases([])}>
              Clear selection
            </button>
          </div>

          {cases.length === 0 ? (
            <p className="empty-state">No historical applications with decisions are available.</p>
          ) : (
            <div className="impact-case-list">
              {cases.map((item) => (
                <label className="impact-case" key={item.caseId}>
                  <input
                    type="checkbox"
                    checked={selectedCases.includes(item.caseId)}
                    onChange={() => toggleCase(item.caseId)}
                  />
                  <span className="impact-case-copy">
                    <strong>{String(item.applicantData?.organisation_name || item.applicantData?.applicant_category || "Historical application")}</strong>
                    <small>Case {item.caseId}</small>
                    <small>{dateLabel(item.decisionCreatedAt)} · Baseline: {item.recommendation}</small>
                  </span>
                  <span className={`badge ${item.recommendation === "APPROVED" ? "badge-green" : ""}`}>
                    {item.recommendation}
                  </span>
                </label>
              ))}
            </div>
          )}
        </section>

        <section className="content-card impact-panel">
          <div className="section-heading">
            <div>
              <h2>2. Candidate policy snapshot</h2>
              <p>Start from a real policy version and adjust the frozen candidate rules.</p>
            </div>
          </div>

          <label htmlFor="impact-policy">Source policy version</label>
          <select
            id="impact-policy"
            value={selectedPolicyId}
            onChange={(event) => setSelectedPolicyId(event.target.value)}
          >
            <option value="">Select a policy</option>
            {policies.map((policy) => (
              <option key={policy.id} value={policy.id}>
                {policy.title} · v{policy.version} · {policy.status}
              </option>
            ))}
          </select>

          {selectedPolicy && (
            <p className="field-help">
              Candidate source: {selectedPolicy.policy_key}, version {selectedPolicy.version}. Editing below changes only the simulation snapshot.
            </p>
          )}

          {candidateRules.length === 0 ? (
            <p className="empty-state">No rules were returned for this policy version.</p>
          ) : (
            <div className="impact-rule-list">
              {candidateRules.map((rule, index) => (
                <article className="impact-rule" key={rule.id}>
                  <div className="impact-rule-heading">
                    <strong>{rule.name}</strong>
                    <span className="badge">{rule.status}</span>
                  </div>
                  <small>{rule.logical_rule_id} · v{rule.version} · {rule.rule_type}</small>

                  <label htmlFor={`impact-name-${index}`}>Candidate rule name</label>
                  <input
                    id={`impact-name-${index}`}
                    value={rule.name}
                    onChange={(event) => updateRule(index, { name: event.target.value })}
                  />

                  <label htmlFor={`impact-operator-${index}`}>Operator</label>
                  <input
                    id={`impact-operator-${index}`}
                    value={rule.operator}
                    onChange={(event) => updateRule(index, { operator: event.target.value })}
                  />

                  <label htmlFor={`impact-threshold-${index}`}>Threshold JSON (blank means null)</label>
                  <textarea
                    id={`impact-threshold-${index}`}
                    rows={2}
                    value={rule.threshold_json || ""}
                    onChange={(event) => updateRule(index, { threshold_json: event.target.value || null })}
                    placeholder="e.g. 50000 or {&quot;value&quot;:50000}"
                  />

                  <label htmlFor={`impact-status-${index}`}>Candidate rule status</label>
                  <select
                    id={`impact-status-${index}`}
                    value={rule.status}
                    onChange={(event) => updateRule(index, {
                      status: event.target.value as CandidateRule["status"],
                    })}
                  >
                    <option value="extracted">extracted</option>
                    <option value="validated">validated</option>
                    <option value="rejected">rejected</option>
                    <option value="retired">retired</option>
                  </select>

                  <p className="impact-rule-evidence">{rule.target_field} · {rule.evidence_passage}</p>
                </article>
              ))}
            </div>
          )}

          <button
            className="primary-button impact-create-button"
            onClick={() => void createRun()}
            disabled={creating || !selectedCases.length || !selectedPolicyId}
          >
            {creating ? "Freezing simulation…" : "Create simulation run"}
          </button>
          <p className="field-help">The selected cases must each have a baseline decision. An empty cohort is rejected by the backend.</p>
        </section>
      </div>

      <section className="content-card impact-runs">
        <div className="section-heading">
          <div>
            <h2>3. Simulation runs</h2>
            <p>Review queued, running and terminal simulation records.</p>
          </div>
          <span className="impact-count">{runs.length} runs</span>
        </div>

        {runs.length === 0 ? (
          <p className="empty-state">No simulation runs have been created yet.</p>
        ) : (
          <div className="impact-run-list">
            {runs.map((run) => (
              <button
                type="button"
                key={run.id}
                className={`impact-run-row ${selectedRunId === run.id ? "selected" : ""}`}
                onClick={() => setSelectedRunId(run.id)}
              >
                <span className={`badge impact-status-${run.status.toLowerCase()}`}>{run.status}</span>
                <span className="impact-run-id">{run.id}</span>
                <span>{run.member_count ?? run.cohort_count} cases</span>
                <span>{run.completed_count ?? 0} completed · {run.failed_count ?? 0} failed · {run.pending_count ?? 0} pending</span>
                <small>{dateLabel(run.created_at)}</small>
              </button>
            ))}
          </div>
        )}
      </section>

      {runDetail && (
        <section className="content-card impact-runs">
          <div className="section-heading">
            <div>
              <h2>Run inspection</h2>
              <p>{runDetail.id}</p>
            </div>
            <span className={`badge impact-status-${runDetail.status.toLowerCase()}`}>{runDetail.status}</span>
          </div>

          <div className="impact-metrics-grid">
            <article><span>Cohort</span><strong>{runDetail.cohort_count}</strong></article>
            <article><span>Completed</span><strong>{runDetail.completed_count ?? 0}</strong></article>
            <article><span>Failed</span><strong>{runDetail.failed_count ?? 0}</strong></article>
            <article><span>Pending</span><strong>{runDetail.pending_count ?? 0}</strong></article>
          </div>

          <div className="impact-run-metadata">
            <p>Evaluator: {runDetail.evaluator_version || "—"}</p>
            <p>Created: {dateLabel(runDetail.created_at)}</p>
            <p>Started: {dateLabel(runDetail.started_at)}</p>
            <p>Completed: {dateLabel(runDetail.completed_at)}</p>
            <p>Candidate hash: <code>{runDetail.candidate_hash || "—"}</code></p>
            <p>Manifest hash: <code>{runDetail.manifest_hash || "—"}</code></p>
            {runDetail.last_error_code && <p className="error-message">{runDetail.last_error_code}: {runDetail.last_error_message}</p>}
          </div>

          <div className="impact-tabs">
            <button className={detailTab === "members" ? "active" : ""} onClick={() => setDetailTab("members")}>Member results ({members.length})</button>
            <button className={detailTab === "audit" ? "active" : ""} onClick={() => setDetailTab("audit")}>Audit trail ({events.length})</button>
          </div>

          {detailTab === "members" && (
            <div className="impact-member-list">
              {members.map((member) => (
                <details className="impact-member" key={member.id}>
                  <summary>
                    <span>#{member.ordinal} · {member.source_case_id}</span>
                    <span className="badge">{member.member_status}</span>
                    <span>Baseline: {member.baseline_recommendation}</span>
                    <span>Candidate: {member.simulated_recommendation || "—"}</span>
                    {member.recommendation_changed !== null && member.recommendation_changed !== undefined && (
                      <span>{member.recommendation_changed ? "Recommendation changed" : "Unchanged"}</span>
                    )}
                  </summary>
                  {member.failure_code && <p className="error-message">{member.failure_code}: {member.failure_message}</p>}
                  {Array.isArray(member.rule_results) && member.rule_results.map((rule) => (
                    <article className="impact-result-rule" key={rule.id}>
                      <strong>{rule.ruleName}</strong>
                      <span className="badge">{rule.status}</span>
                      <p>Observed: {valueLabel(rule.observedValue)}</p>
                      <p>{rule.explanation}</p>
                    </article>
                  ))}
                </details>
              ))}
            </div>
          )}

          {detailTab === "audit" && (
            <div className="impact-audit-list">
              {events.length === 0 ? <p className="empty-state">No audit events were returned.</p> : events.map((event) => (
                <article className="impact-audit-event" key={event.id}>
                  <strong>{event.summary}</strong>
                  <span>{event.event_type} · {event.actor_type} · {dateLabel(event.created_at)}</span>
                  <pre>{valueLabel(event.details_json)}</pre>
                </article>
              ))}
            </div>
          )}

          {runDetail.metrics_json !== undefined && runDetail.metrics_json !== null && (
            <details className="impact-metrics-raw">
              <summary>Persisted aggregate metrics</summary>
              <pre>{valueLabel(runDetail.metrics_json)}</pre>
            </details>
          )}
        </section>
      )}
    </section>
  );
}