
import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import request from "supertest";

async function loadApp(
  nodeEnv: "development" | "production",
  frontendUrl: string
) {
  vi.resetModules();

  vi.stubEnv("NODE_ENV", nodeEnv);
  vi.stubEnv("FRONTEND_URL", frontendUrl);

  const { app } = await import("../src/app.js");

  return app;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("CORS security", () => {
  it("allows an explicitly configured frontend origin in production", async () => {
    const app = await loadApp(
      "production",
      "https://frontend.example.com"
    );

    const response = await request(app)
      .get("/api/health")
      .set("Origin", "https://frontend.example.com");

    expect(response.status).toBe(200);
    expect(response.headers["access-control-allow-origin"])
      .toBe("https://frontend.example.com");
  });

  it("does not allow an unconfigured origin in production", async () => {
    const app = await loadApp(
      "production",
      "https://frontend.example.com"
    );

    const response = await request(app)
      .get("/api/health")
      .set("Origin", "https://untrusted.example.com");

    expect(response.status).toBe(200);
    expect(response.headers["access-control-allow-origin"])
      .toBeUndefined();
  });

  it("does not allow localhost origins in production unless configured", async () => {
    const app = await loadApp("production", "");

    const response = await request(app)
      .get("/api/health")
      .set("Origin", "http://localhost:5173");

    expect(response.status).toBe(200);
    expect(response.headers["access-control-allow-origin"])
      .toBeUndefined();
  });

  it("allows localhost origins during development", async () => {
    const app = await loadApp("development", "");

    const response = await request(app)
      .get("/api/health")
      .set("Origin", "http://localhost:5173");

    expect(response.status).toBe(200);
    expect(response.headers["access-control-allow-origin"])
      .toBe("http://localhost:5173");
  });

  it("allows requests without an Origin header", async () => {
    const app = await loadApp("production", "");

    const response = await request(app)
      .get("/api/health");

    expect(response.status).toBe(200);
  });
});
