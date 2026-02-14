import ora from "ora";
import chalk from "chalk";
import { loadConfig } from "../../core/config.js";
import { runPipeline } from "../../pipeline/orchestrator.js";

export async function runCommand(params: {
  issueUrl?: string;
  repo?: string;
  issueNumber?: number;
  configPath?: string;
}): Promise<void> {
  const spinner = ora("Loading configuration...").start();

  try {
    const config = loadConfig(params.configPath);
    spinner.succeed("Configuration loaded");

    let owner: string | undefined;
    let name: string | undefined;
    if (params.repo) {
      const parts = params.repo.split("/");
      if (parts.length !== 2) {
        spinner.fail("Invalid repo format. Use owner/name");
        process.exit(1);
      }
      [owner, name] = parts;
    }

    spinner.start("Starting pipeline...");

    const result = await runPipeline({
      issueUrl: params.issueUrl,
      repoOwner: owner,
      repoName: name,
      issueNumber: params.issueNumber,
      config,
    });

    if (result.status === "failed") {
      spinner.fail(chalk.red(`Pipeline failed: ${result.error}`));
      console.log();
      console.log(chalk.dim(`Pipeline ID: ${result.id}`));
      console.log(chalk.dim(`Cost: $${result.totalCostUsd.toFixed(4)}`));
      process.exit(1);
    }

    spinner.succeed(chalk.green("Pipeline completed successfully"));
    console.log();
    console.log(`  ${chalk.bold("Pipeline ID:")} ${result.id}`);
    console.log(`  ${chalk.bold("PR:")}          ${result.prUrl}`);
    console.log(`  ${chalk.bold("Branch:")}      ${result.branchName}`);
    console.log(`  ${chalk.bold("Cost:")}        $${result.totalCostUsd.toFixed(4)}`);
    console.log(`  ${chalk.bold("Cycles:")}      ${result.reviewCycle + 1}`);
    console.log();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    spinner.fail(chalk.red(message));
    process.exit(1);
  }
}
