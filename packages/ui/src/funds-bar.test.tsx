import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { FundsBar, sharePercent } from "./index.js";

const amounts = { totalAmount: "500", releasedAmount: "100", refundedAmount: "50", remainingAmount: "350" };

describe("sharePercent", () => {
  it("computes shares of the total", () => {
    expect(sharePercent("100", "500")).toBe(20);
    expect(sharePercent("0", "500")).toBe(0);
    expect(sharePercent("500", "500")).toBe(100);
  });
  it("clamps and survives bad input", () => {
    expect(sharePercent("900", "500")).toBe(100);
    expect(sharePercent("-5", "500")).toBe(0);
    expect(sharePercent("5", "0")).toBe(0);
    expect(sharePercent("x", "500")).toBe(0);
    expect(sharePercent("1", "nope")).toBe(0);
  });
});

describe("FundsBar", () => {
  it("draws paid and refunded segments with widths", () => {
    const html = renderToStaticMarkup(<FundsBar escrow={amounts} />);
    expect(html).toContain('class="tv-funds-paid" style="width:20%"');
    expect(html).toContain('class="tv-funds-refunded" style="width:10%"');
    expect(html).not.toContain("tv-funds-locked");
  });
  it("can also draw the locked amount", () => {
    expect(renderToStaticMarkup(<FundsBar escrow={amounts} showRemaining />)).toContain('class="tv-funds-locked" style="width:70%"');
  });
  it("describes itself for screen readers", () => {
    const html = renderToStaticMarkup(<FundsBar escrow={amounts} symbol="USDC" />);
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="100 USDC paid, 50 USDC refunded, 350 USDC locked of 500 USDC"');
    expect(renderToStaticMarkup(<FundsBar escrow={amounts} />)).toContain('aria-label="100 paid, 50 refunded, 350 locked of 500"');
  });
  it("is empty for an escrow with no total", () => {
    const html = renderToStaticMarkup(<FundsBar escrow={{ totalAmount: "0", releasedAmount: "0", refundedAmount: "0", remainingAmount: "0" }} />);
    expect(html).toContain("width:0%");
  });
  it("accepts a className", () => {
    expect(renderToStaticMarkup(<FundsBar escrow={amounts} className="mt-4" />)).toContain('class="tv-funds mt-4"');
  });
  it("can be slim", () => {
    expect(renderToStaticMarkup(<FundsBar escrow={amounts} thin />)).toContain("data-thin");
    expect(renderToStaticMarkup(<FundsBar escrow={amounts} />)).not.toContain("data-thin");
  });
});
