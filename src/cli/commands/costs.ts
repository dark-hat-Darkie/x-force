import chalk from "chalk";
import { readRecords, summarize } from "../../tracking/cost-tracker.js";
import type { PipelineRunRecord, CostSummary } from "../../core/types.js";

export interface CostsCommandOptions {
  repo?: string;
  since?: string;
  until?: string;
  detailed?: boolean;
  json?: boolean;
}

function formatDuration(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return `${minutes}m ${remainingSeconds}s`;
}

function formatCost(usd: number): string {
  return `$${usd.toFixed(4)}`;
}

function printSummary(summary: CostSummary): void {
  console.log(chalk.bold("\nCost Summary"));
  console.log("─".repeat(50));
  console.log(`  Total runs:      ${summary.totalRuns}`);
  console.log(`  Successful:      ${chalk.green(summary.successfulRuns.toString())}`);
  console.log(`  Failed:          ${chalk.red(summary.failedRuns.toString())}`);
  console.log(`  Total cost:      ${chalk.yellow(formatCost(summary.totalCostUsd))}`);
  console.log(`  Avg cost/run:    ${formatCost(summary.avgCostPerRun)}`);
  console.log(`  Avg duration:    ${formatDuration(summary.avgDurationMs)}`);

  const repos = Object.entries(summary.costByRepo);
  if (repos.length > 0) {
    console.log(chalk.bold("\nCost by Repository"));
    console.log("─".repeat(50));
    for (const [repo, cost] of repos.sort((a, b) => b[1] - a[1])) {
      console.log(`  ${repo.padEnd(35)} ${formatCost(cost)}`);
    }
  }

  console.log();
}

function printDetailed(records: PipelineRunRecord[]): void {
  console.log(chalk.bold("\nPipeline Runs"));
  console.log("─".repeat(90));
  console.log(
    chalk.dim(
      "  Date".padEnd(14) +
      "Repo".padEnd(25) +
      "Issue".padEnd(8) +
      "Status".padEnd(12) +
      "Cost".padEnd(12) +
      "Duration".padEnd(12) +
      "Cycles",
    ),
  );
  console.log("─".repeat(90));

  for (const r of records.sort((a, b) => b.startedAt.localeCompare(a.startedAt))) {
    const date = new Date(r.startedAt).toISOString().slice(0, 10);
    const status = r.status === "completed" ? chalk.green("completed") : chalk.red("failed");
    console.log(
      `  ${date.padEnd(14)}${r.repo.padEnd(25)}#${String(r.issueNumber).padEnd(7)}${status.padEnd(21)}${formatCost(r.totalCostUsd).padEnd(12)}${formatDuration(r.durationMs).padEnd(12)}${r.reviewCycles}`,
    );
  }

  console.log();
}

export async function costsCommand(options: CostsCommandOptions): Promise<void> {
  const filter = {
    repo: options.repo,
    since: options.since ? new Date(options.since) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
    until: options.until ? new Date(options.until) : undefined,
  };

  const records = await readRecords(filter);

  if (options.json) {
    const summary = summarize(records);
    console.log(JSON.stringify({ summary, records: options.detailed ? records : undefined }, null, 2));
    return;
  }

  if (records.length === 0) {
    console.log(chalk.dim("\nNo pipeline runs found for the specified period.\n"));
    return;
  }

  const summary = summarize(records);
  printSummary(summary);

  if (options.detailed) {
    printDetailed(records);
  }
}
