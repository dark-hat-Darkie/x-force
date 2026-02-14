import ora from "ora";
import chalk from "chalk";
import { loadConfig } from "../../core/config.js";
import { resolveRepoConfig } from "../../core/config.js";
import { parsePRUrl, getPRDiff, getPR } from "../../github/client.js";
import { runReviewerAgent } from "../../agents/reviewer.js";
import type { TaskSpec } from "../../core/types.js";

export async function reviewCommand(params: {
  prUrl: string;
  configPath?: string;
}): Promise<void> {
  const spinner = ora("Loading configuration...").start();

  try {
    const config = loadConfig(params.configPath);
    spinner.succeed("Configuration loaded");

    // Parse the PR URL
    const { owner, repo, prNumber } = parsePRUrl(params.prUrl);

    // Resolve repo config
    const repoConfig = resolveRepoConfig(config, owner, repo);

    // Fetch PR details
    spinner.start("Fetching PR details...");
    const pr = await getPR(owner, repo, prNumber);
    spinner.succeed(`PR #${prNumber}: ${pr.title}`);

    // Fetch the diff
    spinner.start("Fetching PR diff...");
    const diff = await getPRDiff(owner, repo, prNumber);
    spinner.succeed(`Diff fetched (${diff.length} chars)`);

    // Build a minimal TaskSpec from the PR body
    const taskSpec: TaskSpec = {
      title: pr.title,
      context: pr.body ?? "No description provided.",
      acceptanceCriteria: [],
      affectedFiles: [],
      edgeCases: [],
      priority: "medium",
      type: "feature",
      size: "m",
      issueNumber: prNumber,
      issueUrl: pr.html_url,
      repoOwner: owner,
      repoName: repo,
    };

    // Run the reviewer
    spinner.start("Running AI reviewer...");
    const review = await runReviewerAgent({
      taskSpec,
      diff,
      repoConfig,
      reviewCycle: 0,
    });
    spinner.stop();

    // Display results
    console.log();
    const verdict = review.approved
      ? chalk.green.bold("APPROVED")
      : chalk.red.bold("CHANGES REQUESTED");
    console.log(`  ${chalk.bold("Verdict:")} ${verdict}`);
    console.log();
    console.log(`  ${chalk.bold("Summary:")}`);
    console.log(`  ${review.summary}`);

    if (review.issues.length > 0) {
      console.log();
      console.log(`  ${chalk.bold("Issues:")} ${review.issues.length}`);
      for (const issue of review.issues) {
        const severity =
          issue.severity === "critical"
            ? chalk.red(issue.severity)
            : issue.severity === "major"
              ? chalk.yellow(issue.severity)
              : chalk.dim(issue.severity);
        const location = issue.line ? `${issue.file}:${issue.line}` : issue.file;
        console.log(`    ${severity} ${chalk.cyan(location)} — ${issue.description}`);
        if (issue.suggestedFix) {
          console.log(`      ${chalk.dim("Fix:")} ${issue.suggestedFix}`);
        }
      }
    }

    if (review.securityConcerns.length > 0) {
      console.log();
      console.log(`  ${chalk.bold.red("Security Concerns:")}`);
      for (const concern of review.securityConcerns) {
        console.log(`    - ${concern}`);
      }
    }

    if (review.specAdherence.unmet.length > 0) {
      console.log();
      console.log(`  ${chalk.bold("Unmet Criteria:")}`);
      for (const unmet of review.specAdherence.unmet) {
        console.log(`    - ${unmet}`);
      }
    }

    console.log();

    if (!review.approved) {
      process.exit(1);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    spinner.fail(chalk.red(message));
    process.exit(1);
  }
}
