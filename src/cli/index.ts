import yargs from "yargs";
import { hideBin } from "yargs/helpers";
import { runCommand } from "./commands/run.js";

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
  .command("init", "Initialize X-Force in a target repository", () => {}, () => {
    console.log("xforce init - coming in Phase 3");
  })
  .command("review", "Run the reviewer agent on a PR", () => {}, () => {
    console.log("xforce review - coming in Phase 2");
  })
  .command("status", "Show pipeline status", () => {}, () => {
    console.log("xforce status - coming in Phase 3");
  })
  .demandCommand(1, "Please specify a command")
  .strict()
  .help()
  .version()
  .parse();
