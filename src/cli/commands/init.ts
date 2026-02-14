import { join, resolve } from "node:path";
import { mkdir, writeFile, readFile, access } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import ora from "ora";
import chalk from "chalk";

/** Resolve path to bundled template files by finding the package root */
async function findTemplateDir(): Promise<string> {
  const thisFile = fileURLToPath(import.meta.url);
  let dir = resolve(thisFile, "..");
  // Walk up until we find package.json (marks the package root)
  for (let i = 0; i < 6; i++) {
    const pkgPath = join(dir, "package.json");
    if (await fileExists(pkgPath)) {
      return join(dir, "templates");
    }
    dir = resolve(dir, "..");
  }
  throw new Error("Could not find xforce package root (no package.json found)");
}

function workflowTemplate(repoOwner: string, repoName: string): string {
  return `name: X-Force Pipeline

on:
  issues:
    types: [labeled]

jobs:
  xforce:
    if: github.event.label.name == 'xforce:ready'
    runs-on: ubuntu-latest
    timeout-minutes: 45
    permissions:
      contents: write
      pull-requests: write
      issues: write
    steps:
      - name: Checkout
        uses: actions/checkout@v4

      - name: Run X-Force Pipeline
        uses: ${repoOwner}/xforce/actions/run-pipeline@main
        with:
          issue_number: \${{ github.event.issue.number }}
          anthropic_api_key: \${{ secrets.ANTHROPIC_API_KEY }}
          github_token: \${{ secrets.GITHUB_TOKEN }}
`;
}

function configTemplate(repoOwner: string, repoName: string, defaultBranch: string, testCommand: string): string {
  return `version: "1"

defaults:
  model: "claude-sonnet-4-5-20250929"
  reviewerModel: "claude-sonnet-4-5-20250929"
  maxTurns: 25
  maxReviewCycles: 3
  maxTestRetries: 2
  timeoutMinutes: 30
  budgetPerTaskUsd: 5.00
  branchPrefix: "xforce"
  labels:
    ready: "xforce:ready"
    inProgress: "xforce:in-progress"
    done: "xforce:done"
    failed: "xforce:failed"
  allowedTools:
    - Read
    - Write
    - Edit
    - Bash
    - Glob
    - Grep

repos:
  - owner: "${repoOwner}"
    name: "${repoName}"
    defaultBranch: "${defaultBranch}"
    testCommand: "${testCommand}"
    autoMerge: false
`;
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

export async function initCommand(params: {
  path?: string;
  owner?: string;
  name?: string;
  branch?: string;
  testCommand?: string;
}): Promise<void> {
  const targetDir = resolve(params.path ?? ".");
  const spinner = ora("Initializing X-Force...").start();

  try {
    // Determine repo owner/name from the directory or params
    const owner = params.owner ?? "your-org";
    const name = params.name ?? targetDir.split("/").pop() ?? "your-repo";
    const defaultBranch = params.branch ?? "main";
    const testCommand = params.testCommand ?? "npm test";

    const created: string[] = [];
    const skipped: string[] = [];

    // 1. Create .github/workflows/ directory
    const workflowDir = join(targetDir, ".github", "workflows");
    await mkdir(workflowDir, { recursive: true });

    // 2. Write trigger workflow
    const workflowPath = join(workflowDir, "xforce.yml");
    if (await fileExists(workflowPath)) {
      skipped.push(".github/workflows/xforce.yml");
    } else {
      await writeFile(workflowPath, workflowTemplate(owner, name), "utf-8");
      created.push(".github/workflows/xforce.yml");
    }

    // 3. Copy issue templates
    const issueTemplateDir = join(targetDir, ".github", "ISSUE_TEMPLATE");
    await mkdir(issueTemplateDir, { recursive: true });

    const templateNames = ["feature-request.yml", "bug-fix.yml", "refactor.yml"];
    const srcTemplateDir = join(await findTemplateDir(), "issue-templates");

    for (const tmpl of templateNames) {
      const destPath = join(issueTemplateDir, tmpl);
      if (await fileExists(destPath)) {
        skipped.push(`.github/ISSUE_TEMPLATE/${tmpl}`);
      } else {
        const content = await readFile(join(srcTemplateDir, tmpl), "utf-8");
        await writeFile(destPath, content, "utf-8");
        created.push(`.github/ISSUE_TEMPLATE/${tmpl}`);
      }
    }

    // 4. Write xforce.config.yaml
    const configPath = join(targetDir, "xforce.config.yaml");
    if (await fileExists(configPath)) {
      skipped.push("xforce.config.yaml");
    } else {
      await writeFile(configPath, configTemplate(owner, name, defaultBranch, testCommand), "utf-8");
      created.push("xforce.config.yaml");
    }

    spinner.succeed("X-Force initialized");
    console.log();

    if (created.length > 0) {
      console.log(chalk.green("  Created:"));
      for (const file of created) {
        console.log(chalk.green(`    + ${file}`));
      }
    }

    if (skipped.length > 0) {
      console.log(chalk.dim("  Skipped (already exists):"));
      for (const file of skipped) {
        console.log(chalk.dim(`    - ${file}`));
      }
    }

    console.log();
    console.log(chalk.bold("  Next steps:"));
    console.log(`    1. Edit ${chalk.cyan("xforce.config.yaml")} with your repo details`);
    console.log(`    2. Add ${chalk.cyan("ANTHROPIC_API_KEY")} to your repo secrets`);
    console.log(`    3. Create an issue using the templates, then add the ${chalk.cyan("xforce:ready")} label`);
    console.log();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    spinner.fail(chalk.red(`Init failed: ${message}`));
    process.exit(1);
  }
}
