import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { EscrowView, MilestoneView } from "@trevlora/sdk";
import { EscrowStatusBadge, MilestoneList, MilestoneStatusBadge, WalletButton, escrowStatus, milestoneStatus, shortAddress } from "./index.js";

const m = (over: Partial<MilestoneView> = {}): MilestoneView => ({
  index: 0, title: "Design", amount: "100", deadline: null, status: "Pending",
  submission: null, submittedAt: null, disputedBy: null, disputedAt: null, approvals: [], ...over,
});
const escrow = (milestones: MilestoneView[]): EscrowView => ({
  id: 1n, idString: "1", client: "GC", freelancer: "GF", arbiter: null, token: "C", termsHash: "00", reviewPeriod: 0,
  totalAmount: "300", fundedAmount: "300", releasedAmount: "0", refundedAmount: "0", remainingAmount: "300",
  status: "Funded", createdAt: new Date(0), lastActivity: new Date(0), approvers: [], approvalThreshold: 1, milestones,
});

describe("status badges", () => {
  it("label and tone every status", () => {
    expect(renderToStaticMarkup(<EscrowStatusBadge status="Funded" />)).toContain('data-tone="blue">In progress<');
    expect(renderToStaticMarkup(<MilestoneStatusBadge status="Disputed" />)).toContain('data-tone="rose">Disputed<');
    expect(Object.keys(escrowStatus)).toHaveLength(4);
    expect(Object.keys(milestoneStatus)).toHaveLength(6);
  });
});

describe("shortAddress", () => {
  it("keeps the first and last four characters", () => {
    expect(shortAddress("GABCDEFGHIJKLMNOPQRSTUVWXYZ234567")).toBe("GABC…4567");
    expect(shortAddress("GSHORT")).toBe("GSHORT");
  });
});

describe("WalletButton", () => {
  it("offers to connect, and shows busy state", () => {
    const noop = vi.fn();
    expect(renderToStaticMarkup(<WalletButton address={null} onConnect={noop} onDisconnect={noop} />)).toContain("Connect wallet");
    const busy = renderToStaticMarkup(<WalletButton address={null} connecting onConnect={noop} onDisconnect={noop} />);
    expect(busy).toContain("disabled");
    expect(busy).toContain("Connecting…");
  });
  it("shows the account with a disconnect button", () => {
    const html = renderToStaticMarkup(<WalletButton address="GABCDEFGHIJKLMNOPQRSTUVWXYZ234567" onConnect={vi.fn()} onDisconnect={vi.fn()} />);
    expect(html).toContain("GABC…4567");
    expect(html).toContain("Disconnect");
  });
});

describe("MilestoneList", () => {
  it("lists milestones with amounts, status and deadline", () => {
    const html = renderToStaticMarkup(
      <MilestoneList symbol="USDC" escrow={escrow([m(), m({ index: 1, title: "Build", amount: "200", status: "Released", deadline: new Date("2027-03-01T00:00:00Z") })])} />,
    );
    expect(html).toContain("Design");
    expect(html).toContain("100 USDC");
    expect(html).toContain("Paid");
    expect(html).toContain('dateTime="2027-03-01T00:00:00.000Z"');
  });
  it("renders per-milestone actions from the host app", () => {
    const html = renderToStaticMarkup(
      <MilestoneList escrow={escrow([m(), m({ index: 1, title: "Build" })])} renderActions={(x) => <button>Act {x.index}</button>} />,
    );
    expect(html).toContain("Act 0");
    expect(html).toContain("Act 1");
  });
});
