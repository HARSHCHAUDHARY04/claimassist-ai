import { describe, it, expect } from "vitest";
import React from "react";
import { render, screen } from "@testing-library/react";
import DeadlineBadge from "./DeadlineBadge";
import { deadlineLabel } from "../utils/deadline";

describe("DeadlineBadge", () => {
  it("labels each level", () => {
    expect(deadlineLabel({ level: "overdue", daysLeft: -3 })).toBe("Overdue 3d");
    expect(deadlineLabel({ level: "urgent", daysLeft: 0 })).toBe("Due today");
    expect(deadlineLabel({ level: "soon", daysLeft: 21 })).toBe("Due in 21d");
    expect(deadlineLabel({ level: "closed", daysLeft: null })).toBeNull();
  });

  it("renders nothing for closed or unknown deadlines", () => {
    const { container } = render(<DeadlineBadge deadline={{ level: "closed", daysLeft: null }} />);
    expect(container.firstChild).toBeNull();
  });

  it("shows the deadline date on hover", () => {
    render(<DeadlineBadge deadline={{ level: "urgent", daysLeft: 5 }} date="2026-10-02T00:00:00.000Z" />);
    expect(screen.getByText("Due in 5d").closest("span").getAttribute("title")).toContain("2026");
  });
});
