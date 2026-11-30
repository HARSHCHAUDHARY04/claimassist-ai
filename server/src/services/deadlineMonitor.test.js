import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const Claim = require("../models/Claim");
const User = require("../models/User");
const Notification = require("../models/Notification");
const mailer = require("./mailer");
const { checkDeadlines, emailFor } = require("./deadlineMonitor");

const NOW = new Date("2026-11-23T10:00:00Z");
const claim = {
  _id: "c1", claimId: "CLM-2026-009", patientName: "Rohit Das", payer: "Navjeevan Health Insurance",
  amount: 88000, status: "UPLOADED", appealDeadline: new Date("2026-11-30T00:00:00Z"),
  denialDate: new Date("2026-08-02T00:00:00Z"), appealWindowDays: 120, deadlineAlertLevel: null, uploadedBy: "u-up",
};

describe("deadline monitor e-mails", () => {
  let sendMail;
  beforeEach(() => {
    vi.restoreAllMocks();
    process.env.DEADLINE_EMAILS = "true";
    process.env.CLIENT_ORIGIN = "https://claimassist.example";
    vi.spyOn(Claim, "find").mockResolvedValue([claim]);
    vi.spyOn(Claim, "updateOne").mockResolvedValue({});
    vi.spyOn(Notification, "insertMany").mockResolvedValue([]);
    vi.spyOn(User, "find").mockReturnValue({ select: () => Promise.resolve([{ _id: "u-admin", email: "admin@hospital.test" }]) });
    vi.spyOn(User, "findById").mockReturnValue({ select: () => Promise.resolve({ _id: "u-up", email: "uploader@hospital.test" }) });
    sendMail = vi.spyOn(mailer, "sendMail").mockResolvedValue(true);
  });
  afterEach(() => { delete process.env.DEADLINE_EMAILS; });

  it("notifies in-app and e-mails admins and the uploader once a claim becomes urgent", async () => {
    const n = await checkDeadlines(NOW);
    expect(n).toBe(1);
    expect(Notification.insertMany).toHaveBeenCalledOnce();
    expect(sendMail).toHaveBeenCalledTimes(2);
    const to = sendMail.mock.calls.map(([m]) => m.to).sort();
    expect(to).toEqual(["admin@hospital.test", "uploader@hospital.test"]);
    expect(sendMail.mock.calls[0][0].subject).toContain("CLM-2026-009");
    expect(Claim.updateOne).toHaveBeenCalledWith({ _id: "c1" }, { deadlineAlertLevel: "urgent" });
  });

  it("only alerts admins of the claim's own hospital", async () => {
    Claim.find.mockResolvedValue([{ ...claim, organization: "org-a", uploadedBy: null }]);
    User.find.mockReturnValue({
      select: () => Promise.resolve([
        { _id: "a1", email: "a@hospital-a.test", organization: "org-a" },
        { _id: "b1", email: "b@hospital-b.test", organization: "org-b" },
      ]),
    });
    await checkDeadlines(NOW);
    const docs = Notification.insertMany.mock.calls[0][0];
    expect(docs.map((d) => d.userId)).toEqual(["a1"]);
    expect(docs[0].organization).toBe("org-a");
    expect(sendMail.mock.calls.map(([m]) => m.to)).toEqual(["a@hospital-a.test"]);
  });

  it("keeps working when an e-mail fails, and can be switched off", async () => {
    sendMail.mockRejectedValueOnce(new Error("Resend 500"));
    await expect(checkDeadlines(NOW)).resolves.toBe(1);
    process.env.DEADLINE_EMAILS = "false";
    sendMail.mockClear();
    await checkDeadlines(NOW);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("writes a useful message with the deadline and a link", () => {
    const { subject, text } = emailFor(claim, { level: "urgent", daysLeft: 7 });
    expect(subject).toBe("[ClaimAssist] Appeal for claim CLM-2026-009 is due in 7 day(s)");
    expect(text).toContain("₹88,000");
    expect(text).toContain("https://claimassist.example/claims/CLM-2026-009");
  });
});
