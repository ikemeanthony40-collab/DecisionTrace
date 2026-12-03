# ExecutionVerifier — Deployment and Judge Access Runbook

**Last verified:** 3 December 2026

## 1. Public judge access

**Frontend:** https://decision-trace-beige.vercel.app/

**Backend:** https://decisiontrace-api.onrender.com

**Health endpoint:** https://decisiontrace-api.onrender.com/api/health

The public frontend and backend were verified on 3 December 2026. The frontend returned HTTP 200. The backend health endpoint returned HTTP 200 with status `ok` and application `ExecutionVerifier`.

The `judge_admin` account successfully logged in through a private browser session. The administrator dashboard loaded, the completed 13-case synthetic simulation was visible, and Independent Decision Testing returned both expected outcomes:

- Threshold 500,000; observed turnover 750,000: APPROVED / PASS.
- Threshold 800,000; observed turnover 750,000: DENIED / FAIL.

Independent Decision Testing did not create a simulation run.

## 2. Instructions for judges

Give judges this application URL:

https://decision-trace-beige.vercel.app/

Provide the username and password privately. Never publish passwords in this repository, public submission text, screenshots, videos, or issue trackers.

The verified administrator username is `judge_admin`. Confirm the current password privately before distributing access. Changing environment variables does not change an existing account password; authentication checks the stored account password hash in the selected database.

After login, judges should open the Policy Change Impact Lab. Independent Decision Testing is available inside that lab.

## 3. Verified hosting and database

- Frontend: Vercel.
- Backend: Render service `decisiontrace-api`.
- Database provider: Neon.
- Neon project: `ExecutionVerifier-Judge`.
- Neon branch: `production`.
- Database: `executionverifier_judges`.
- Connection type: direct, non-pooler.
- Verified database host: `ep-soft-haze-bboz1ep4.c-15.us-east-1.aws.neon.tech`.

Render's `DATABASE_URL` must point to this dedicated judge database. Do not substitute another project, branch, database, or endpoint without repeating the verification procedure.

Never store a complete connection string, password, JWT secret, or other credential in this document or source control.

## 4. Root cause of the login incident

The backend environment loader is `packages/backend/src/config/env.ts`.

It loads the project-root `.env` first and `packages/backend/.env` second. The second dotenv load does not override variables already defined by the first. A process-level `DATABASE_URL` also takes precedence over values loaded from either file.

The earlier local login attempt used `decisiontrace_test`, which did not contain the judge account. Render was also initially connected to a different Neon database. This caused HTTP 401 responses even though the judge account existed in the isolated judge database.

The issue was corrected by configuring Render's `DATABASE_URL` to the direct Neon connection for `executionverifier_judges`. Public login then succeeded.

**Lesson:** An HTTP 401 does not by itself prove that a password is wrong. Verify the database selected by the running backend and confirm the account exists there before investigating credentials.

## 5. Database identity checks

Before investigating login failures or changing deployment settings:

1. Confirm the intended hosting service and environment.
2. Confirm the database project, branch, and database name.
3. Confirm whether the connection should use the direct or pooled endpoint.
4. Verify the connected database with the read-only query `SELECT current_database();`.
5. If necessary, inspect only non-secret account fields such as username and role.
6. Confirm the expected account exists in that database.
7. Only then investigate the supplied username and password.

Never select, print, copy, or share password hashes. Do not run seed scripts, migrations, resets, or account-creation scripts as the first response to a login failure.

## 6. Safe local environment handling

For a local session using the judge database, set `DATABASE_URL` only in the current PowerShell process using a secure prompt. Do not permanently replace the root `.env` or commit a connection string.

Close the PowerShell session when finished to clear its process-level environment variable.

Remember that the project-root `.env` is loaded before `packages/backend/.env`, and the latter does not override variables already set.

## 7. Deployment smoke test

After a deployment or database configuration change:

1. Check `https://decisiontrace-api.onrender.com/api/health` and confirm HTTP 200.
2. Open `https://decision-trace-beige.vercel.app/`.
3. Test login in a private browser session.
4. Confirm the expected administrator dashboard and policy load.
5. Open the Policy Change Impact Lab.
6. Confirm the completed 13-case demonstration is visible.
7. Test both passing and failing Independent Decision Testing examples.
8. Confirm the independent test did not create a simulation run.
9. Record the date, deployed commit, and observed results.

A successful health check alone does not prove that login or application workflows work.

## 8. Troubleshooting

- Frontend unavailable: inspect the Vercel deployment and frontend URL.
- Backend health failure: inspect Render service status and deployment logs.
- Login returns 401: verify database identity and account existence before investigating credentials.
- Expected policy or simulation missing: confirm the selected database and its demo data.
- Independent test fails: inspect its API response and request validation.

Do not ask anyone to disclose passwords in support messages. Do not expose database connection strings, JWT secrets, password hashes, or private environment-variable output.

## 9. Change control and safety

Any change to the frontend URL, backend service, backend environment variables, Neon project, branch, database, endpoint, or judge account requires a fresh deployment verification.

Update this runbook and `VERIFICATION.md` only after the new configuration has actually been tested. Preserve previous verification evidence.

The public judge deployment is a demonstration environment using synthetic data and an isolated judge database. It is not a live production decision service. Candidate policies are not automatically activated, and simulation results do not automatically change live decisions.
