import { describe, expect, it } from "vitest";
import { Keypair } from "@stellar/stellar-sdk";
import { MAX_TERMS_BYTES, MAX_TITLE_BYTES } from "@trevlora/sdk";
import { draftTotal, lacksExit, MAX_MILESTONES, validateEscrowDraft, type EscrowDraft } from "./escrow-form";

const client = Keypair.random().publicKey();
const freelancer = Keypair.random().publicKey();
const arbiter = Keypair.random().publicKey();
const TODAY = "2027-01-10";

const draft = (over: Partial<EscrowDraft> = {}): EscrowDraft => ({
  client, freelancer, arbiter: "", terms: "Build the thing.",
  milestones: [{ title: "Design", amount: "100", deadline: "" }],
  ...over,
});

describe("validateEscrowDraft", () => {
  it("accepts a complete draft", () => {
    expect(validateEscrowDraft(draft(), TODAY)).toEqual({});
    expect(validateEscrowDraft(draft({ arbiter }), TODAY)).toEqual({});
  });

  it("needs a valid freelancer that isn't the client", () => {
    expect(validateEscrowDraft(draft({ freelancer: "" }), TODAY).freelancer).toMatch(/Stellar address/);
    expect(validateEscrowDraft(draft({ freelancer: "GNOTANADDRESS" }), TODAY).freelancer).toMatch(/Stellar address/);
    expect(validateEscrowDraft(draft({ freelancer: client }), TODAY).freelancer).toMatch(/different account/);
    expect(validateEscrowDraft(draft({ freelancer: `  ${freelancer}  ` }), TODAY).freelancer).toBeUndefined();
  });

  it("treats the arbiter as optional but never a party", () => {
    expect(validateEscrowDraft(draft({ arbiter: "   " }), TODAY).arbiter).toBeUndefined();
    expect(validateEscrowDraft(draft({ arbiter: "nope" }), TODAY).arbiter).toMatch(/valid Stellar address/);
    expect(validateEscrowDraft(draft({ arbiter: client }), TODAY).arbiter).toMatch(/third party/);
    expect(validateEscrowDraft(draft({ arbiter: freelancer }), TODAY).arbiter).toMatch(/third party/);
  });

  it("requires terms", () => {
    expect(validateEscrowDraft(draft({ terms: "  \n " }), TODAY).terms).toMatch(/Describe the agreement/);
  });

  it("refuses terms the document service could never store", () => {
    expect(validateEscrowDraft(draft({ terms: "x".repeat(MAX_TERMS_BYTES) }), TODAY).terms).toBeUndefined();
    expect(validateEscrowDraft(draft({ terms: "x".repeat(MAX_TERMS_BYTES + 1) }), TODAY).terms).toMatch(/limit is 50,000/);
    // Bytes, not characters: "é" is two bytes.
    expect(validateEscrowDraft(draft({ terms: "é".repeat(MAX_TERMS_BYTES / 2 + 1) }), TODAY).terms).toMatch(/bytes/);
    expect(validateEscrowDraft(draft({ terms: "é".repeat(MAX_TERMS_BYTES / 2) }), TODAY).terms).toBeUndefined();
  });

  it("refuses milestone titles the contract would reject", () => {
    const withTitle = (title: string) => validateEscrowDraft(draft({ milestones: [{ title, amount: "100", deadline: "" }] }), TODAY).m0title;
    expect(withTitle("x".repeat(MAX_TITLE_BYTES))).toBeUndefined();
    expect(withTitle("x".repeat(MAX_TITLE_BYTES + 1))).toMatch(/Too long/);
    expect(withTitle("€".repeat(Math.floor(MAX_TITLE_BYTES / 3) + 1))).toMatch(/Too long/); // 3 bytes each
  });

  it("limits the number of milestones", () => {
    expect(validateEscrowDraft(draft({ milestones: [] }), TODAY).milestones).toMatch(/at least one/);
    const many = Array.from({ length: MAX_MILESTONES + 1 }, (_, i) => ({ title: `m${i}`, amount: "1", deadline: "" }));
    expect(validateEscrowDraft(draft({ milestones: many }), TODAY).milestones).toMatch(/at most 20/);
    expect(validateEscrowDraft(draft({ milestones: many.slice(0, MAX_MILESTONES) }), TODAY).milestones).toBeUndefined();
  });

  it("validates each milestone row by index", () => {
    const errors = validateEscrowDraft(
      draft({
        milestones: [
          { title: "ok", amount: "5", deadline: "2027-02-01" },
          { title: " ", amount: "0", deadline: "" },
          { title: "late", amount: "abc", deadline: TODAY },
          { title: "past", amount: "1.00000001", deadline: "2026-12-31" },
        ],
      }),
      TODAY,
    );
    expect(errors.m0title).toBeUndefined();
    expect(errors.m1title).toBe("Required");
    expect(errors.m1amount).toMatch(/above 0/);
    expect(errors.m2amount).toMatch(/above 0/);
    expect(errors.m2deadline).toMatch(/future/);
    expect(errors.m3amount).toMatch(/above 0/); // too many decimals
    expect(errors.m3deadline).toMatch(/future/);
  });
});

describe("NUL characters in terms", () => {
  it("rejects terms the document service could not store", () => {
    expect(validateEscrowDraft(draft({ terms: "Build\u0000 it" }), TODAY).terms).toMatch(/NUL/);
  });
  it("accepts ordinary terms", () => {
    expect(validateEscrowDraft(draft(), TODAY).terms).toBeUndefined();
  });
});

describe("draftTotal", () => {
  it("adds up valid amounts and skips the rest", () => {
    expect(
      draftTotal([
        { title: "a", amount: "100", deadline: "" },
        { title: "b", amount: "0.5", deadline: "" },
        { title: "c", amount: "", deadline: "" },
        { title: "d", amount: "x", deadline: "" },
      ]),
    ).toBe("100.5");
    expect(draftTotal([])).toBe("0");
  });
});

describe("lacksExit", () => {
  it("is true with no deadline and no arbiter", () => {
    expect(lacksExit(draft())).toBe(true);
    expect(lacksExit(draft({ arbiter: "   " }))).toBe(true);
  });
  it("is false with an arbiter or any deadline", () => {
    expect(lacksExit(draft({ arbiter }))).toBe(false);
    expect(lacksExit(draft({ milestones: [{ title: "a", amount: "1", deadline: "" }, { title: "b", amount: "1", deadline: "2027-03-01" }] }))).toBe(false);
  });
});
