import { describe, it, expect, beforeAll, afterAll } from "vitest";
const express = require("express");
const { sanitizeInput } = require("../middleware/validate");
const authRoutes = require("./auth");

// Spins up the real auth router on an ephemeral port. Every case here is
// rejected by validation before a controller runs, so no database is needed.
let server;
let baseUrl;

beforeAll(async () => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
  const app = express();
  app.use(express.json());
  app.use(sanitizeInput);
  app.use("/auth", authRoutes);
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

afterAll(() => new Promise((resolve) => server.close(resolve)));

const post = (path, body) =>
  fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

describe("auth route validation", () => {
  it("rejects a NoSQL-injection login payload with 422 instead of crashing", async () => {
    const res = await post("/auth/login", { email: "admin@claimassist.demo", password: { $ne: null } });
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.success).toBe(false);
  });

  it("rejects a malformed email on login", async () => {
    const res = await post("/auth/login", { email: "not-an-email", password: "Demo1234!" });
    expect(res.status).toBe(422);
  });

  it("requires a name on register", async () => {
    const res = await post("/auth/register", { email: "new@claimassist.demo", password: "longenough1" });
    expect(res.status).toBe(422);
    expect((await res.json()).error).toMatch(/name/i);
  });

  it("rejects an oversized password", async () => {
    const res = await post("/auth/login", { email: "a@b.co", password: "x".repeat(500) });
    expect(res.status).toBe(422);
  });
});
