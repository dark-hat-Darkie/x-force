import yargs from "yargs";
import { hideBin } from "yargs/helpers";
import { runCommand } from "./commands/run.js";
import { reviewCommand } from "./commands/review.js";
import { initCommand } from "./commands/init.js";
import { costsCommand } from "./commands/costs.js";

yargs(hideBin(process.argv))
  .scriptName("xforce")
  .usage("$0 <command> [options]")
  .command(
    "run",
    "Run the X-Force pipeline on a GitHub issue",
    (y) =>
      y
        .option("issue", {
          alias: "i",
          type: "string",
          description: "GitHub issue URL (e.g., https://github.com/org/repo/issues/42)",
        })
        .option("repo", {
          alias: "r",
          type: "string",
          description: "Repository in owner/name format",
        })
        .option("issue-number", {
          alias: "n",
          type: "number",
          description: "Issue number (used with --repo)",
        })
        .option("config", {
          alias: "c",
          type: "string",
          description: "Path to xforce.config.yaml",
        })
        .check((argv) => {
          if (!argv.issue && !(argv.repo && argv.issueNumber)) {
            throw new Error("Provide --issue <url> or --repo <owner/name> --issue-number <n>");
          }
          return true;
        }),
    async (argv) => {
      await runCommand({
        issueUrl: argv.issue,
        repo: argv.repo,
        issueNumber: argv.issueNumber,
        configPath: argv.config,
      });
    },
  )
  .command(
    "init",
    "Initialize X-Force in a target repository",
    (y) =>
      y
        .option("path", {
          type: "string",
          description: "Target repository path (defaults to current directory)",
        })
        .option("owner", {
          type: "string",
          description: "GitHub repo owner",
        })
        .option("name", {
          type: "string",
          description: "GitHub repo name",
        })
        .option("branch", {
          type: "string",
          description: "Default branch name",
          default: "main",
        })
        .option("test-command", {
          type: "string",
          description: "Test command for the repo",
          default: "npm test",
        }),
    async (argv) => {
      await initCommand({
        path: argv.path,
        owner: argv.owner,
        name: argv.name,
        branch: argv.branch,
        testCommand: argv.testCommand,
      });
    },
  )
  .command(
    "review",
    "Run the AI reviewer on a pull request",
    (y) =>
      y
        .option("pr", {
          alias: "p",
          type: "string",
          description: "GitHub PR URL (e.g., https://github.com/org/repo/pull/42)",
          demandOption: true,
        })
        .option("config", {
          alias: "c",
          type: "string",
          description: "Path to xforce.config.yaml",
        }),
    async (argv) => {
      await reviewCommand({
        prUrl: argv.pr,
        configPath: argv.config,
      });
    },
  )
  .command(
    "costs",
    "Show cost tracking dashboard",
    (y) =>
      y
        .option("repo", { type: "string", description: "Filter by repo (owner/name)" })
        .option("since", { type: "string", description: "Start date (YYYY-MM-DD)" })
        .option("until", { type: "string", description: "End date (YYYY-MM-DD)" })
        .option("detailed", { type: "boolean", description: "Show individual runs", default: false })
        .option("json", { type: "boolean", description: "Output as JSON", default: false }),
    async (argv) => {
      await costsCommand({
        repo: argv.repo,
        since: argv.since,
        until: argv.until,
        detailed: argv.detailed,
        json: argv.json,
      });
    },
  )
  .demandCommand(1, "Please specify a command")
  .strict()
  .help()
  .version()
  .parse();
