import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtemp, access, writeFile } from "node:fs/promises";
import { simpleGit, type SimpleGit } from "simple-git";
import { createChildLogger } from "../core/logger.js";

const DEFAULT_GITIGNORE = `node_modules/
.next/
dist/
build/
.env
.env.local
.env*.local
*.tsbuildinfo
.DS_Store
`;

const log = createChildLogger("git");

/** Create a slug from an issue title for branch naming */
function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
}

/** Clone a repo, create a feature branch, return working directory and git instance */
export async function setupBranch(params: {
  owner: string;
  repo: string;
  defaultBranch: string;
  issueNumber: number;
  issueTitle: string;
  branchPrefix: string;
}): Promise<{ workDir: string; branchName: string; git: SimpleGit }> {
  const { owner, repo, defaultBranch, issueNumber, issueTitle, branchPrefix } = params;

  const slug = slugify(issueTitle);
  const branchName = `${branchPrefix}/${issueNumber}-${slug}`;
  const cloneUrl = `https://x-access-token:${process.env.GITHUB_TOKEN}@github.com/${owner}/${repo}.git`;

  const workDir = await mkdtemp(join(tmpdir(), `xforce-${repo}-`));
  log.info({ workDir, branchName }, "Cloning repository");

  const git = simpleGit();
  await git.clone(cloneUrl, workDir, ["--depth", "1", "--branch", defaultBranch]);

  const repoGit = simpleGit(workDir);

  // Configure git identity for CI environments
  await repoGit.addConfig("user.name", "X-Force Bot");
  await repoGit.addConfig("user.email", "xforce-bot@users.noreply.github.com");

  await repoGit.checkoutLocalBranch(branchName);

  // Ensure .gitignore exists to prevent committing node_modules etc.
  const gitignorePath = join(workDir, ".gitignore");
  try {
    await access(gitignorePath);
  } catch {
    log.info("Creating default .gitignore");
    await writeFile(gitignorePath, DEFAULT_GITIGNORE, "utf-8");
  }

  log.info({ branchName }, "Branch created");
  return { workDir, branchName, git: repoGit };
}

/** Stage all changes, commit, and push */
export async function commitAndPush(params: {
  git: SimpleGit;
  branchName: string;
  message: string;
}): Promise<string> {
  const { git, branchName, message } = params;

  await git.add("-A");

  const status = await git.status();
  if (status.staged.length === 0 && status.files.length === 0) {
    log.warn("No changes to commit");
    return "";
  }

  const commitResult = await git.commit(message);
  log.info({ sha: commitResult.commit }, "Changes committed");

  await git.push("origin", branchName, ["--set-upstream"]);
  log.info({ branchName }, "Pushed to remote");

  return commitResult.commit;
}
