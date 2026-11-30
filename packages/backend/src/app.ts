
import "./config/env.js";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import {
  authenticateUser,
} from "./auth/auth.service.js";
import {
  requireAuthentication,
} from "./auth/auth.middleware.js";
import { policyRouter } from "./policies/policy.routes.js";
import { decisionRouter } from "./decisions/decision.routes.js";
import { verificationRouter } from "./verification/verification.routes.js";
import { simulationRouter } from "./simulations/simulation.routes.js";
import "./verification/verification.bootstrap.js";
export const app = express();


const allowedOrigins = (process.env.FRONTEND_URL ?? "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const isDevelopment = process.env.NODE_ENV === "development";

function isLocalDevelopmentOrigin(origin: string): boolean {
  try {
    const url = new URL(origin);

    return (
      url.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]", "::1"].includes(url.hostname)
    );
  } catch {
    return false;
  }
}

app.use(helmet());

app.use(
  cors({
    origin: (origin, callback) => {
      // Requests without an Origin header are not browser CORS requests.
      if (!origin) {
        callback(null, true);
        return;
      }

      // Explicitly configured frontend origins are allowed.
      if (allowedOrigins.includes(origin)) {
        callback(null, true);
        return;
      }

      // Permit loopback origins only during development.
      if (isDevelopment && isLocalDevelopmentOrigin(origin)) {
        callback(null, true);
        return;
      }

      // Reject unapproved browser origins.
      callback(null, false);
    },
  })
);

app.use(express.json({ limit: "100kb" }));
app.use("/api/policies", policyRouter);
app.use("/api/decisions", decisionRouter);
app.use("/api/verification", verificationRouter);
app.use("/api/simulations", simulationRouter);

app.get("/api/health", (_req, res) => {
  res.json({
    status: "ok",
    application: "ExecutionVerifier API",
  });
});

// Log in with a username and password.
app.post("/api/auth/login", async (req, res, next) => {
  try {
    const { username, password } = req.body ?? {};

    if (
      typeof username !== "string" ||
      typeof password !== "string" ||
      username.trim().length === 0 ||
      password.length === 0 ||
      username.length > 100 ||
      password.length > 1024
    ) {
      res.status(400).json({
        error: "A valid username and password are required.",
      });
      return;
    }

    const result = await authenticateUser(username.trim(), password);

    if (!result) {
      res.status(401).json({
        error: "Invalid username or password.",
      });
      return;
    }

    res.json({
      token: result.token,
      tokenType: "Bearer",
      expiresIn: 28800,
      user: result.user,
    });
  } catch (error) {
    next(error);
  }
});

// Return the identity associated with the supplied token.
app.get("/api/auth/me", requireAuthentication, (req, res) => {
  res.json({
    user: req.user,
  });
});

// Return a consistent error for unexpected server failures.
app.use(
  (
    error: unknown,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction
  ) => {
    console.error("API request failed:", error);

    res.status(500).json({
      error: "An unexpected server error occurred.",
    });
  }
);
