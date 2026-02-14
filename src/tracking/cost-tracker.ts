import { homedir } from "node:os";
import { join } from "node:path";
import { mkdir, appendFile, readFile } from "node:fs/promises";
import { createChildLogger } from "../core/logger.js";
import type { PipelineState, PipelineRunRecord, CostSummary, ResolvedRepoConfig } from "../core/types.js";

const log = createChildLogger("cost-tracker");

const HISTORY_DIR = join(homedir(), ".xforce");
const HISTORY_FILE = "history.jsonl";

export function getHistoryPath(basePath?: string): string {
  return join(basePath ?? HISTORY_DIR, HISTORY_FILE);
}

/** Convert a completed PipelineState into a PipelineRunRecord */
export function buildRecordFromState(state: PipelineState, repoConfig: ResolvedRepoConfig): PipelineRunRecord {
  const startedAt = state.startedAt instanceof Date ? state.startedAt : new Date(state.startedAt);
  const completedAt = state.completedAt instanceof Date ? state.completedAt : new Date(state.completedAt ?? Date.now());

  return {
    id: state.id,
    repo: `${repoConfig.owner}/${repoConfig.name}`,
    issueNumber: state.taskSpec.issueNumber,
    issueUrl: state.taskSpec.issueUrl,
    prNumber: state.prNumber,
    prUrl: state.prUrl,
    status: state.status === "failed" ? "failed" : "completed",
    totalCostUsd: state.totalCostUsd,
    durationMs: completedAt.getTime() - startedAt.getTime(),
    reviewCycles: state.reviewCycle,
    model: repoConfig.model,
    startedAt: startedAt.toISOString(),
    completedAt: completedAt.toISOString(),
    taskTitle: state.taskSpec.title,
    taskType: state.taskSpec.type,
    taskSize: state.taskSpec.size,
    error: state.error,
  };
}

/** Append a pipeline run record to the JSONL history file */
export async function appendRecord(record: PipelineRunRecord, basePath?: string): Promise<void> {
  const dir = basePath ?? HISTORY_DIR;
  await mkdir(dir, { recursive: true });
  const filePath = join(dir, HISTORY_FILE);
  const line = JSON.stringify(record) + "\n";
  await appendFile(filePath, line, "utf-8");
  log.debug({ id: record.id, repo: record.repo }, "Persisted pipeline run record");
}

export interface CostFilter {
  repo?: string;
  since?: Date;
  until?: Date;
}

/** Read pipeline run records from the JSONL history file */
export async function readRecords(filter?: CostFilter, basePath?: string): Promise<PipelineRunRecord[]> {
  const filePath = getHistoryPath(basePath);
  let content: string;
  try {
    content = await readFile(filePath, "utf-8");
  } catch {
    return [];
  }

  const records: PipelineRunRecord[] = [];
  for (const line of content.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const record = JSON.parse(trimmed) as PipelineRunRecord;
      if (filter?.repo && record.repo !== filter.repo) continue;
      if (filter?.since && new Date(record.startedAt) < filter.since) continue;
      if (filter?.until && new Date(record.startedAt) > filter.until) continue;
      records.push(record);
    } catch {
      log.warn("Skipping malformed line in history file");
    }
  }

  return records;
}

/** Compute summary statistics from a set of pipeline run records */
export function summarize(records: PipelineRunRecord[]): CostSummary {
  if (records.length === 0) {
    return {
      totalCostUsd: 0,
      totalRuns: 0,
      successfulRuns: 0,
      failedRuns: 0,
      avgCostPerRun: 0,
      avgDurationMs: 0,
      costByRepo: {},
    };
  }

  const totalCostUsd = records.reduce((sum, r) => sum + r.totalCostUsd, 0);
  const totalDurationMs = records.reduce((sum, r) => sum + r.durationMs, 0);
  const successfulRuns = records.filter((r) => r.status === "completed").length;
  const failedRuns = records.filter((r) => r.status === "failed").length;

  const costByRepo: Record<string, number> = {};
  for (const r of records) {
    costByRepo[r.repo] = (costByRepo[r.repo] ?? 0) + r.totalCostUsd;
  }

  return {
    totalCostUsd,
    totalRuns: records.length,
    successfulRuns,
    failedRuns,
    avgCostPerRun: totalCostUsd / records.length,
    avgDurationMs: totalDurationMs / records.length,
    costByRepo,
  };
}
