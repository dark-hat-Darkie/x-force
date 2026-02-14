import { Octokit } from "@octokit/rest";
import { createChildLogger } from "../core/logger.js";

const log = createChildLogger("github");

let _octokit: Octokit | null = null;

export function getOctokit(): Octokit {
  if (!_octokit) {
    const token = process.env.GITHUB_TOKEN;
    if (!token) {
      throw new Error("GITHUB_TOKEN environment variable is required");
    }
    _octokit = new Octokit({ auth: token });
  }
  return _octokit;
}

export async function getIssue(owner: string, repo: string, issueNumber: number) {
  const octokit = getOctokit();
  log.debug({ owner, repo, issueNumber }, "Fetching issue");
  const { data } = await octokit.issues.get({ owner, repo, issue_number: issueNumber });
  return data;
}

export async function getIssueLabels(owner: string, repo: string, issueNumber: number) {
  const octokit = getOctokit();
  const { data } = await octokit.issues.listLabelsOnIssue({
    owner,
    repo,
    issue_number: issueNumber,
  });
  return data.map((l) => l.name);
}

export async function addLabel(owner: string, repo: string, issueNumber: number, label: string) {
  const octokit = getOctokit();
  log.debug({ owner, repo, issueNumber, label }, "Adding label");
  await octokit.issues.addLabels({ owner, repo, issue_number: issueNumber, labels: [label] });
}

export async function removeLabel(
  owner: string,
  repo: string,
  issueNumber: number,
  label: string,
) {
  const octokit = getOctokit();
  log.debug({ owner, repo, issueNumber, label }, "Removing label");
  try {
    await octokit.issues.removeLabel({ owner, repo, issue_number: issueNumber, name: label });
  } catch {
    // Label might not exist, that's fine
  }
}

export async function addComment(owner: string, repo: string, issueNumber: number, body: string) {
  const octokit = getOctokit();
  log.debug({ owner, repo, issueNumber }, "Adding comment");
  const { data } = await octokit.issues.createComment({
    owner,
    repo,
    issue_number: issueNumber,
    body,
  });
  return data;
}

export async function getPRDiff(owner: string, repo: string, prNumber: number): Promise<string> {
  const octokit = getOctokit();
  log.debug({ owner, repo, prNumber }, "Fetching PR diff");
  const { data } = await octokit.pulls.get({
    owner,
    repo,
    pull_number: prNumber,
    mediaType: { format: "diff" },
  });
  return data as unknown as string;
}

/** Parse an issue URL into owner, repo, and issue number */
export function parseIssueUrl(url: string): { owner: string; repo: string; issueNumber: number } {
  const match = url.match(/github\.com\/([^/]+)\/([^/]+)\/issues\/(\d+)/);
  if (!match) {
    throw new Error(`Invalid GitHub issue URL: ${url}`);
  }
  return {
    owner: match[1],
    repo: match[2],
    issueNumber: parseInt(match[3], 10),
  };
}
