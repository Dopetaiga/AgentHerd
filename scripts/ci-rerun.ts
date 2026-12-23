#!/usr/bin/env node
// Reruns a CI run that failed only because GitHub had no free runner for a job. GitHub cancels
// such a job after 15 minutes without starting a step, and the whole run turns red. A run in
// which any job really failed is left alone.
// Usage: node scripts/ci-rerun.ts <run id> [--dry-run]   (needs `gh` and GITHUB_REPOSITORY)
import { execFileSync } from "node:child_process";
import { isEntry } from "./entry.ts";

/** The first run and four reruns: about 75 minutes, as a shortage often outlasts one rerun. */
export const MAX_ATTEMPTS = 5;

const NO_RUNNER = "was not acquired by Runner";

export interface Run {
  id: number;
  run_attempt: number;
  conclusion: string | null;
}

export interface Job {
  name: string;
  conclusion: string | null;
  /** Messages GitHub left on the job. */
  annotations: readonly string[];
}

const passed = (job: Pick<Job, "conclusion">) =>
  job.conclusion === "success" || job.conclusion === "skipped";

/** `rerun`, or the reason to leave the run alone. `latestRunId` is the branch's newest CI run. */
export function decide(run: Run, jobs: readonly Job[], latestRunId: number): string {
  if (run.conclusion !== "failure") return `the run ended as ${run.conclusion}`;
  if (run.run_attempt >= MAX_ATTEMPTS) return `already tried ${run.run_attempt} times`;
  // A rerun shares its concurrency group with newer runs of the branch and would cancel them.
  if (run.id !== latestRunId) return `run ${latestRunId} is newer`;
  const bad = jobs.filter((job) => !passed(job));
  if (bad.length === 0) return "no failed job found";
  const real = bad.filter((job) => !job.annotations.some((text) => text.includes(NO_RUNNER)));
  if (real.length > 0) return `failed on a runner: ${real.map((job) => job.name).join(", ")}`;
  return "rerun";
}

function api<T>(path: string, ...args: string[]): T {
  const out = execFileSync("gh", ["api", ...args, path], { encoding: "utf8" });
  return (out.trim() === "" ? {} : JSON.parse(out)) as T;
}

function main(id: string | undefined, dryRun: boolean): void {
  const slug = process.env.GITHUB_REPOSITORY;
  if (!id || !slug) throw new Error("Pass a run id and set GITHUB_REPOSITORY");
  const repo = `repos/${slug}`;
  const run = api<Run & { workflow_id: number; head_branch: string; event: string }>(
    `${repo}/actions/runs/${id}`,
  );
  const query = new URLSearchParams({ branch: run.head_branch, event: run.event, per_page: "1" });
  const latest = api<{ workflow_runs: { id: number }[] }>(
    `${repo}/actions/workflows/${run.workflow_id}/runs?${query}`,
  );
  const { jobs } = api<{ jobs: { id: number; name: string; conclusion: string | null }[] }>(
    `${repo}/actions/runs/${id}/jobs?per_page=100`,
  );
  const withNotes = jobs.map((job) => ({
    ...job,
    annotations: passed(job)
      ? []
      : api<{ message: string }[]>(`${repo}/check-runs/${job.id}/annotations`).map(
          (note) => note.message,
        ),
  }));
  const verdict = decide(run, withNotes, latest.workflow_runs[0]?.id ?? run.id);
  console.log(`Run ${id}, attempt ${run.run_attempt}: ${verdict}`);
  if (verdict === "rerun" && !dryRun) {
    api(`${repo}/actions/runs/${id}/rerun-failed-jobs`, "--method", "POST");
  }
}

if (isEntry(process.argv[1], import.meta.url)) {
  main(process.argv[2], process.argv.includes("--dry-run"));
}
