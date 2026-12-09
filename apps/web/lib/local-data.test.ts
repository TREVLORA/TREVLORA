import { describe, expect, it } from "vitest";
import { clearPrivateData, clearSessions, type KeyValueStore } from "./local-data";

function store(initial: Record<string, string>): KeyValueStore & { keys(): string[] } {
  const m = new Map(Object.entries(initial));
  return {
    get length() { return m.size; },
    key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => m.get(k) ?? null,
    removeItem: (k) => void m.delete(k),
    keys: () => [...m.keys()],
  };
}

describe("clearPrivateData", () => {
  it("removes saved terms, deliveries and sessions, and keeps the rest", () => {
    const local = store({
      "trevlora:terms:CABC:1": "text", "trevlora:delivery:CABC:1:0": "link",
      "trevlora:hidden:CABC:GA": "[]", "trevlora:wallet": "{}", "trevlora:theme": "dark", "other:key": "x",
    });
    const session = store({ "trevlora:session:https://api:GA": "jwt", "unrelated": "y" });
    expect(clearPrivateData(local, session)).toBe(4);
    expect(local.keys().sort()).toEqual(["other:key", "trevlora:theme", "trevlora:wallet"]);
    expect(session.keys()).toEqual(["unrelated"]);
  });
  it("copes with nothing to clear", () => {
    expect(clearPrivateData(store({}), store({}))).toBe(0);
  });
});

describe("clearSessions", () => {
  it("removes every session, whichever account it was for", () => {
    const session = store({ "trevlora:session:a:GA": "1", "trevlora:session:a:GB": "2", keep: "3" });
    expect(clearSessions(session)).toBe(2);
    expect(session.keys()).toEqual(["keep"]);
  });
});
