import { describe, it, expect, vi, beforeEach } from "vitest";

const User = require("../models/User");
const AuditLog = require("../models/AuditLog");
const Organization = require("../models/Organization");
const { forgotPassword, resetPassword } = require("./authController");

describe("authController - Password Reset", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(AuditLog, "create").mockResolvedValue({});
    process.env.JWT_SECRET = "test-secret";
  });

  describe("forgotPassword", () => {
    it("returns 422 if email is missing", async () => {
      const req = { body: {}, headers: {}, socket: { remoteAddress: "127.0.0.1" } };
      const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
      const next = vi.fn();

      await forgotPassword(req, res, next);
      expect(res.status).toHaveBeenCalledWith(422);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: "Email is required." }));
    });

    it("returns generic success message even if user not found", async () => {
      vi.spyOn(User, "findOne").mockResolvedValue(null);
      const req = { body: { email: "nonexistent@test.com" }, headers: {}, socket: { remoteAddress: "127.0.0.1" } };
      const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
      const next = vi.fn();

      await forgotPassword(req, res, next);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
    });

    it("generates token and saves user when email exists", async () => {
      const mockSave = vi.fn().mockResolvedValue(true);
      const mockUser = {
        _id: "507f1f77bcf86cd799439011",
        email: "test@example.com",
        name: "Test User",
        save: mockSave,
      };
      vi.spyOn(User, "findOne").mockResolvedValue(mockUser);

      const req = { body: { email: "test@example.com" }, headers: {}, socket: { remoteAddress: "127.0.0.1" } };
      const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
      const next = vi.fn();

      await forgotPassword(req, res, next);
      expect(mockUser.resetPasswordToken).toBeDefined();
      expect(mockUser.resetPasswordExpires).toBeDefined();
      expect(mockSave).toHaveBeenCalled();
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
    });
  });

  describe("resetPassword", () => {
    it("returns 422 if token or new password is missing", async () => {
      const req = { body: { token: "tok123" }, headers: {}, socket: { remoteAddress: "127.0.0.1" } };
      const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
      const next = vi.fn();

      await resetPassword(req, res, next);
      expect(res.status).toHaveBeenCalledWith(422);
    });

    it("returns 422 if new password is too short", async () => {
      const req = { body: { token: "tok123", newPassword: "123" }, headers: {}, socket: { remoteAddress: "127.0.0.1" } };
      const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
      const next = vi.fn();

      await resetPassword(req, res, next);
      expect(res.status).toHaveBeenCalledWith(422);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ error: "New password must be at least 8 characters long." })
      );
    });

    it("returns 400 if token is invalid or expired", async () => {
      vi.spyOn(User, "findOne").mockResolvedValue(null);
      const req = { body: { token: "invalidtoken", newPassword: "ValidPassword123!" }, headers: {}, socket: { remoteAddress: "127.0.0.1" } };
      const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
      const next = vi.fn();

      await resetPassword(req, res, next);
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ error: "Invalid or expired reset token." })
      );
    });

    it("resets password and clears reset token on success", async () => {
      const mockSave = vi.fn().mockResolvedValue(true);
      const mockUser = {
        _id: "507f1f77bcf86cd799439011",
        name: "Test User",
        resetPasswordToken: "somehash",
        resetPasswordExpires: new Date(Date.now() + 10000),
        save: mockSave,
      };
      vi.spyOn(User, "findOne").mockResolvedValue(mockUser);

      const req = {
        body: { token: "validtoken", newPassword: "NewSecurePassword123!" },
        headers: {},
        socket: { remoteAddress: "127.0.0.1" },
      };
      const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
      const next = vi.fn();

      await resetPassword(req, res, next);
      expect(mockUser.resetPasswordToken).toBeNull();
      expect(mockUser.resetPasswordExpires).toBeNull();
      expect(mockSave).toHaveBeenCalled();
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
    });
  });
});

describe("authController - register", () => {
  const { register } = require("./authController");

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(AuditLog, "create").mockResolvedValue({});
    process.env.JWT_SECRET = "test-secret";
  });

  const DEFAULT_ORG = { _id: "64b000000000000000000001", name: "Default Hospital" };
  const OTHER_ORG = { _id: "64b000000000000000000002", name: "City Hospital", inviteCode: "ABC123DEF0" };

  it("always creates a reviewer, even when the request asks for admin", async () => {
    vi.spyOn(User, "findOne").mockResolvedValue(null);
    vi.spyOn(Organization, "getDefault").mockResolvedValue(DEFAULT_ORG);
    const create = vi.spyOn(User, "create").mockImplementation(async (doc) => ({ _id: "507f1f77bcf86cd799439011", ...doc }));
    const req = { body: { name: "Eve", email: "eve@test.com", password: "LongEnough1", role: "admin" }, headers: {}, socket: {} };
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };

    await register(req, res, vi.fn());
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ role: "reviewer", organization: DEFAULT_ORG._id }));
    expect(res.status).toHaveBeenCalledWith(201);
  });

  it("joins an existing hospital as a reviewer with a valid invite code", async () => {
    vi.spyOn(User, "findOne").mockResolvedValue(null);
    const findOrg = vi.spyOn(Organization, "findOne").mockResolvedValue(OTHER_ORG);
    const create = vi.spyOn(User, "create").mockImplementation(async (doc) => ({ _id: "507f1f77bcf86cd799439012", ...doc }));
    const req = { body: { name: "Raj", email: "raj@test.com", password: "LongEnough1", inviteCode: " abc123def0 " }, headers: {}, socket: {} };
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };

    await register(req, res, vi.fn());
    expect(findOrg).toHaveBeenCalledWith({ inviteCode: "ABC123DEF0" });
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ role: "reviewer", organization: OTHER_ORG._id }));
    expect(res.json.mock.calls[0][0].data.user.organization.name).toBe("City Hospital");
  });

  it("rejects an unknown invite code without creating an account", async () => {
    vi.spyOn(User, "findOne").mockResolvedValue(null);
    vi.spyOn(Organization, "findOne").mockResolvedValue(null);
    const create = vi.spyOn(User, "create");
    const req = { body: { name: "Raj", email: "raj@test.com", password: "LongEnough1", inviteCode: "WRONG" }, headers: {}, socket: {} };
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };

    await register(req, res, vi.fn());
    expect(res.status).toHaveBeenCalledWith(422);
    expect(create).not.toHaveBeenCalled();
  });

  it("makes the person who creates a new hospital its admin", async () => {
    vi.spyOn(User, "findOne").mockResolvedValue(null);
    vi.spyOn(Organization, "exists").mockResolvedValueOnce({ _id: "x" }).mockResolvedValueOnce(null);
    const createOrg = vi.spyOn(Organization, "create").mockImplementation(async (doc) => ({ _id: "64b000000000000000000003", ...doc }));
    const create = vi.spyOn(User, "create").mockImplementation(async (doc) => ({ _id: "507f1f77bcf86cd799439013", ...doc }));
    const req = { body: { name: "Dr Mehta", email: "m@test.com", password: "LongEnough1", organizationName: "Sunrise Hospital" }, headers: {}, socket: {} };
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };

    await register(req, res, vi.fn());
    // "sunrise-hospital" is taken, so the slug gets a suffix.
    expect(createOrg).toHaveBeenCalledWith(expect.objectContaining({ name: "Sunrise Hospital", slug: "sunrise-hospital-2" }));
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ role: "admin", organization: "64b000000000000000000003" }));
    expect(res.status).toHaveBeenCalledWith(201);
  });

  it("refuses to create hospitals when ALLOW_ORGANIZATION_SIGNUP is false", async () => {
    process.env.ALLOW_ORGANIZATION_SIGNUP = "false";
    try {
      vi.spyOn(User, "findOne").mockResolvedValue(null);
      const createOrg = vi.spyOn(Organization, "create");
      const req = { body: { name: "X", email: "x@test.com", password: "LongEnough1", organizationName: "Rogue Clinic" }, headers: {}, socket: {} };
      const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
      await register(req, res, vi.fn());
      expect(res.status).toHaveBeenCalledWith(403);
      expect(createOrg).not.toHaveBeenCalled();
    } finally {
      delete process.env.ALLOW_ORGANIZATION_SIGNUP;
    }
  });

  it("rejects passwords shorter than 8 characters", async () => {
    vi.spyOn(User, "findOne").mockResolvedValue(null);
    const req = { body: { name: "Eve", email: "eve@test.com", password: "short" }, headers: {}, socket: {} };
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };

    await register(req, res, vi.fn());
    expect(res.status).toHaveBeenCalledWith(422);
  });
});
