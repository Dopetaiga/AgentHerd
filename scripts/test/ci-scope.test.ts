import { describe, expect, it } from "vitest";
import { isDocument, touchesCode } from "../ci-scope.ts";

describe("ci-scope", () => {
  it("knows documents from files that can ship with the app", () => {
    expect(isDocument("docs/spec/07-delivery.md")).toBe(true);
    expect(isDocument("docs/design/flow.svg")).toBe(true);
    expect(isDocument("plans/README.md")).toBe(true);
    expect(isDocument("README.zh-CN.md")).toBe(true);
    expect(isDocument("packages/context-kernel/UPSTREAM.md")).toBe(false);
    expect(isDocument("packages/docs/index.ts")).toBe(false);
    expect(isDocument(".github/workflows/ci.yml")).toBe(false);
    expect(isDocument("pnpm-lock.yaml")).toBe(false);
  });

  it("runs the full CI for any code, and when nothing is listed", () => {
    expect(touchesCode(["docs/adr/README.md", "AGENTS.md"])).toBe(false);
    expect(touchesCode(["docs/adr/README.md", "packages/core/src/herd.ts"])).toBe(true);
    expect(touchesCode([])).toBe(true);
  });
});
