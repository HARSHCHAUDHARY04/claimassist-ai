import { describe, it, expect, vi, beforeEach } from "vitest";
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const Organization = require("../models/Organization");
const { currentOrganization } = require("../utils/tenantContext");
const { requireAuth, requireRole } = require("./auth");

function mockFindById(user) {
  return vi.spyOn(User, "findById").mockReturnValue({
    select: () => ({ lean: () => Promise.resolve(user) }),
  });
}

describe("requireAuth middleware", () => {
  const secret = "test-jwt-secret-key-123456";

  beforeEach(() => {
    vi.restoreAllMocks();
    process.env.JWT_SECRET = secret;
  });

  it("returns 401 when Authorization header is missing", async () => {
    const req = { headers: {} };
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    const next = vi.fn();

    await requireAuth(req, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ success: false, error: "Authentication required." });
    expect(next).not.toHaveBeenCalled();
  });

  it("returns 401 when token is invalid", async () => {
    const req = { headers: { authorization: "Bearer invalid.jwt.token" } };
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    const next = vi.fn();

    await requireAuth(req, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ success: false, error: "Invalid or expired token." });
    expect(next).not.toHaveBeenCalled();
  });

  it("loads the user from the database and calls next() with a valid token", async () => {
    const token = jwt.sign({ id: "user123", role: "reviewer", name: "Old Name", email: "admin@demo.com" }, secret);
    // The database says admin: the stored role wins over the token's.
    mockFindById({ _id: "user123", role: "admin", name: "Dr. Demo", email: "admin@demo.com", organization: "org-1" });

    const req = { headers: { authorization: `Bearer ${token}` } };
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    let orgSeenByNext = null;
    const next = vi.fn(() => { orgSeenByNext = currentOrganization(); });

    await requireAuth(req, res, next);
    expect(req.user).toEqual({ id: "user123", role: "admin", name: "Dr. Demo", email: "admin@demo.com", organization: "org-1" });
    expect(next).toHaveBeenCalled();
    // Everything after requireAuth runs inside the user's hospital.
    expect(orgSeenByNext).toBe("org-1");
  });

  it("moves an account from before multi-hospital support into the default hospital", async () => {
    const token = jwt.sign({ id: "old1" }, secret);
    mockFindById({ _id: "old1", role: "reviewer", name: "Old", email: "old@demo.com" });
    vi.spyOn(Organization, "getDefault").mockResolvedValue({ _id: "default-org" });
    const update = vi.spyOn(User, "updateOne").mockResolvedValue({});

    const req = { headers: { authorization: `Bearer ${token}` } };
    const next = vi.fn();
    await requireAuth(req, { status: vi.fn().mockReturnThis(), json: vi.fn() }, next);
    expect(update).toHaveBeenCalledWith({ _id: "old1", organization: null }, { organization: "default-org" });
    expect(req.user.organization).toBe("default-org");
    expect(next).toHaveBeenCalled();
  });

  it("returns 401 when the token is valid but the user was deleted", async () => {
    const token = jwt.sign({ id: "gone", role: "admin" }, secret);
    mockFindById(null);

    const req = { headers: { authorization: `Bearer ${token}` } };
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    const next = vi.fn();

    await requireAuth(req, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });
});

describe("requireRole middleware", () => {
  it("allows access when user role matches allowed roles", () => {
    const middleware = requireRole("admin");
    const req = { user: { id: "1", role: "admin" } };
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    const next = vi.fn();

    middleware(req, res, next);
    expect(next).toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled();
  });

  it("returns 403 when user role is not permitted", () => {
    const middleware = requireRole("admin");
    const req = { user: { id: "2", role: "reviewer" } };
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    const next = vi.fn();

    middleware(req, res, next);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({
      success: false,
      error: "You do not have permission to perform this action.",
    });
    expect(next).not.toHaveBeenCalled();
  });

  it("allows access if user matches any of multiple roles", () => {
    const middleware = requireRole("admin", "reviewer");
    const req = { user: { id: "3", role: "reviewer" } };
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    const next = vi.fn();

    middleware(req, res, next);
    expect(next).toHaveBeenCalled();
  });
});
