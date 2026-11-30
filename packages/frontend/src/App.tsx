import { useEffect, useState, type FormEvent } from "react";
import "./style.css";
import PolicyImpactLab from "./PolicyImpactLab";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:3001/api";

type Role = "administrator" | "reviewer";
type Recommendation = "APPROVED" | "DENIED" | "ESCALATED";

interface User {
  id: string;
  username: string;
  role: Role;
}
interface Policy {
  id: string;
  policy_key: string;
  version: number;
  title: string;
  policy_text: string;
  status: string;
  created_at: string;
}
interface PolicyRule {
  id: string;
  name: string;
  rule_type: string;
  target_field: string;
  operator: string;
  threshold: unknown;
  evidence_passage: string;
  status: string;
}
interface PolicyDetails extends Policy {
  rules: PolicyRule[];
}
interface RuleResult {
  ruleId: string;
  ruleName: string;
  status: "PASS" | "FAIL" | "MISSING_INFO";
  observedValue: unknown;
  explanation: string;
}
interface Decision {
  id: string;
  caseId: string;
  policyVersionId: string;
  recommendation: Recommendation;
  escalationReasons: string[];
  ruleResults: RuleResult[];
}
interface QueueDecision {
  id: string;
  caseId: string;
  policyVersionId: string;
  policyTitle: string;
  recommendation: Recommendation;
  escalationReasons: string[];
  applicantData: Record<string, unknown>;
  submittedAt: string;
  createdAt: string;
}
interface HistoryDecision {
  id: string;
  caseId: string;
applicantData: Record<string, unknown>;
  recommendation: Recommendation;
  decisionCreatedAt: string;
  reviewAction: string | null;
  reviewOutcome: string;
  reviewReason: string | null;
  reviewCreatedAt: string | null;
  reviewerUsername: string | null;
}
interface DecisionInspection {
  decision: {
    id: string;
    case_id: string;
    policy_version_id: string;
    recommendation: Recommendation;
    escalationReasons: string[];
    applicantData: Record<string, unknown>;
    created_at: string;
    submitted_at: string;
  };
  ruleSnapshots: Array<{
    id: string;
    source_rule_id: string;
    logical_rule_id: string;
    rule_version: number;
    rule_name: string;
    rule_type: string;
    target_field: string;
    operator: string;
    threshold: unknown;
    evidence_passage: string;
    rule_status: string;
  }>;
  ruleResults: Array<{
    id: string;
    snapshot_id: string;
    result: string;
    observed_value_json: string | null;
    explanation: string;
  }>;
  review: null | {
    id: string;
    action: "APPROVE" | "OVERRIDE";
    reason: string;
    reviewer_id: string;
    created_at: string;
    reviewer_username: string;
    label: string;
  };
}

function parseInspectionValue(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}
interface VerificationHistoryRecord {
  id: string;
  decision_id: string;
  reviewer_id: string;
  reviewer_username: string;
  provider: string;
  country: string;
  organisation_name: string;
  registration_number: string | null;
  legal_form: string | null;
  status: string;
  checked_at: string;
  evidence_summary: string;
  reason: string | null;
  matchedRecord: Record<string, unknown> | null;
  created_at: string;
}
interface ApiError {
  error?: string;
  details?: Array<{
    field: string;
    message: string;
  }>;
}
type Page = "overview" | "policies" | "application" | "reviews" | "history" | "impact-lab";

async function apiRequest<T>(
  path: string,
  token: string,
  options: RequestInit = {}
): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
  });
  const data = await response.json();
  if (!response.ok) {
  const apiError = data as ApiError;
  const details = apiError.details
    ?.map((issue) => `${issue.field}: ${issue.message}`)
    .join("; ");

  throw new Error(
    [apiError.error || `Request failed (${response.status}).`, details]
      .filter(Boolean)
      .join(" ")
  );
}
  return data as T;
}
function formatDate(value?: string) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}
function displayValue(value: unknown) {
  if (value === null || value === undefined || value === "") return "Not provided";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

export default function App() {
  const [token, setToken] = useState(() => localStorage.getItem("decisiontrace_token") || "");
  const [user, setUser] = useState<User | null>(() => {
    try {
      const stored = localStorage.getItem("decisiontrace_user");
      return stored ? (JSON.parse(stored) as User) : null;
    } catch {
      return null;
    }
  });
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState<Page>("overview");
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [policyDetails, setPolicyDetails] = useState<PolicyDetails | null>(null);
  const [queue, setQueue] = useState<QueueDecision[]>([]);
  const [history, setHistory] = useState<HistoryDecision[]>([]);
const [historySearch, setHistorySearch] = useState("");
const [historyRecommendation, setHistoryRecommendation] = useState<"ALL" | Recommendation>("ALL");
const [historyReviewStatus, setHistoryReviewStatus] = useState<"ALL" | "REVIEWED" | "PENDING">("ALL");
  const [inspectionId, setInspectionId] = useState("");
  const [inspectionDetails, setInspectionDetails] = useState<Record<string, DecisionInspection>>({});
  const [inspectionLoadingId, setInspectionLoadingId] = useState("");
  const [inspectionError, setInspectionError] = useState("");  const [loadingData, setLoadingData] = useState(false);
  const [dataError, setDataError] = useState("");
  const [notice, setNotice] = useState("");
  const [applicantAge, setApplicantAge] = useState("30");

const [applicantCategory, setApplicantCategory] = useState("");
const [country, setCountry] = useState("");
const [legalForm, setLegalForm] = useState("");

const [organisationRegistered, setOrganisationRegistered] = useState("");
const [organisationName, setOrganisationName] = useState("");
const [organisationRegistrationNumber, setOrganisationRegistrationNumber] = useState("");

const [fundingAmount, setFundingAmount] = useState("30000");
  const [submissionDate, setSubmissionDate] = useState(new Date().toISOString().slice(0, 10));
  const [projectDescription, setProjectDescription] = useState("");
  const [impactStatement, setImpactStatement] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [latestDecision, setLatestDecision] = useState<Decision | null>(null);
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [reviewingId, setReviewingId] = useState("");
const [verifyingId, setVerifyingId] = useState("");
const [verificationHistory, setVerificationHistory] = useState<
  Record<string, VerificationHistoryRecord[]>
>({});
  function resetApplicationForm() {
  const today = new Date();
  const todayLocal =
    `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;

  setApplicantAge("");
  setApplicantCategory("");
  setCountry("");
  setLegalForm("");
  setOrganisationRegistered("");
  setOrganisationName("");
  setOrganisationRegistrationNumber("");
  setFundingAmount("");
  setSubmissionDate(todayLocal);
  setProjectDescription("");
  setImpactStatement("");
  setLatestDecision(null);
  setDataError("");
  setNotice("");
}

  function startNewApplication() {
    resetApplicationForm();
    setPage("application");
  }

  function clearApplicationForm() {
    const hasEnteredInformation =
  applicantAge.trim() !== "" ||
  applicantCategory !== "" ||
  country.trim() !== "" ||
  legalForm !== "" ||
  organisationRegistered !== "" ||
  organisationName.trim() !== "" ||
  organisationRegistrationNumber.trim() !== "" ||
  fundingAmount.trim() !== "" ||
  projectDescription.trim() !== "" ||
  impactStatement.trim() !== "" ||
  latestDecision !== null;

    if (
      hasEnteredInformation &&
      !window.confirm("Clear all applicant information and the current evaluation result?")
    ) {
      return;
    }

    resetApplicationForm();
  }

  function logout() {
    localStorage.removeItem("decisiontrace_token");
    localStorage.removeItem("decisiontrace_user");
    setToken("");
    setUser(null);
    setPassword("");
    setPolicies([]);
    setPolicyDetails(null);
    setQueue([]);
    setLatestDecision(null);
    setPage("overview");
  }

  async function loadWorkspace(currentToken: string, currentUser: User | null = user) {
    setLoadingData(true);
    setDataError("");
    try {
      const policyData = await apiRequest<{ policies: Policy[] }>("/policies", currentToken);
      const loadedPolicies = policyData.policies || [];
      setPolicies(loadedPolicies);
      const activePolicy = loadedPolicies.find((policy) => policy.status === "active");
      if (activePolicy) {
        const details = await apiRequest<{
  policy: Policy;
  rules: PolicyRule[];
}>(`/policies/${activePolicy.id}`, currentToken);

setPolicyDetails({
  ...details.policy,
  rules: details.rules,
});
      } else {
        setPolicyDetails(null);
      }
      if (currentUser?.role === "reviewer") {
  const queueData = await apiRequest<{ decisions: QueueDecision[] }>("/decisions/review-queue", currentToken);
  setQueue(queueData.decisions || []);
  setHistory([]);
} else {
  setQueue([]);
  setHistory([]);

  if (currentUser?.role === "administrator") {
    const historyData = await apiRequest<{ decisions: HistoryDecision[] }>(
      "/decisions/history",
      currentToken
    );
    setHistory(historyData.decisions || []);
  } else {
    setHistory([]);
  }
}
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to load dashboard.";
      setDataError(message);
      if (/token|authentication|unauthorized|expired/i.test(message)) logout();
    } finally {
      setLoadingData(false);
    }
  }

  useEffect(() => {
    if (token && user) void loadWorkspace(token, user);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, user?.id]);

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoginError("");
    setLoading(true);
    try {
      const response = await fetch(`${API_URL}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const data = (await response.json()) as { token?: string; user?: User; error?: string };
      if (!response.ok || !data.token || !data.user) throw new Error(data.error || "Unable to sign in.");
      localStorage.setItem("decisiontrace_token", data.token);
      localStorage.setItem("decisiontrace_user", JSON.stringify(data.user));
      setToken(data.token);
      setUser(data.user);
      setPassword("");
      setPage("overview");
    } catch (error) {
      setLoginError(error instanceof TypeError
        ? "Cannot connect to the backend. Check that it is running."
        : error instanceof Error ? error.message : "Unable to sign in.");
    } finally {
      setLoading(false);
    }
  }

  async function submitApplication(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice("");
    setDataError("");
    setLatestDecision(null);
    if (!policyDetails) {
      setDataError("There is no active policy available for submissions.");
      return;
    }
    const age = Number(applicantAge);
    const funding = Number(fundingAmount);
    if (applicantAge.trim() === "" || !Number.isFinite(age) || fundingAmount.trim() === "" || !Number.isFinite(funding)) {
      setDataError("Enter a valid applicant age and funding amount.");
      return;
    }
    setSubmitting(true);
    try {
      const result = await apiRequest<{ decision: Decision }>("/decisions", token, {
        method: "POST",
        body: JSON.stringify({
          policyId: policyDetails.id,
          applicantData: {
  applicant_age: age,
  applicant_category: applicantCategory,
  country: country.trim(),

  ...(applicantCategory === "organisation" && {
    legal_form: legalForm,
    organisation_registered: organisationRegistered,
    organisation_name: organisationName.trim(),
    organisation_registration_number: organisationRegistrationNumber.trim(),
  }),

  ...(applicantCategory === "individual" && {
    organisation_registered: "Not applicable",
  }),

  funding_amount_requested: funding,
  submission_date: submissionDate,
  project_description: projectDescription,
  impact_statement: impactStatement,
},
        }),
      });
      setLatestDecision(result.decision);
      setNotice("Application submitted and evaluated successfully.");
      setPage("application");
      if (user?.role === "reviewer") await loadWorkspace(token, user);
    } catch (error) {
      setDataError(error instanceof Error ? error.message : "Application submission failed.");
    } finally {
      setSubmitting(false);
    }
  }

    async function submitReview(decisionId: string, action: "APPROVE" | "OVERRIDE") {
    const reason = (reviewNotes[decisionId] || "").trim();

    if (reason.length < 10) {
      setDataError("Please enter a reviewer reason of at least 10 characters.");
      return;
    }

    const actionLabel =
      action === "APPROVE" ? "APPROVE this application" : "REJECT this application";

    const confirmed = window.confirm(
      `You are about to ${actionLabel}.\n\nYour explanation will be permanently recorded in the audit history.\n\nConfirm that your reason clearly supports the selected action. Continue?`
    );

    if (!confirmed) return;

    setDataError("");
    setNotice("");
    setReviewingId(decisionId);

    try {
      await apiRequest(`/decisions/${decisionId}/review`, token, {
        method: "POST",
        body: JSON.stringify({ action, reason }),
      });

      setNotice(
        `Review recorded: ${action === "APPROVE" ? "Approved" : "Rejected"}. The machine recommendation remains unchanged.`
      );

      await loadWorkspace(token, user);
    } catch (error) {
      setDataError(error instanceof Error ? error.message : "Unable to record review.");
    } finally {
      setReviewingId("");
    }
  
  }
  async function loadDecisionInspection(decisionId: string) {
    setInspectionError("");
    setInspectionLoadingId(decisionId);

    try {
      const detail = await apiRequest<DecisionInspection>(
        `/decisions/${decisionId}`,
        token
      );

      setInspectionDetails((current) => ({
        ...current,
        [decisionId]: detail,
      }));
    } catch (error) {
      setInspectionError(
        error instanceof Error
          ? error.message
          : "Unable to load decision details."
      );
    } finally {
      setInspectionLoadingId("");
    }
  }

  async function toggleDecisionInspection(decisionId: string) {
    if (inspectionId === decisionId) {
      setInspectionId("");
      setInspectionError("");
      return;
    }

    if (inspectionLoadingId) return;

    setInspectionId(decisionId);
    setInspectionError("");

    if (!inspectionDetails[decisionId]) {
      await loadDecisionInspection(decisionId);
    }
  }
  async function loadVerificationHistory(decisionId: string) {
    try {
      const result = await apiRequest<{
        history: VerificationHistoryRecord[];
        count: number;
      }>(
        `/verification/organisation/${decisionId}/history`,
        token
      );

      setVerificationHistory((old) => ({
        ...old,
        [decisionId]: result.history || [],
      }));
    } catch (error) {
      setDataError(
        error instanceof Error
          ? error.message
          : "Unable to load verification history."
      );
    }
  }

  async function verifyOrganisation(decisionId: string) {
    setDataError("");
    setNotice("");
    setVerifyingId(decisionId);

    try {
      const result = await apiRequest<{
        verification: {
          status: string;
          provider: string;
          evidenceSummary: string;
          reason?: string;
        };
      }>("/verification/organisation", token, {
        method: "POST",
        body: JSON.stringify({ decisionId }),
      });

      setNotice(
        `Organisation verification completed: ${result.verification.status} (${result.verification.provider}).`
      );

      await loadVerificationHistory(decisionId);
    } catch (error) {
      setDataError(
        error instanceof Error
          ? error.message
          : "Unable to verify organisation."
      );
    } finally {
      setVerifyingId("");
    }
  }

  if (!token || !user) {
    return (
      <main className="app-shell">
        <header className="topbar">
          <div className="brand-mark">EV</div>
          <div><h1>ExecutionVerifier</h1><p className="subtitle">Verify execution. Explain every outcome.</p></div>
        </header>
        <section className="login-layout">
          <div className="welcome-panel">
            <p className="eyebrow">EXECUTION VERIFICATION</p>
            <h2>Every execution.<br />Verified with evidence.</h2>
            <p className="welcome-description">Verify applications against defined policies, evaluate supporting evidence, and maintain an auditable record of every outcome.</p>
            <div className="feature-list">
              <div className="feature-item"><span className="feature-icon">✓</span><div><strong>Policy-driven verification</strong><span>Apply consistent requirements to every submitted application.</span></div></div>
              <div className="feature-item"><span className="feature-icon">◎</span><div><strong>Evidence-based outcomes</strong><span>See which requirements passed, failed, or need further review.</span></div></div>
              <div className="feature-item"><span className="feature-icon">↗</span><div><strong>Human oversight</strong><span>Maintain an auditable history of verification and review actions.</span></div></div>
            </div>
          </div>

<section className="login-card">
  <p className="eyebrow">SECURE ACCESS</p>
  <h2>Sign in</h2>
  <p className="login-intro">
    Enter your ExecutionVerifier account details to continue.
  </p>

  <form onSubmit={handleLogin}>
    <label htmlFor="username">Username</label>
    <input
      id="username"
      autoComplete="username"
      value={username}
      onChange={(event) => setUsername(event.target.value)}
      placeholder="Enter your username"
      required
    />

    <label htmlFor="password">Password</label>
    <input
      id="password"
      type="password"
      autoComplete="current-password"
      value={password}
      onChange={(event) => setPassword(event.target.value)}
      placeholder="Enter your password"
      required
    />

    {loginError && (
      <div className="error-message">{loginError}</div>
    )}

    <button className="primary-button" disabled={loading}>
      {loading ? "Signing in..." : "Sign in securely"}
    </button>
  </form>

  <p className="security-note">
    Access is restricted to registered administrators and reviewers.
  </p>
</section>
</section>

<footer>
  ExecutionVerifier · Policy-driven verification · Auditable outcomes
</footer>
</main>
    );
  }

  const activePolicy = policies.find((policy) => policy.status === "active");
  const validatedRuleCount = policyDetails?.rules.filter((rule) => rule.status === "validated").length || 0;
  const extractedRuleCount = policyDetails?.rules.filter((rule) => rule.status === "extracted").length || 0;

  const filteredHistory = history.filter((item) => {
    const search = historySearch.trim().toLowerCase();
    const searchableText = [
      item.id,
      item.caseId,
      item.reviewerUsername || "",
      item.reviewReason || "",
    ].join(" ").toLowerCase();

    const reviewed = Boolean(item.reviewAction || item.reviewCreatedAt);

    return (
      (!search || searchableText.includes(search)) &&
      (historyRecommendation === "ALL" || item.recommendation === historyRecommendation) &&
      (
        historyReviewStatus === "ALL" ||
        (historyReviewStatus === "REVIEWED" ? reviewed : item.recommendation === "ESCALATED" && !reviewed)
      )
    );
  });

  const pendingReviewCount = history.filter(
    (item) =>
      item.recommendation === "ESCALATED" &&
      !item.reviewAction &&
      !item.reviewCreatedAt
  ).length;

  return (
    <main className="workspace">
      <aside className="sidebar">
        <div className="sidebar-brand"><div className="brand-mark">EV</div><div><strong>ExecutionVerifier</strong><span>Execution verification</span></div></div>
        <p className="nav-heading">WORKSPACE</p>
        <nav className="navigation">
          <button className={page === "overview" ? "nav-item active" : "nav-item"} onClick={() => setPage("overview")}><span>▦</span> Overview</button>
          <button className={page === "policies" ? "nav-item active" : "nav-item"} onClick={() => setPage("policies")}><span>▤</span> Policies</button>
          <button className={page === "application" ? "nav-item active" : "nav-item"} onClick={startNewApplication}><span>＋</span> New application</button>
          {user.role === "reviewer" && (
  <button
    className={page === "reviews" ? "nav-item active" : "nav-item"}
    onClick={() => setPage("reviews")}
  >
    <span>◷</span> Review queue
    {queue.length > 0 && (
      <span className="nav-count">{queue.length}</span>
    )}
  </button>
)}

{user.role === "administrator" && (
  <>
    <button
      className={page === "history" ? "nav-item active" : "nav-item"}
      onClick={() => setPage("history")}
    >
      <span>▤</span> Decision history
    </button>
    <button
      className={page === "impact-lab" ? "nav-item active" : "nav-item"}
      onClick={() => setPage("impact-lab")}
    >
      <span>◎</span> Policy Impact Lab
    </button>
  </>
)}
        </nav>
        <div className="sidebar-bottom">
          <div className="user-card"><div className="avatar">{user.username.slice(0, 1).toUpperCase()}</div><div className="user-info"><strong>{user.username}</strong><span>{user.role}</span></div></div>
          <button className="signout-button" onClick={logout}>↪ Sign out</button>
        </div>
      </aside>

      <section className="main-panel">
                <header className="workspace-header">
          <div>
            <p className="eyebrow">POLICY OPERATIONS</p>
            <h1>
              {page === "overview"
                ? "Overview"
                : page === "policies"
                  ? "Policy library"
                  : page === "application"
                    ? "New application"
                    : page === "reviews"
                      ? "Review queue"
                      : page === "impact-lab" ? "Policy Change Impact Lab" : "Decision history"}
            </h1>
          </div>
          <div className="header-user">
            <span className="online-dot" />
            {user.username} · {user.role}
          </div>
        </header>
        {dataError && <div className="error-message page-message" role="alert">{dataError}<button onClick={() => void loadWorkspace(token, user)}>Retry</button></div>}
        {notice && <div className="success-message">{notice}</div>}
        {loadingData && <p className="loading-message">Loading your workspace…</p>}

        {page === "overview" && <>
          <section className="page-intro"><div><h2>Good to see you, {user.username}.</h2><p>Here is the current state of your policy decision workspace.</p></div><button className="primary-button compact" onClick={startNewApplication}>+ New application</button></section>
          <section className="stats-grid">
  <button
    type="button"
    className="stat-card stat-card-button"
    onClick={() => setPage("policies")}
    aria-label="Open policy library"
  >
    <span className="stat-label">Policy versions</span>
    <strong>{policies.length}</strong>
    <span className="stat-caption">Available in your library · View library →</span>
  </button>

  <button
    type="button"
    className="stat-card stat-card-button"
    onClick={() => setPage("policies")}
    aria-label="View active policies"
  >
    <span className="stat-label">Active policies</span>
    <strong>{policies.filter((p) => p.status === "active").length}</strong>
    <span className="stat-caption">Accepting submissions · View policies →</span>
  </button>

  <button
    type="button"
    className="stat-card stat-card-button"
    onClick={() => setPage("policies")}
    aria-label="Inspect validated policy rules"
  >
    <span className="stat-label">Validated rules</span>
    <strong>{validatedRuleCount}</strong>
    <span className="stat-caption">{extractedRuleCount} awaiting validation · Inspect rules →</span>
  </button>

  <button
    type="button"
    className="stat-card stat-card-button"
    onClick={() => setPage(user.role === "reviewer" ? "reviews" : "history")}
    aria-label={user.role === "reviewer" ? "Open review queue" : "Open decision history"}
  >
    <span className="stat-label">Pending reviews</span>
    <strong>{user.role === "reviewer" ? queue.length : pendingReviewCount}</strong>
    <span className="stat-caption">
      {user.role === "reviewer" ? "Open review queue →" : "Open decision history →"}
    </span>
  </button>
</section>
          <section className="content-card">
            <div className="section-heading"><div><h2>Active policy</h2><p>The policy currently available for application evaluation.</p></div><button className="text-button" onClick={() => setPage("policies")}>View policies →</button></div>
            {activePolicy ? <div className="policy-summary"><div className="policy-icon">▤</div><div className="policy-summary-text"><strong>{activePolicy.title}</strong><span>Version {activePolicy.version} · {policyDetails?.rules.length || 0} rules</span></div><span className="badge badge-green">Active</span></div> : <p className="empty-state">No active policy was found.</p>}
          </section>
          <section className="content-card">
            <div className="section-heading"><div><h2>Get started</h2><p>Choose what you want to do next.</p></div></div>
            <div className="quick-actions">
  <button onClick={startNewApplication}>
    <span className="quick-icon">＋</span>
    <strong>Submit an application</strong>
    <span>Evaluate an application against the active policy.</span>
  </button>

  <button onClick={() => setPage("policies")}>
    <span className="quick-icon">▤</span>
    <strong>Inspect policy rules</strong>
    <span>Review the current policy and its rule definitions.</span>
  </button>

  {user.role === "reviewer" && (
    <button onClick={() => setPage("reviews")}>
      <span className="quick-icon">◷</span>
      <strong>Review escalated cases</strong>
      <span>Examine cases that need a human decision.</span>
    </button>
  )}

  {user.role === "administrator" && (
    <button onClick={() => setPage("history")}>
      <span className="quick-icon">▤</span>
      <strong>Review decision history</strong>
      <span>Examine previous decisions, reviewer actions and recorded explanations.</span>
    </button>
  )}
</div>
          </section>
        </>}

        {page === "policies" && <section className="content-card">
          <div className="section-heading"><div><h2>Policy library</h2><p>Policies available to your account.</p></div></div>
          {policies.length === 0 ? <p className="empty-state">No policies were found.</p> : <div className="policy-list">
            {policies.map((policy) => <article className="policy-row" key={policy.id}>
              <div className="policy-icon">▤</div><div className="policy-summary-text"><strong>{policy.title}</strong><span>Version {policy.version} · {policy.policy_key}</span><span>{policy.policy_text}</span></div><span className={policy.status === "active" ? "badge badge-green" : "badge"}>{policy.status}</span>
            </article>)}
          </div>}
          {policyDetails && <div className="rules-section"><div className="section-heading"><div><h2>Rules in active policy</h2><p>{policyDetails.title} · Version {policyDetails.version}</p></div></div>
            {policyDetails.rules.map((rule) => <article className="rule-row" key={rule.id}><div><strong>{rule.name}</strong><p>{rule.target_field} {rule.operator} {displayValue(rule.threshold)}</p>{rule.evidence_passage && <p>{rule.evidence_passage}</p>}</div><span className={rule.status === "validated" ? "badge badge-green" : "badge"}>{rule.status}</span></article>)}
          </div>}
        </section>}

        {page === "application" && <section className="content-card">
          <div className="section-heading"><div><h2>Submit an application</h2><p>Enter the applicant information to evaluate against the active policy.</p></div></div>
          {!policyDetails && <p className="empty-state">No active policy is available. Please check the policy library.</p>}
          <form className="application-form" onSubmit={submitApplication}>
            <div className="form-grid">
              <div>
  <label htmlFor="applicantAge">
    Applicant age <span className="required-indicator">*</span>
  </label>
  <input
    id="applicantAge"
    type="number"
    min="0"
    value={applicantAge}
    onChange={(e) => setApplicantAge(e.target.value)}
    required
  />
</div>

<div>
  <label htmlFor="applicantCategory">
    Applicant category <span className="required-indicator">*</span>
  </label>
  <select
    id="applicantCategory"
    value={applicantCategory}
    required
    onChange={(e) => {
      const category = e.target.value;
      setApplicantCategory(category);

      if (category === "individual") {
        setLegalForm("");
        setOrganisationRegistered("Not applicable");
        setOrganisationName("");
        setOrganisationRegistrationNumber("");
      } else {
        setOrganisationRegistered("");
      }
    }}
  >
    <option value="">Select applicant category</option>
    <option value="individual">Individual</option>
    <option value="organisation">Organisation</option>
  </select>
</div>

<div>
  <label htmlFor="country">
    Country of residence or registration <span className="required-indicator">*</span>
  </label>
  <input
    id="country"
    type="text"
    value={country}
    onChange={(e) => setCountry(e.target.value)}
    placeholder="Enter country"
    required
  />
</div>

{applicantCategory === "organisation" && (
  <>
    <div>
      <label htmlFor="legalForm">
        Organisation legal form <span className="required-indicator">*</span>
      </label>
      <select
        id="legalForm"
        value={legalForm}
        onChange={(e) => setLegalForm(e.target.value)}
        required
      >
        <option value="">Select legal form</option>
        <option value="Company">Registered company</option>
        <option value="Nonprofit / NGO">Nonprofit / NGO</option>
        <option value="Sole proprietor">Sole proprietor</option>
        <option value="Unincorporated community organisation">
          Unincorporated community organisation
        </option>
        <option value="Cooperative">Cooperative</option>
        <option value="Association">Association</option>
        <option value="Other">Other</option>
      </select>
    </div>

    <div>
      <label htmlFor="registered">
        Organisation registration status <span className="required-indicator">*</span>
      </label>
      <select
        id="registered"
        required
        value={organisationRegistered}
        onChange={(e) => {
          setOrganisationRegistered(e.target.value);

          if (e.target.value !== "Yes") {
            setOrganisationRegistrationNumber("");
          }
        }}
      >
        <option value="">Select registration status</option>
        <option value="Yes">Yes — registered</option>
        <option value="No">No — not registered</option>
        <option value="Unknown">Unknown</option>
        <option value="Not applicable">Not applicable</option>
      </select>
    </div>

    <div>
      <label htmlFor="organisationName">
        Organisation or community name <span className="required-indicator">*</span>
      </label>
      <input
        id="organisationName"
        type="text"
        value={organisationName}
        onChange={(e) => setOrganisationName(e.target.value)}
        placeholder="Enter the organisation's name"
        required
      />
    </div>

    {organisationRegistered === "Yes" && (
      <div>
        <label htmlFor="organisationRegistrationNumber">
          Registration number
        </label>
        <input
          id="organisationRegistrationNumber"
          type="text"
          value={organisationRegistrationNumber}
          onChange={(e) =>
            setOrganisationRegistrationNumber(e.target.value)
          }
          placeholder="Enter registration number, if available"
        />
      </div>
    )}
  </>
)}
              <div><label htmlFor="funding">Funding amount requested <span className="required-indicator">*</span></label><input id="funding" type="number" min="0" step="0.01" value={fundingAmount} onChange={(e) => setFundingAmount(e.target.value)} required /></div>
              <div><label htmlFor="submissionDate">Submission date <span className="required-indicator">*</span></label><input id="submissionDate" type="date" value={submissionDate} onChange={(e) => setSubmissionDate(e.target.value)} required /></div>
              <div className="full-width"><label htmlFor="projectDescription">Project description <span className="required-indicator">*</span></label><textarea id="projectDescription" rows={3} value={projectDescription} onChange={(e) => setProjectDescription(e.target.value)} required /></div>
              <div className="full-width"><label htmlFor="impactStatement">Impact statement <span className="required-indicator">*</span></label><textarea id="impactStatement" rows={3} value={impactStatement} onChange={(e) => setImpactStatement(e.target.value)} required placeholder="Describe the expected community or social impact." /><span className="field-help">Explain the measurable benefits your project is expected to deliver.</span></div>
            </div>
            <div className="application-actions">
  <button
    type="submit"
    className="primary-button"
    disabled={submitting || !policyDetails}
  >
    {submitting ? "Evaluating…" : "Evaluate application"}
  </button>

  <button
    type="button"
    className="clear-button"
    onClick={clearApplicationForm}
    disabled={submitting}
  >
    ↻ Clear All
  </button>
</div>
          </form>
          {latestDecision && <section className="decision-result">
            <div className="section-heading"><div><h2>Evaluation result</h2><p>Decision ID: {latestDecision.id}</p></div><span className={`badge ${latestDecision.recommendation === "APPROVED" ? "badge-green" : ""}`}>{latestDecision.recommendation}</span></div>
            {latestDecision.escalationReasons?.length > 0 && <div><h3>Escalation reasons</h3><ul>{latestDecision.escalationReasons.map((reason, index) => <li key={index}>{reason}</li>)}</ul></div>}
            <div className="rule-results">{latestDecision.ruleResults?.map((result, index) => <article className="rule-row" key={`${result.ruleId}-${index}`}><div><strong>{result.ruleName}</strong><p>{result.explanation}</p><span>Observed: {displayValue(result.observedValue)}</span></div><span className={`badge ${result.status === "PASS" ? "badge-green" : ""}`}>{result.status}</span></article>)}</div>
          </section>}
        </section>}

        {page === "reviews" && <section className="content-card">
          <div className="section-heading">
  <div>
    <button
      className="text-button"
      onClick={() => setPage("overview")}
    >
      ← Back to Overview
    </button>
    <h2>Review queue</h2>
    <p>Human review does not change the machine recommendation.</p>
  </div>
  <button
    className="text-button"
    onClick={() => void loadWorkspace(token, user)}
  >
    Refresh queue
  </button>
</div>
          {user.role !== "reviewer" ? <p className="empty-state">Reviewer access is required to view this queue.</p> : queue.length === 0 ? <p className="empty-state">No cases are waiting for review.</p> : queue.map((item) => <article className="review-card" key={item.id}>
            <div className="section-heading"><div><h3>{item.id}</h3><p>{item.policyTitle} · Submitted {formatDate(item.submittedAt || item.createdAt)}</p></div><span className="badge">{item.recommendation}</span></div>
            {item.escalationReasons?.length > 0 && <div><strong>Escalation reasons</strong><ul>{item.escalationReasons.map((reason, index) => <li key={index}>{reason}</li>)}</ul></div>}
            <div className="organisation-verification">
  <strong>Applicant and organisation details</strong>

  <p>
    Applicant category:{" "}
    {String(item.applicantData.applicant_category ?? "Legacy application")}
  </p>

  <p>
    Country:{" "}
    {String(item.applicantData.country ?? "Not recorded")}
  </p>

  {item.applicantData.applicant_category === "organisation" && (
    <>
      <p>
        Legal form:{" "}
        {String(item.applicantData.legal_form ?? "Not recorded")}
      </p>

      <p>
        Organisation name:{" "}
        {String(item.applicantData.organisation_name ?? "Not supplied")}
      </p>

      <p>
        Registration status:{" "}
        {String(item.applicantData.organisation_registered ?? "Not recorded")}
      </p>

      <p>
        Registration number:{" "}
        {String(item.applicantData.organisation_registration_number ?? "Not supplied")}
      </p>

      <p>
        Independent verification:{" "}
        {String(item.applicantData.organisation_verification_status ?? "Not recorded")}
      </p>

      {typeof item.applicantData.organisation_verification_evidence === "string" && (
        <p>
          Verification evidence:{" "}
          {item.applicantData.organisation_verification_evidence}
        </p>
      )}
    </>
  )}

  {item.applicantData.applicant_category === "individual" && (
    <p>Organisation registration: Not applicable to individual applicants.</p>
  )}
</div>
{(item.applicantData.applicant_category === "organisation" ||
  item.applicantData.applicant_category === undefined) &&
  item.applicantData.organisation_registered === "Yes" && (
    <div className="organisation-verification">
      <div className="review-actions">
        <button
          className="primary-button"
          disabled={verifyingId === item.id}
          onClick={() => void verifyOrganisation(item.id)}
        >
          {verifyingId === item.id
            ? "Verifying..."
            : "Verify organisation"}
        </button>

        <button
          className="secondary-button"
          disabled={verifyingId === item.id}
          onClick={() => void loadVerificationHistory(item.id)}
        >
          Load verification history
        </button>
      </div>

      {(verificationHistory[item.id] || []).length > 0 && (
        <div className="verification-history">
          <strong>Verification history</strong>

          {verificationHistory[item.id].map((record) => (
            <div className="verification-record" key={record.id}>
              <p><strong>Status:</strong> {record.status}</p>
              <p><strong>Provider:</strong> {record.provider}</p>
              <p><strong>Checked:</strong> {formatDate(record.checked_at)}</p>
              <p><strong>Reviewer:</strong> {record.reviewer_username}</p>
              <p><strong>Evidence:</strong> {record.evidence_summary}</p>
              {record.reason && (
                <p><strong>Reason:</strong> {record.reason}</p>
              )}
            </div>
          ))}
        </div>
      )}

      {verificationHistory[item.id]?.length === 0 && (
        <p>No verification attempts have been recorded yet.</p>
      )}
    </div>
  )}

<details>
  <summary>Full applicant data</summary>
  <pre>{JSON.stringify(item.applicantData, null, 2)}</pre>
</details>
            <label htmlFor={`notes-${item.id}`}>Review explanation <span className="required-indicator">*</span></label>
<textarea id={`notes-${item.id}`} rows={3} placeholder="Explain why you approve this application or why you are overriding the machine recommendation." value={reviewNotes[item.id] || ""} onChange={(e) => setReviewNotes((old) => ({ ...old, [item.id]: e.target.value }))} />
<span className="field-help">For approval, explain why the application can be accepted. For rejection, explain why the machine recommendation should be overridden.</span>
            <div className="review-actions">
  <button
    className="primary-button"
    disabled={reviewingId === item.id}
    onClick={() => void submitReview(item.id, "APPROVE")}
  >
    Record approval
  </button>

  <button
    className="secondary-button"
    disabled={reviewingId === item.id}
    onClick={() => void submitReview(item.id, "OVERRIDE")}
  >
    Record denial
  </button>
</div>
                    </article>)}
                  </section>}

       
{page === "history" && user.role === "administrator" && (
  <section className="content-card history-page">
    <div className="section-heading">
      <div>
        <button className="text-button" onClick={() => setPage("overview")}>
          ← Back to Overview
        </button>
        <h2>Decision history</h2>
        <p>Track automated recommendations and human review actions.</p>
      </div>
      <button
        className="secondary-button"
        onClick={() => void loadWorkspace(token, user)}
      >
        ↻ Refresh history
      </button>
    </div>

    <div className="history-summary-grid">
      <article className="history-stat">
        <span>Total decisions</span>
        <strong>{history.length}</strong>
      </article>
      <article className="history-stat">
        <span>Approved</span>
        <strong>{history.filter((item) => item.recommendation === "APPROVED").length}</strong>
      </article>
      <article className="history-stat">
        <span>Denied</span>
        <strong>{history.filter((item) => item.recommendation === "DENIED").length}</strong>
      </article>
      <article className="history-stat">
        <span>Escalated</span>
        <strong>{history.filter((item) => item.recommendation === "ESCALATED").length}</strong>
      </article>
      <article className="history-stat">
        <span>Pending review</span>
        <strong>{pendingReviewCount}</strong>
      </article>
    </div>

    <div className="history-toolbar">
      <input
        type="search"
        aria-label="Search decision history"
        placeholder="Search decision ID, reviewer or explanation..."
        value={historySearch}
        onChange={(event) => setHistorySearch(event.target.value)}
      />

      <select
        aria-label="Filter by machine recommendation"
        value={historyRecommendation}
        onChange={(event) =>
          setHistoryRecommendation(event.target.value as "ALL" | Recommendation)
        }
      >
        <option value="ALL">All recommendations</option>
        <option value="APPROVED">Approved</option>
        <option value="DENIED">Denied</option>
        <option value="ESCALATED">Escalated</option>
      </select>

      <select
        aria-label="Filter by human review status"
        value={historyReviewStatus}
        onChange={(event) =>
          setHistoryReviewStatus(event.target.value as "ALL" | "REVIEWED" | "PENDING")
        }
      >
        <option value="ALL">All review statuses</option>
        <option value="REVIEWED">Reviewed</option>
        <option value="PENDING">Pending review</option>
      </select>

      <button
        className="secondary-button"
        onClick={() => {
          setHistorySearch("");
          setHistoryRecommendation("ALL");
          setHistoryReviewStatus("ALL");
        }}
      >
        Clear filters
      </button>
    </div>

    <p className="history-results-count">
      Showing {filteredHistory.length} of {history.length} decisions
    </p>

    {history.length === 0 ? (
      <p className="empty-state">No decision history is available.</p>
    ) : filteredHistory.length === 0 ? (
      <p className="empty-state">
        No decisions match your search or selected filters.
      </p>
    ) : (
      <div className="history-list">
        {filteredHistory.map((item) => {
          const reviewed = Boolean(item.reviewAction || item.reviewCreatedAt);

          return (
            <article className="history-card" key={item.id}>
              <div className="history-card-header">
                <div className="history-identity">
                  <span className="history-label">DECISION ID</span>
                  <strong>{item.id}</strong>
                  <span className="history-date">
                    Recorded {formatDate(item.decisionCreatedAt)}
                  </span>
                </div>

                <span className={`badge status-${item.recommendation.toLowerCase()}`}>
                  {item.recommendation}
                </span>
              </div>
<div className="organisation-verification">
  <strong>Applicant and organisation details</strong>

  <p>
    Applicant category:{" "}
    {String(item.applicantData?.applicant_category ?? "Legacy application")}
  </p>

  <p>
    Country:{" "}
    {String(item.applicantData?.country ?? "Not recorded")}
  </p>

  {item.applicantData?.applicant_category === "organisation" && (
    <>
      <p>
        Legal form:{" "}
        {String(item.applicantData.legal_form ?? "Not recorded")}
      </p>

      <p>
        Organisation name:{" "}
        {String(item.applicantData.organisation_name ?? "Not supplied")}
      </p>

      <p>
        Registration status:{" "}
        {String(item.applicantData.organisation_registered ?? "Not recorded")}
      </p>

      <p>
        Registration number:{" "}
        {String(item.applicantData.organisation_registration_number ?? "Not supplied")}
      </p>

      <p>
        Independent verification:{" "}
        {String(item.applicantData.organisation_verification_status ?? "Not recorded")}
      </p>

      {typeof item.applicantData.organisation_verification_evidence === "string" && (
        <p>
          Verification evidence:{" "}
          {item.applicantData.organisation_verification_evidence}
        </p>
      )}
    </>
  )}

  {item.applicantData?.applicant_category === "individual" && (
    <p>Organisation registration: Not applicable to individual applicants.</p>
  )}
</div>
              <div className="history-review-section">
                <div className="history-review-heading">
                  <strong>Human review</strong>
                  {item.reviewAction ? (
                    <span className={`badge ${item.reviewAction === "APPROVE" ? "badge-green" : "badge-red"}`}>
                      {item.reviewOutcome}
                    </span>
                  ) : (
                    <span className={`badge ${item.recommendation === "ESCALATED" ? "badge-amber" : ""}`}>
                      {item.recommendation === "ESCALATED"
                        ? "Awaiting human review"
                        : "No review required"}
                    </span>
                  )}
                </div>

                {reviewed ? (
                  <>
                    <div className="history-review-meta">
                      <div>
                        <span>Reviewer</span>
                        <strong>{item.reviewerUsername || "Unknown reviewer"}</strong>
                      </div>
                      <div>
                        <span>Review date</span>
                        <strong>{formatDate(item.reviewCreatedAt || undefined)}</strong>
                      </div>
                    </div>

                    <div className="history-reason">
                      <span>Reviewer explanation</span>
                      <p>{item.reviewReason || "No review reason recorded."}</p>
                    </div>
                  </>
                ) : (
                  <p className="history-no-review">
                    {item.recommendation === "ESCALATED"
                      ? "This decision is waiting for a reviewer to examine the outstanding information."
                      : "This recommendation has no recorded human-review action."}
                  </p>
                )}
              </div>
              <div className="decision-inspection">
                <button
                  type="button"
                  className="decision-inspection-toggle"
                  onClick={() => void toggleDecisionInspection(item.id)}
                  disabled={Boolean(inspectionLoadingId) && inspectionLoadingId !== item.id}
                >
                  {inspectionId === item.id ? "Close decision details" : "Inspect decision"}
                </button>

                {inspectionId === item.id && (
                  <div className="decision-inspection-panel">
                    {inspectionLoadingId === item.id ? (
                      <p>Loading saved decision evidence...</p>
                    ) : inspectionError ? (
                      <div className="decision-inspection-error">
                        <p>{inspectionError}</p>
                        <button
                          type="button"
                          className="secondary-button"
                          onClick={() => void loadDecisionInspection(item.id)}
                        >
                          Retry
                        </button>
                      </div>
                    ) : inspectionDetails[item.id] ? (
                      (() => {
                        const detail = inspectionDetails[item.id];

                        return (
                          <>
                            <section className="decision-inspection-section">
                              <h3>Original machine evaluation</h3>
                              <p>
                                Recommendation: <strong>{detail.decision.recommendation}</strong>
                              </p>
                              <p>Policy version: {detail.decision.policy_version_id}</p>
                              <p>Submitted: {formatDate(detail.decision.submitted_at)}</p>
                              <p>Evaluated: {formatDate(detail.decision.created_at)}</p>

                              <h4>Escalation reasons</h4>
                              {detail.decision.escalationReasons?.length ? (
                                <ul>
                                  {detail.decision.escalationReasons.map((reason, index) => (
                                    <li key={`${index}-${reason}`}>{reason}</li>
                                  ))}
                                </ul>
                              ) : (
                                <p>No escalation reasons recorded.</p>
                              )}
                            </section>

                            <section className="decision-inspection-section">
                              <h3>Saved applicant data</h3>
                              <dl className="decision-inspection-data">
                                {Object.entries(detail.decision.applicantData || {}).map(
                                  ([key, value]) => (
                                    <div key={key}>
                                      <dt>{key.replace(/_/g, " ")}</dt>
                                      <dd>{displayValue(value)}</dd>
                                    </div>
                                  )
                                )}
                              </dl>
                            </section>

                            <section className="decision-inspection-section">
                              <h3>Rule-by-rule evaluation evidence</h3>
                              {detail.ruleSnapshots.length === 0 ? (
                                <p>No saved rule snapshots were returned.</p>
                              ) : (
                                <div className="decision-inspection-rules">
                                  {detail.ruleSnapshots.map((snapshot) => {
                                    const result = detail.ruleResults.find(
                                      (entry) => entry.snapshot_id === snapshot.id
                                    );

                                    return (
                                      <article
                                        className="decision-inspection-rule"
                                        key={snapshot.id}
                                      >
                                        <div className="decision-inspection-rule-heading">
                                          <strong>{snapshot.rule_name}</strong>
                                          <span className={`badge status-${String(
                                            result?.result || snapshot.rule_status
                                          ).toLowerCase()}`}>
                                            {result?.result || snapshot.rule_status}
                                          </span>
                                        </div>
                                        <p>Rule version: {snapshot.rule_version}</p>
                                        <p>Rule type: {snapshot.rule_type}</p>
                                        <p>Target field: {snapshot.target_field}</p>
                                        <p>Operator: {snapshot.operator}</p>
                                        <p>Threshold: {displayValue(snapshot.threshold)}</p>
                                        <p>
                                          Evidence passage: {snapshot.evidence_passage || "Not recorded"}
                                        </p>
                                        <p>
                                          Observed value:{" "}
                                          {result
                                            ? displayValue(parseInspectionValue(result.observed_value_json))
                                            : "No matching rule result"}
                                        </p>
                                        <p>
                                          Evaluation explanation:{" "}
                                          {result?.explanation || "No explanation recorded"}
                                        </p>
                                      </article>
                                    );
                                  })}
                                </div>
                              )}
                            </section>

                            <section className="decision-inspection-section">
                              <h3>Human review record</h3>
                              {detail.review ? (
                                <>
                                  <p>Review action: <strong>{detail.review.label}</strong></p>
                                  <p>Reviewer: {detail.review.reviewer_username}</p>
                                  <p>Review date: {formatDate(detail.review.created_at)}</p>
                                  <p>Reviewer explanation: {detail.review.reason}</p>
                                </>
                              ) : (
                                <p>No human review action is recorded for this decision.</p>
                              )}
                              <p className="decision-inspection-separation">
                                The human review record is separate from the original
                                machine recommendation shown above.
                              </p>
                            </section>
                          </>
                        );
                      })()
                    ) : null}
                  </div>
                )}
              </div>            </article>

          );
        })}
      </div>
    )}
  </section>
)}
        {page === "impact-lab" && user.role === "administrator" && (
          <PolicyImpactLab token={token} policies={policies} history={history} />
        )}
 </section>
</main>
  );
}
