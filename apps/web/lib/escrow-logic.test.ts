import { describe, expect, it } from "vitest";
import type { EscrowDocuments, EscrowEvent, EscrowView, MilestoneView } from "@trevlora/sdk";
import { approvalProgress, approversNotice, needsMoreApprovals, isInvitation, withdrawBreakdown, arbiterNotice, changesRequested, claimableAt, deadlinePassed, filterCounts, matchesFilter, sortForDashboard, hasDispute, pendingActions, deliveryShown, halfOf, listItems, percent, reviewPeriodLabel, roleOf, settlement, signInBanner, timeUntil, unreadEvidence } from "./escrow-logic";

const CLIENT = "GCLIENT";
const FREELANCER = "GFREELANCER";
const ARBITER = "GARBITER";
const DAY = 86_400;
const T0 = new Date("2027-01-10T12:00:00Z");

const ms = (over: Partial<MilestoneView> = {}): MilestoneView => ({
  index: 0, title: "Design", amount: "100", deadline: null, status: "Pending",
  submission: null, submittedAt: null, disputedBy: null, disputedAt: null, approvals: [], ...over,
});
const escrow = (over: Partial<EscrowView> = {}, milestones: MilestoneView[] = [ms()]): EscrowView => ({
  id: 1n, idString: "1", client: CLIENT, freelancer: FREELANCER, arbiter: ARBITER, token: "C", termsHash: "00",
  reviewPeriod: 0, totalAmount: "100", fundedAmount: "100", releasedAmount: "0", refundedAmount: "0",
  remainingAmount: "100", status: "Funded", createdAt: T0, lastActivity: T0, approvers: [], approvalThreshold: 1, milestones, ...over,
});

describe("roleOf", () => {
  it("identifies each party, and everyone else as a viewer", () => {
    const e = escrow();
    expect(roleOf(e, CLIENT)).toBe("client");
    expect(roleOf(e, FREELANCER)).toBe("freelancer");
    expect(roleOf(e, ARBITER)).toBe("arbiter");
    expect(roleOf(e, "GSTRANGER")).toBe("viewer");
    expect(roleOf(e, null)).toBe("viewer");
  });
  it("never treats a missing arbiter as matching", () => {
    expect(roleOf(escrow({ arbiter: null }), "null")).toBe("viewer");
  });
});

describe("pendingActions", () => {
  it("asks the client to fund a new escrow", () => {
    expect(pendingActions(escrow({ status: "Created" }), CLIENT)).toEqual(["Fund the escrow"]);
    expect(pendingActions(escrow({ status: "Created" }), FREELANCER)).toEqual([]);
  });
  it("asks the freelancer to deliver and the client to review", () => {
    expect(pendingActions(escrow(), FREELANCER)).toEqual(['Deliver "Design"']);
    const submitted = escrow({}, [ms({ status: "Submitted", submittedAt: T0 })]);
    expect(pendingActions(submitted, CLIENT)).toEqual(['Review "Design"']);
    expect(pendingActions(submitted, FREELANCER)).toEqual([]);
  });
  it("flags disputes for the parties but not for viewers", () => {
    const e = escrow({}, [ms({ status: "Disputed" })]);
    expect(pendingActions(e, CLIENT)).toEqual(['Resolve dispute on "Design"']);
    expect(pendingActions(e, null)).toEqual([]);
  });
  it("tells the freelancer when payment can be claimed after the review period", () => {
    const e = escrow({ reviewPeriod: 7 * DAY }, [ms({ status: "Submitted", submittedAt: T0 })]);
    expect(pendingActions(e, FREELANCER, new Date(T0.getTime() + 7 * DAY * 1000 - 1000))).toEqual([]);
    expect(pendingActions(e, FREELANCER, new Date(T0.getTime() + 7 * DAY * 1000))).toEqual(['Claim payment for "Design"']);
    // The client still just sees a review request.
    expect(pendingActions(e, CLIENT, new Date(T0.getTime() + 9 * DAY * 1000))).toEqual(['Review "Design"']);
  });
  it("has nothing to do on finished escrows", () => {
    expect(pendingActions(escrow({ status: "Completed" }, [ms({ status: "Released" })]), CLIENT)).toEqual([]);
  });
});

describe("reviewPeriodLabel", () => {
  it("uses the largest unit that divides evenly", () => {
    expect(reviewPeriodLabel(0)).toBe("Off");
    expect(reviewPeriodLabel(DAY)).toBe("1 day");
    expect(reviewPeriodLabel(14 * DAY)).toBe("14 days");
    expect(reviewPeriodLabel(36 * 3600)).toBe("36 hours");
    expect(reviewPeriodLabel(90 * 60)).toBe("90 minutes");
    expect(reviewPeriodLabel(45)).toBe("45 seconds");
  });
});

describe("timeUntil", () => {
  const now = new Date("2027-01-10T12:00:00Z");
  const after = (s: number) => new Date(now.getTime() + s * 1000);
  it("rounds to the nearest sensible unit", () => {
    expect(timeUntil(after(3 * DAY), now)).toBe("in 3 days");
    expect(timeUntil(after(5 * 3600), now)).toBe("in 5 hours");
    expect(timeUntil(after(12 * 60), now)).toBe("in 12 minutes");
    expect(timeUntil(after(30), now)).toBe("in 30 seconds");
    expect(timeUntil(after(DAY), now)).toBe("in 1 day");
  });
  it("says now once the time has come", () => {
    expect(timeUntil(after(0), now)).toBe("now");
    expect(timeUntil(after(-500), now)).toBe("now");
  });
});

describe("claimableAt", () => {
  it("is only set for submitted milestones on escrows with a review period", () => {
    const m = ms({ status: "Submitted", submittedAt: T0 });
    expect(claimableAt(escrow({ reviewPeriod: DAY }, [m]), m)).toEqual(new Date(T0.getTime() + DAY * 1000));
    expect(claimableAt(escrow({ reviewPeriod: 0 }, [m]), m)).toBeNull();
    expect(claimableAt(escrow({ reviewPeriod: DAY }), ms())).toBeNull();
  });
});

describe("helpers", () => {
  it("detects disputes", () => {
    expect(hasDispute(escrow())).toBe(false);
    expect(hasDispute(escrow({}, [ms({ status: "Disputed" })]))).toBe(true);
  });
  it("computes percentages safely", () => {
    expect(percent("50", "200")).toBe(25);
    expect(percent("300", "200")).toBe(100);
    expect(percent("5", "0")).toBe(0);
  });
  it("checks deadlines against the clock", () => {
    const m = ms({ deadline: new Date("2027-01-01") });
    expect(deadlinePassed(m, new Date("2027-02-01").getTime())).toBe(true);
    expect(deadlinePassed(m, new Date("2026-12-01").getTime())).toBe(false);
    expect(deadlinePassed(ms(), Date.now())).toBe(false);
  });
});


describe("pendingActions for third parties and edge states", () => {
  it("asks the arbiter to look at disputes only", () => {
    const e = escrow({}, [ms({ status: "Disputed" }), ms({ index: 1, title: "Other", status: "Pending" })]);
    expect(pendingActions(e, ARBITER)).toEqual(['Resolve dispute on "Design"']);
  });
  it("lists one entry per milestone that needs the freelancer", () => {
    const e = escrow({}, [ms(), ms({ index: 1, title: "Build" }), ms({ index: 2, title: "Ship", status: "Released" })]);
    expect(pendingActions(e, FREELANCER)).toEqual(['Deliver "Design"', 'Deliver "Build"']);
  });
  it("asks for nothing on a cancelled escrow", () => {
    expect(pendingActions(escrow({ status: "Cancelled" }), CLIENT)).toEqual([]);
    expect(pendingActions(escrow({ status: "Cancelled" }), FREELANCER)).toEqual([]);
  });
  it("asks for nothing from a signed-out visitor", () => {
    expect(pendingActions(escrow({ status: "Created" }), null)).toEqual([]);
  });
});


describe("reviewPeriodLabel edge cases", () => {
  it("prefers days only when the value is a whole number of days", () => {
    expect(reviewPeriodLabel(DAY + 1)).toBe(`${DAY + 1} seconds`);
    expect(reviewPeriodLabel(90 * DAY)).toBe("90 days");
    expect(reviewPeriodLabel(3600)).toBe("1 hour");
    expect(reviewPeriodLabel(60)).toBe("1 minute");
    expect(reviewPeriodLabel(1)).toBe("1 second");
  });
  it("treats negative values as off", () => {
    expect(reviewPeriodLabel(-5)).toBe("Off");
  });
});


describe("timeUntil boundaries", () => {
  const now = new Date("2027-01-10T12:00:00Z");
  const after = (s: number) => new Date(now.getTime() + s * 1000);
  it("switches units exactly at the minute, hour and day", () => {
    expect(timeUntil(after(59), now)).toBe("in 59 seconds");
    expect(timeUntil(after(60), now)).toBe("in 1 minute");
    expect(timeUntil(after(3599), now)).toBe("in 60 minutes");
    expect(timeUntil(after(3600), now)).toBe("in 1 hour");
    expect(timeUntil(after(DAY - 1), now)).toBe("in 24 hours");
    expect(timeUntil(after(DAY), now)).toBe("in 1 day");
  });
  it("rounds partial seconds up so it never says now too early", () => {
    expect(timeUntil(new Date(now.getTime() + 400), now)).toBe("in 1 second");
  });
});

describe("settlement", () => {
  it("says who gets what for a split", () => {
    expect(settlement("120", "45")).toEqual({ ok: true, toFreelancer: "45", toClient: "75" });
  });

  it("allows both extremes", () => {
    expect(settlement("120", "0")).toEqual({ ok: true, toFreelancer: "0", toClient: "120" });
    expect(settlement("120", "120")).toEqual({ ok: true, toFreelancer: "120", toClient: "0" });
  });

  it("handles decimals without floating point error", () => {
    expect(settlement("0.3", "0.1")).toEqual({ ok: true, toFreelancer: "0.1", toClient: "0.2" });
    expect(settlement("10", " 2.5 ")).toEqual({ ok: true, toFreelancer: "2.5", toClient: "7.5" });
  });

  it("explains an empty or malformed entry", () => {
    for (const bad of ["", "  ", "abc", "-5", "1e3", "1,5", "12.12345678"]) {
      const r = settlement("120", bad);
      expect(r.ok, bad).toBe(false);
    }
    expect(settlement("120", "")).toMatchObject({ reason: expect.stringContaining("0 to 120") });
  });

  it("refuses more than the milestone is worth", () => {
    expect(settlement("120", "120.0000001")).toEqual({ ok: false, reason: "The freelancer can get at most 120." });
  });
});

describe("halfOf", () => {
  it("halves evenly and rounds odd amounts down to the smallest unit", () => {
    expect(halfOf("120")).toBe("60");
    expect(halfOf("0.0000001")).toBe("0");
    expect(halfOf("0.0000003")).toBe("0.0000001");
  });
});

describe("unread evidence", () => {
  const submitted = { index: 1, submission: "ab".repeat(32) } as MilestoneView;
  const docs = (over: Partial<EscrowDocuments> = {}): EscrowDocuments => ({
    terms: { hash: "t", content: "terms", createdAt: "" },
    deliveries: [{ milestone: 1, hash: "ab".repeat(32), content: "work", createdAt: "", current: true }],
    ...over,
  });

  it("is shown only when the current delivery's text is loaded", () => {
    expect(deliveryShown(submitted, docs())).toBe(true);
    expect(deliveryShown(submitted, null)).toBe(false); // not signed in yet
    expect(deliveryShown(submitted, docs({ deliveries: [] }))).toBe(false); // freelancer never shared the text
  });

  it("ignores an older delivery or another milestone's", () => {
    const old = { milestone: 1, hash: "cd".repeat(32), content: "old", createdAt: "", current: false };
    const other = { milestone: 2, hash: "ab".repeat(32), content: "other", createdAt: "", current: true };
    expect(deliveryShown(submitted, docs({ deliveries: [old, other] }))).toBe(false);
  });

  it("has nothing unread when everything is on screen", () => {
    expect(unreadEvidence(submitted, docs(), true)).toEqual([]);
  });

  it("names what a signed-out person hasn't seen", () => {
    expect(unreadEvidence(submitted, null, false)).toEqual(["the delivery"]);
    expect(unreadEvidence(submitted, null, true)).toEqual(["the agreement terms", "the delivery"]);
    expect(listItems(["the agreement terms", "the delivery"])).toBe("the agreement terms and the delivery");
  });

  it("does not ask about a delivery that doesn't exist", () => {
    const none = { index: 0, submission: null } as MilestoneView;
    expect(unreadEvidence(none, docs(), true)).toEqual([]);
    expect(unreadEvidence(none, null, true)).toEqual(["the agreement terms"]);
  });

  it("flags terms that were never uploaded when they are needed", () => {
    expect(unreadEvidence(submitted, docs({ terms: null }), true)).toEqual(["the agreement terms"]);
    expect(unreadEvidence(submitted, docs({ terms: null }), false)).toEqual([]);
  });
});

describe("signInBanner", () => {
  const some = true;
  it("asks to sign in when the service says the session is missing", () => {
    expect(signInBanner("needs-signin", false)).toBe("signin");
  });

  it("says it is signing in while the first load runs", () => {
    expect(signInBanner("loading", false)).toBe("signing");
  });

  it("stays quiet once documents are loaded, even when refreshing", () => {
    expect(signInBanner("loading", some)).toBeNull();
    expect(signInBanner("idle", some)).toBeNull();
    expect(signInBanner("idle", false)).toBeNull();
  });

  it("leaves service errors to their own message", () => {
    expect(signInBanner("error", false)).toBeNull();
  });
});

describe("dashboard filters and order", () => {
  // As the client: #1 waiting on my review, #2 disputed (nothing for me to do first), #3 quiet and open,
  // #4 finished, #5 newest and quiet, #6 needs funding.
  const review = escrow({ id: 1n }, [ms({ status: "Submitted", submission: "ab" })]);
  const disputed = escrow({ id: 2n, arbiter: null }, [ms({ status: "Disputed", disputedBy: FREELANCER })]);
  const quiet = escrow({ id: 3n }, [ms({ status: "Pending" })]);
  const done = escrow({ id: 4n, status: "Completed" }, [ms({ status: "Released" })]);
  const newestQuiet = escrow({ id: 5n }, [ms({ status: "Pending" })]);
  const unfunded = escrow({ id: 6n, status: "Created" });
  const all = [quiet, done, newestQuiet, disputed, review, unfunded];

  it("puts what needs you first, then disputes, then open, then finished, newest first within each", () => {
    // I'm the client: review (1), the dispute (2) and funding (6) all ask something of me.
    // Both 2 and 6 need action, so the newest of those comes first.
    expect(sortForDashboard(all, CLIENT).map((e) => Number(e.id))).toEqual([6, 2, 1, 5, 3, 4]);
  });

  it("ranks a dispute above plain open escrows when nothing is asked of that person", () => {
    // A stranger has no pending actions anywhere, so the dispute leads, then the open ones, newest first.
    const order = sortForDashboard([quiet, disputed, review], "GSTRANGER").map((e) => Number(e.id));
    expect(order).toEqual([2, 3, 1]);
  });

  it("does not change the list it is given", () => {
    const copy = [...all];
    sortForDashboard(all, CLIENT);
    expect(all).toEqual(copy);
  });

  it("matches each filter", () => {
    expect(matchesFilter(review, "Needs action", CLIENT)).toBe(true);
    expect(matchesFilter(quiet, "Needs action", CLIENT)).toBe(false);
    expect(matchesFilter(disputed, "Disputes", CLIENT)).toBe(true);
    expect(matchesFilter(done, "Closed", CLIENT)).toBe(true);
    expect(matchesFilter(done, "In progress", CLIENT)).toBe(false);
    expect(matchesFilter(unfunded, "In progress", CLIENT)).toBe(true);
    expect(matchesFilter(done, "All", CLIENT)).toBe(true);
  });

  it("counts each filter", () => {
    expect(filterCounts(all, CLIENT)).toEqual({ All: 6, "Needs action": 3, "In progress": 5, Disputes: 1, Closed: 1, Invitations: 0 });
    expect(filterCounts([], CLIENT)).toEqual({ All: 0, "Needs action": 0, "In progress": 0, Disputes: 0, Closed: 0, Invitations: 0 });
  });
});

describe("changesRequested", () => {
  const ev = (type: EscrowEvent["type"], milestone: number): EscrowEvent =>
    ({ type, escrowId: 1n, data: { milestone }, ledger: 1, at: T0, txHash: "t", id: type + milestone }) as EscrowEvent;
  const pending = ms({ index: 1, status: "Pending", submission: null });
  const docsWith = (milestone: number): EscrowDocuments => ({
    terms: null,
    deliveries: [{ milestone, hash: "ab", content: "work", createdAt: "", current: false }],
  });

  it("is true when the latest event for the milestone is a rejection", () => {
    expect(changesRequested(pending, [ev("milestone_submitted", 1), ev("submission_rejected", 1)], null)).toBe(true);
  });

  it("is false once the freelancer has submitted again", () => {
    expect(changesRequested(pending, [ev("milestone_submitted", 1), ev("submission_rejected", 1), ev("milestone_submitted", 1)], null)).toBe(false);
  });

  it("ignores other milestones' events", () => {
    expect(changesRequested(pending, [ev("submission_rejected", 0)], null)).toBe(false);
  });

  it("falls back to a stored delivery when old events have aged out of RPC", () => {
    expect(changesRequested(pending, [], docsWith(1))).toBe(true);
    expect(changesRequested(pending, null, docsWith(1))).toBe(true);
    expect(changesRequested(pending, [], docsWith(2))).toBe(false); // another milestone's delivery
  });

  it("is false for a milestone nobody has delivered, or one that has a submission", () => {
    expect(changesRequested(pending, [], null)).toBe(false);
    expect(changesRequested(pending, [], { terms: null, deliveries: [] })).toBe(false);
    expect(changesRequested(ms({ index: 1, status: "Submitted", submission: "ab" }), [ev("submission_rejected", 1)], null)).toBe(false);
    expect(changesRequested(ms({ index: 1, status: "Disputed" }), [ev("submission_rejected", 1)], null)).toBe(false);
  });
});

describe("arbiterNotice", () => {
  it("warns the freelancer before the work is done", () => {
    expect(arbiterNotice(escrow({ arbiter: ARBITER, status: "Funded" }), "freelancer")).toMatch(/without your agreement/);
    expect(arbiterNotice(escrow({ arbiter: ARBITER, status: "Created" }), "freelancer")).not.toBeNull();
  });
  it("says nothing without an arbiter, to other roles, or once the escrow is over", () => {
    expect(arbiterNotice(escrow({ arbiter: null }), "freelancer")).toBeNull();
    expect(arbiterNotice(escrow({ arbiter: ARBITER }), "client")).toBeNull();
    expect(arbiterNotice(escrow({ arbiter: ARBITER }), "arbiter")).toBeNull();
    expect(arbiterNotice(escrow({ arbiter: ARBITER, status: "Completed" }), "freelancer")).toBeNull();
    expect(arbiterNotice(escrow({ arbiter: ARBITER, status: "Cancelled" }), "freelancer")).toBeNull();
  });
});

describe("withdrawBreakdown", () => {
  it("lists what goes back to the client and marks a waiting delivery as given up", () => {
    const e = escrow({}, [
      ms({ index: 0, title: "Design", amount: "100", status: "Released" }),
      ms({ index: 1, title: "Build", amount: "250.5", status: "Submitted" }),
      ms({ index: 2, title: "Launch", amount: "49.5", status: "Pending" }),
      ms({ index: 3, title: "Old", amount: "10", status: "Refunded" }),
    ]);
    expect(withdrawBreakdown(e)).toEqual({
      lines: [
        { title: "Build", amount: "250.5", forfeited: true },
        { title: "Launch", amount: "49.5", forfeited: false },
      ],
      total: "300",
    });
  });
  it("is empty when nothing is left to refund", () => {
    expect(withdrawBreakdown(escrow({}, [ms({ status: "Released" })]))).toEqual({ lines: [], total: "0" });
  });
});

describe("invitations", () => {
  const created = escrow({ status: "Created" });
  it("is an unfunded escrow that names you as freelancer or arbiter", () => {
    expect(isInvitation(created, FREELANCER)).toBe(true);
    expect(isInvitation(created, ARBITER)).toBe(true);
  });
  it("is not your own escrow, a funded one, or one you are not in", () => {
    expect(isInvitation(created, CLIENT)).toBe(false);
    expect(isInvitation(escrow({ status: "Funded" }), FREELANCER)).toBe(false);
    expect(isInvitation(created, "GSTRANGER")).toBe(false);
    expect(isInvitation(created, null)).toBe(false);
  });
  it("shows an invitation only under Invitations", () => {
    expect(matchesFilter(created, "Invitations", FREELANCER)).toBe(true);
    for (const f of ["All", "Needs action", "In progress", "Disputes", "Closed"] as const) {
      expect(matchesFilter(created, f, FREELANCER)).toBe(false);
    }
    expect(matchesFilter(created, "In progress", CLIENT)).toBe(true);
    expect(filterCounts([created, escrow({ id: 2n })], FREELANCER).Invitations).toBe(1);
  });
});

describe("pendingActions: taking back from a silent freelancer", () => {
  const later = new Date(T0.getTime() + 30 * DAY * 1000);
  it("tells the client once 30 days have passed, and not before", () => {
    const e = escrow();
    expect(pendingActions(e, CLIENT, new Date(later.getTime() - 1))).toEqual([]);
    expect(pendingActions(e, CLIENT, later)).toEqual(['Take back "Design" (freelancer silent for 30 days)']);
  });
  it("tells nobody else, and skips delivered milestones", () => {
    expect(pendingActions(escrow(), FREELANCER, later)).toEqual(['Deliver "Design"']);
    expect(pendingActions(escrow({}, [ms({ status: "Submitted", submission: "ab", submittedAt: T0 })]), CLIENT, later)).toEqual(['Review "Design"']);
  });
});

describe("extra approvers", () => {
  const APPROVER = "GAPPROVER";
  const submitted = (approvals: string[] = []) => escrow({ approvers: [APPROVER], approvalThreshold: 2 }, [ms({ status: "Submitted", submittedAt: T0, approvals })]);
  it("gives an approver their own role", () => {
    expect(roleOf(submitted(), APPROVER)).toBe("approver");
    expect(roleOf(escrow(), APPROVER)).toBe("viewer");
  });
  it("asks the approver, and the client, for an approval they have not given yet", () => {
    expect(pendingActions(submitted(), APPROVER)).toEqual(['Approve "Design"']);
    expect(pendingActions(submitted(), CLIENT)).toEqual(['Review "Design"']);
    expect(pendingActions(submitted([APPROVER]), APPROVER)).toEqual([]);
    expect(pendingActions(submitted([CLIENT]), CLIENT)).toEqual([]);
    expect(pendingActions(submitted(), FREELANCER)).toEqual([]);
  });
  it("counts the approvals toward the threshold", () => {
    const e = submitted([CLIENT]);
    expect(needsMoreApprovals(e)).toBe(true);
    expect(needsMoreApprovals(escrow())).toBe(false);
    expect(approvalProgress(e, e.milestones[0], CLIENT)).toEqual({ have: 1, need: 2, mine: true });
    expect(approvalProgress(e, e.milestones[0], APPROVER)).toEqual({ have: 1, need: 2, mine: false });
    expect(approvalProgress(e, e.milestones[0], null).mine).toBe(false);
  });
  it("tells the freelancer, and only the freelancer, how payment now works", () => {
    const e = escrow({ approvers: [APPROVER, "GB"], approvalThreshold: 2, reviewPeriod: DAY });
    expect(approversNotice(e, "freelancer")).toMatch(/needs 2 approvals/);
    expect(approversNotice(e, "freelancer")).toMatch(/claim payment after the review period/);
    expect(approversNotice(escrow({ approvers: [APPROVER], approvalThreshold: 2 }), "freelancer")).toMatch(/no review period/);
    expect(approversNotice(e, "client")).toBeNull();
    expect(approversNotice(escrow(), "freelancer")).toBeNull();
    expect(approversNotice({ ...e, status: "Completed" }, "freelancer")).toBeNull();
  });
});
