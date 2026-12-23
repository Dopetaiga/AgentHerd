import { describe, expect, it } from "vitest";
import { decide, type Job, MAX_ATTEMPTS } from "../ci-rerun.ts";

const run = { id: 7, run_attempt: 1, conclusion: "failure" };
const ok: Job = { name: "Check", conclusion: "success", annotations: [] };
const noRunner: Job = {
  name: "Test & Build (macos-latest)",
  conclusion: "cancelled",
  annotations: [
    "The job was not acquired by Runner of type hosted even after multiple attempts",
    "Due to capacity constraints, jobs targeting macOS arm64 runners may experience longer queue times.",
  ],
};
const broken: Job = {
  name: "Test & Build (windows-latest)",
  conclusion: "failure",
  annotations: ["Process completed with exit code 1."],
};

describe("ci-rerun", () => {
  it("reruns when the only failed job never got a runner", () => {
    expect(decide(run, [ok, noRunner], 7)).toBe("rerun");
    expect(decide({ ...run, run_attempt: MAX_ATTEMPTS - 1 }, [ok, noRunner], 7)).toBe("rerun");
  });

  it("leaves a real failure alone, also next to a job without a runner", () => {
    expect(decide(run, [ok, broken], 7)).toContain("windows-latest");
    expect(decide(run, [broken, noRunner], 7)).toContain("windows-latest");
    expect(decide(run, [ok, { ...noRunner, annotations: [] }], 7)).toContain("macos-latest");
  });

  it("stops after the last attempt, and when the branch has a newer run", () => {
    expect(decide({ ...run, run_attempt: MAX_ATTEMPTS }, [noRunner], 7)).toContain("already tried");
    expect(decide(run, [noRunner], 8)).toContain("newer");
    expect(decide({ ...run, conclusion: "cancelled" }, [noRunner], 7)).toContain("cancelled");
  });
});
