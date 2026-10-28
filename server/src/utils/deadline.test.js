import { describe, it, expect } from "vitest";
const { parseLooseDate, computeAppealDeadline, deadlineStatus } = require("./deadline");

describe("parseLooseDate", () => {
  it("parses ISO and Indian day-first formats as UTC dates", () => {
    expect(parseLooseDate("2026-08-08").toISOString()).toBe("2026-08-08T00:00:00.000Z");
    expect(parseLooseDate("25/8/2026").toISOString()).toBe("2026-08-25T00:00:00.000Z");
    expect(parseLooseDate("05-08-26").toISOString()).toBe("2026-08-05T00:00:00.000Z");
    expect(parseLooseDate("08/25/2026")).toBeNull(); // US month-first is not accepted
  });

  it("rejects impossible or unparseable dates", () => {
    expect(parseLooseDate("2026-02-31")).toBeNull();
    expect(parseLooseDate("next Tuesday")).toBeNull();
    expect(parseLooseDate(null)).toBeNull();
  });
});

describe("computeAppealDeadline", () => {
  it("counts the window from the denial date", () => {
    const d = computeAppealDeadline({ denialDate: "2026-08-08", dateOfService: "2026-07-29", appealWindowDays: 60 });
    expect(d.toISOString().slice(0, 10)).toBe("2026-10-07");
  });

  it("falls back to the earlier date of admission, defaulting to the one-year Ombudsman window", () => {
    const d = computeAppealDeadline({ dateOfService: "2026-07-29" });
    expect(d.toISOString().slice(0, 10)).toBe("2027-07-29");
  });

  it("returns null with no usable date", () => {
    expect(computeAppealDeadline({})).toBeNull();
  });
});

describe("deadlineStatus", () => {
  const now = new Date("2026-09-27T15:00:00Z");
  const claim = (deadline, status = "ANALYZED") => ({ status, appealDeadline: new Date(deadline) });

  it("classifies by days remaining", () => {
    expect(deadlineStatus(claim("2026-09-20"), now)).toEqual({ level: "overdue", daysLeft: -7 });
    expect(deadlineStatus(claim("2026-09-27"), now)).toEqual({ level: "urgent", daysLeft: 0 });
    expect(deadlineStatus(claim("2026-10-11"), now)).toEqual({ level: "urgent", daysLeft: 14 });
    expect(deadlineStatus(claim("2026-10-20"), now)).toEqual({ level: "soon", daysLeft: 23 });
    expect(deadlineStatus(claim("2027-01-01"), now).level).toBe("ok");
  });

  it("is closed once the appeal is submitted or decided", () => {
    expect(deadlineStatus(claim("2026-09-20", "APPEAL_SUBMITTED"), now).level).toBe("closed");
    expect(deadlineStatus(claim("2026-09-20", "RECOVERED"), now).level).toBe("closed");
  });

  it("is unknown without a deadline", () => {
    expect(deadlineStatus({ status: "UPLOADED" }, now).level).toBe("unknown");
  });
});
