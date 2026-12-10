import { describe, it, expect, vi } from "vitest";
import { envelope, emit } from "../scripts/lib/json-envelope.mjs";

describe("envelope", () => {
  it("computes ok=true for defaults (no errors, ok=null)", () => {
    const e = envelope({ command: "ingest-from" });
    expect(e.ok).toBe(true);
    expect(e.schema_version).toBe(1);
    expect(e.command).toBe("ingest-from");
  });
  it("computes ok=false when errors present (fail-closed)", () => {
    const e = envelope({
      command: "update",
      errors: [{ code: "E_LOCK", message: "locked" }],
    });
    expect(e.ok).toBe(false);
  });
  it("respects explicit ok=false even without errors", () => {
    const e = envelope({ command: "deactivate", ok: false });
    expect(e.ok).toBe(false);
  });
  it("keeps ok=false when both errors and ok=true are given", () => {
    const e = envelope({
      command: "sync",
      errors: [{ code: "E_X", message: "boom" }],
      ok: true,
    });
    expect(e.ok).toBe(false);
  });
  it("throws on unknown keys", () => {
    expect(() => envelope({ command: "status", extra: 1 })).toThrow(
      /unknown key/,
    );
    expect(() => envelope({ command: "status", plan: [], oops: "x" })).toThrow(
      /unknown key\(s\): oops/,
    );
  });
  it("throws when command is missing or not a string", () => {
    expect(() => envelope({})).toThrow(/command must be a string/);
    expect(() => envelope({ command: 42 })).toThrow(/command must be a string/);
  });
  it("throws when a list field is not an array", () => {
    expect(() => envelope({ command: "x", plan: {} })).toThrow(
      /plan must be an array/,
    );
    expect(() => envelope({ command: "x", errors: "nope" })).toThrow(
      /errors must be an array/,
    );
    expect(() => envelope({ command: "x", suggestions: null })).toThrow(
      /suggestions must be an array/,
    );
  });
  it("passes structured suggestions and data through untouched", () => {
    const sugg = [
      {
        type: "rename",
        target: "nuxt-ui",
        payload: { suggestion: "nuxt-ui-system" },
      },
    ];
    const data = { rows: [{ name: "a" }, { name: "b" }], total: 2 };
    const e = envelope({ command: "search", suggestions: sugg, data });
    expect(e.suggestions).toBe(sugg);
    expect(e.data).toBe(data);
    expect(e.data.rows).toHaveLength(2);
  });
  it("returns generated_at in ISO-8601 format", () => {
    const e = envelope({ command: "status" });
    expect(e.generated_at).toMatch(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
    );
    expect(new Date(e.generated_at).toISOString()).toBe(e.generated_at);
  });
  it("shape contract: exact top-level keys", () => {
    const e = envelope({ command: "x" });
    expect(Object.keys(e)).toEqual([
      "schema_version",
      "command",
      "generated_at",
      "ok",
      "plan",
      "actions",
      "errors",
      "warnings",
      "suggestions",
      "data",
    ]);
  });
});

describe("emit", () => {
  it("writes JSON via console.log using stdout's TTY setting", () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const e = envelope({ command: "status", data: { n: 1 } });
      emit(e);
      expect(spy).toHaveBeenCalledTimes(1);
      const parsed = JSON.parse(spy.mock.calls[0][0]);
      expect(parsed).toEqual(e);
      expect(spy.mock.calls[0][0]).toBe(JSON.stringify(e, null, process.stdout.isTTY ? 2 : 0));
    } finally {
      spy.mockRestore();
    }
  });
  it.each([false, true])("uses a custom stream's TTY setting (%s)", (isTTY) => {
    const chunks = [];
    const stream = { isTTY, write: (c) => chunks.push(c) };
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const e = envelope({ command: "doctor" });
      emit(e, { stream });
      expect(logSpy).not.toHaveBeenCalled();
      expect(chunks).toHaveLength(1);
      const text = chunks[0];
      expect(text).toBe(JSON.stringify(e, null, isTTY ? 2 : 0) + "\n");
    } finally {
      logSpy.mockRestore();
    }
  });
});

describe("field semantics (suggestions are data, hint optional)", () => {
  it("warning items carry type/message and optional hint", () => {
    const e = envelope({
      command: "ingest-from",
      warnings: [
        { type: "collision", message: "near-name detected" },
        { type: "drift", message: "registry ahead", hint: "run harness sync" },
      ],
    });
    expect(e.warnings[0]).toEqual({
      type: "collision",
      message: "near-name detected",
    });
    expect(e.warnings[1].hint).toBe("run harness sync");
  });
  it("error items may omit hint (hint is optional)", () => {
    const e = envelope({
      command: "settings set",
      errors: [
        { code: "E_INVALID", message: "bad key", hint: "see settings list" },
        { code: "E_RO", message: "read-only" },
      ],
    });
    expect(e.ok).toBe(false);
    expect("hint" in e.errors[0]).toBe(true);
    expect("hint" in e.errors[1]).toBe(false);
  });
  it("plan items preview the future, action items record the past", () => {
    const e = envelope({
      command: "update",
      plan: [
        { type: "copy", target: "skills/active/x", detail: "1.0.0 -> 1.1.0" },
      ],
      actions: [
        {
          type: "copy",
          target: "skills/active/x",
          detail: "applied",
          result: { ok: true },
        },
      ],
    });
    expect(e.plan[0]).toEqual({
      type: "copy",
      target: "skills/active/x",
      detail: "1.0.0 -> 1.1.0",
    });
    expect(e.actions[0].result).toEqual({ ok: true });
  });
});
