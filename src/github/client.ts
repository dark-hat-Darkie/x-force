import { Octokit } from "@octokit/rest";
import { createChildLogger } from "../core/logger.js";
import { withRetry, RetryableError } from "../core/errors.js";

const log = createChildLogger("github");

const RETRY_OPTIONS = {
  maxRetries: 3,
  baseDelayMs: 1000,
  maxDelayMs: 30000,
  onRetry: (error: Error, attempt: number) => {
    log.warn({ error: error.message, attempt }, "GitHub API call failed, retrying");
  },
};

/** Wrap a GitHub API call with retry logic for rate limits and transient errors */
async function withGitHubRetry<T>(fn: () => Promise<T>): Promise<T> {
  return withRetry(async () => {
    try {
      return await fn();
    } catch (error: any) {
      // GitHub rate limit: 403 with x-ratelimit-remaining: 0, or 429
      const status = error?.status ?? error?.response?.status;
      if (status === 429 || status === 403) {
        const retryAfter = error?.response?.headers?.["retry-after"];
        const retryMs = retryAfter ? parseInt(retryAfter) * 1000 : undefined;
        throw new RetryableError(`GitHub API rate limited (${status})`, retryMs);
      }
      // Server errors (500, 502, 503) are retryable
      if (status >= 500) {
        throw new RetryableError(`GitHub API server error (${status})`);
      }
      throw error;
    }
  }, RETRY_OPTIONS);
}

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
  return withGitHubRetry(async () => {
    const octokit = getOctokit();
    log.debug({ owner, repo, issueNumber }, "Fetching issue");
    const { data } = await octokit.issues.get({ owner, repo, issue_number: issueNumber });
    return data;
  });
}

export async function getIssueLabels(owner: string, repo: string, issueNumber: number) {
  return withGitHubRetry(async () => {
    const octokit = getOctokit();
    const { data } = await octokit.issues.listLabelsOnIssue({
      owner,
      repo,
      issue_number: issueNumber,
    });
    return data.map((l) => l.name);
  });
}

export async function addLabel(owner: string, repo: string, issueNumber: number, label: string) {
  return withGitHubRetry(async () => {
    const octokit = getOctokit();
    log.debug({ owner, repo, issueNumber, label }, "Adding label");
    await octokit.issues.addLabels({ owner, repo, issue_number: issueNumber, labels: [label] });
  });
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
  return withGitHubRetry(async () => {
    const octokit = getOctokit();
    log.debug({ owner, repo, issueNumber }, "Adding comment");
    const { data } = await octokit.issues.createComment({
      owner,
      repo,
      issue_number: issueNumber,
      body,
    });
    return data;
  });
}

export async function getPRDiff(owner: string, repo: string, prNumber: number): Promise<string> {
  return withGitHubRetry(async () => {
    const octokit = getOctokit();
    log.debug({ owner, repo, prNumber }, "Fetching PR diff");
    const { data } = await octokit.pulls.get({
      owner,
      repo,
      pull_number: prNumber,
      mediaType: { format: "diff" },
    });
    return data as unknown as string;
  });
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

/** Parse a PR URL into owner, repo, and PR number */
export function parsePRUrl(url: string): { owner: string; repo: string; prNumber: number } {
  const match = url.match(/github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)/);
  if (!match) {
    throw new Error(`Invalid GitHub PR URL: ${url}`);
  }
  return {
    owner: match[1],
    repo: match[2],
    prNumber: parseInt(match[3], 10),
  };
}

/** Get a PR's details */
export async function getPR(owner: string, repo: string, prNumber: number) {
  return withGitHubRetry(async () => {
    const octokit = getOctokit();
    log.debug({ owner, repo, prNumber }, "Fetching PR");
    const { data } = await octokit.pulls.get({ owner, repo, pull_number: prNumber });
    return data;
  });
}
