import { nanoid } from "nanoid";
import { rm } from "node:fs/promises";
import { createChildLogger } from "../core/logger.js";
import { resolveRepoConfig } from "../core/config.js";
import { PipelineError } from "../core/errors.js";
import { validateTransition } from "./state-machine.js";
import { formatReviewFeedback, formatTestFeedback } from "./feedback-loop.js";
import { getIssue, getIssueLabels, addLabel, removeLabel, addComment, parseIssueUrl, getPRDiff } from "../github/client.js";
import { parseIssueBody } from "../github/issue-parser.js";
import { setupBranch, commitAndPush } from "../github/branch.js";
import { createPullRequest, updatePullRequest, labelPR, commentOnPR } from "../github/pr.js";
import { runCodingAgent } from "../agents/coder.js";
import { runReviewerAgent } from "../agents/reviewer.js";
import { runTests } from "../testing/test-runner.js";
import type {
  XForceConfig,
  PipelineState,
  PipelineStatus,
  TaskSpec,
  ReviewResult,
  ResolvedRepoConfig,
} from "../core/types.js";
import type { SimpleGit } from "simple-git";

const log = createChildLogger("orchestrator");

function transition(state: PipelineState, to: PipelineStatus, message: string): void {
  validateTransition(state.status, to);
  state.status = to;
  state.logs.push({ timestamp: new Date(), status: to, message });
  log.info({ status: to }, message);
}

export interface RunPipelineParams {
  issueUrl?: string;
  repoOwner?: string;
  repoName?: string;
  issueNumber?: number;
  config: XForceConfig;
}

export async function runPipeline(params: RunPipelineParams): Promise<PipelineState> {
  const { config } = params;
  let owner: string;
  let repo: string;
  let issueNumber: number;

  if (params.issueUrl) {
    const parsed = parseIssueUrl(params.issueUrl);
    owner = parsed.owner;
    repo = parsed.repo;
    issueNumber = parsed.issueNumber;
  } else if (params.repoOwner && params.repoName && params.issueNumber) {
    owner = params.repoOwner;
    repo = params.repoName;
    issueNumber = params.issueNumber;
  } else {
    throw new PipelineError("Either issueUrl or (repoOwner + repoName + issueNumber) is required");
  }

  const repoConfig = resolveRepoConfig(config, owner, repo);
  const state: PipelineState = {
    id: nanoid(12),
    taskSpec: null as unknown as TaskSpec,
    status: "parsing_issue",
    branchName: "",
    reviewCycle: 0,
    testRetry: 0,
    totalCostUsd: 0,
    logs: [{ timestamp: new Date(), status: "parsing_issue", message: "Pipeline started" }],
    startedAt: new Date(),
  };

  let workDir: string | null = null;

  try {
    // Mark issue as in-progress
    await addLabel(owner, repo, issueNumber, repoConfig.labels.inProgress);

    // 1. Parse issue
    log.info({ owner, repo, issueNumber }, "Fetching and parsing issue");
    const issue = await getIssue(owner, repo, issueNumber);
    const labels = await getIssueLabels(owner, repo, issueNumber);

    const taskSpec = parseIssueBody({
      title: issue.title,
      body: issue.body ?? "",
      labels,
      issueNumber,
      issueUrl: issue.html_url,
      repoOwner: owner,
      repoName: repo,
    });
    state.taskSpec = taskSpec;

    // 2. Clone and create branch
    transition(state, "creating_branch", "Setting up repository and branch");
    const { workDir: wd, branchName, git } = await setupBranch({
      owner,
      repo: repo,
      defaultBranch: repoConfig.defaultBranch,
      issueNumber,
      issueTitle: taskSpec.title,
      branchPrefix: repoConfig.branchPrefix,
    });
    workDir = wd;
    state.branchName = branchName;

    // 3. Run the code-review-test loop
    await codeReviewLoop(state, taskSpec, repoConfig, git, workDir, owner, repo);

    // Clean up labels
    await removeLabel(owner, repo, issueNumber, repoConfig.labels.inProgress);
    await addLabel(owner, repo, issueNumber, repoConfig.labels.done);

    // Comment on issue with summary
    await addComment(
      owner,
      repo,
      issueNumber,
      `X-Force pipeline completed.\n\n- **PR**: ${state.prUrl}\n- **Cost**: $${state.totalCostUsd.toFixed(4)}\n- **Review cycles**: ${state.reviewCycle}`,
    );

    state.completedAt = new Date();
    transition(state, "awaiting_human", "PR ready for human review");
    return state;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    state.status = "failed";
    state.error = message;
    state.completedAt = new Date();
    log.error({ error: message }, "Pipeline failed");

    // Update labels on failure
    try {
      await removeLabel(owner, repo, issueNumber, repoConfig.labels.inProgress);
      await addLabel(owner, repo, issueNumber, repoConfig.labels.failed);
      await addComment(
        owner,
        repo,
        issueNumber,
        `X-Force pipeline failed.\n\n**Error**: ${message}\n**Cost**: $${state.totalCostUsd.toFixed(4)}`,
      );
    } catch {
      log.warn("Failed to update issue labels/comments after pipeline failure");
    }

    return state;
  } finally {
    // Clean up temp directory
    if (workDir) {
      try {
        await rm(workDir, { recursive: true, force: true });
      } catch {
        log.warn({ workDir }, "Failed to clean up working directory");
      }
    }
  }
}

async function codeReviewLoop(
  state: PipelineState,
  taskSpec: TaskSpec,
  repoConfig: ResolvedRepoConfig,
  git: SimpleGit,
  workDir: string,
  owner: string,
  repo: string,
): Promise<void> {
  let previousReview: ReviewResult | undefined;
  let sessionId: string | undefined;

  for (let cycle = 0; cycle <= repoConfig.maxReviewCycles; cycle++) {
    state.reviewCycle = cycle;

    // === CODING STEP ===
    transition(state, "coding", `Coding (cycle ${cycle + 1})`);
    const codingResult = await runCodingAgent({
      taskSpec,
      repoConfig,
      workingDir: workDir,
      previousReview,
      sessionId,
    });
    state.totalCostUsd += codingResult.costUsd;
    sessionId = codingResult.sessionId;

    // Commit and push
    const sha = await commitAndPush({
      git,
      branchName: state.branchName,
      message: `feat: ${taskSpec.title} (x-force cycle ${cycle + 1})`,
    });

    if (!sha && cycle === 0) {
      throw new PipelineError("Coding agent made no changes");
    }

    // === TEST STEP ===
    transition(state, "running_tests", "Running tests");
    let testsPassed = false;

    for (let testRetry = 0; testRetry <= repoConfig.maxTestRetries; testRetry++) {
      state.testRetry = testRetry;
      const testResult = await runTests({
        workingDir: workDir,
        testCommand: repoConfig.testCommand,
      });

      if (testResult.passed) {
        testsPassed = true;
        break;
      }

      if (testRetry < repoConfig.maxTestRetries) {
        log.info({ retry: testRetry + 1 }, "Tests failed, feeding errors back to coder");
        transition(state, "coding", `Fixing test failures (retry ${testRetry + 1})`);

        const fixResult = await runCodingAgent({
          taskSpec,
          repoConfig,
          workingDir: workDir,
          testFailures: formatTestFeedback(testResult.output),
          sessionId,
        });
        state.totalCostUsd += fixResult.costUsd;
        sessionId = fixResult.sessionId;

        await commitAndPush({
          git,
          branchName: state.branchName,
          message: `fix: address test failures (x-force retry ${testRetry + 1})`,
        });

        // Transition back to running_tests for next iteration
        transition(state, "running_tests", `Re-running tests (retry ${testRetry + 1})`);
      }
    }

    if (!testsPassed) {
      throw new PipelineError(
        `Tests still failing after ${repoConfig.maxTestRetries} retries`,
      );
    }

    // === PR STEP ===
    if (!state.prNumber) {
      const { prNumber, prUrl } = await createPullRequest({
        owner,
        repo,
        branchName: state.branchName,
        defaultBranch: repoConfig.defaultBranch,
        taskSpec,
        pipeline: state,
      });
      state.prNumber = prNumber;
      state.prUrl = prUrl;
    } else {
      await updatePullRequest({
        owner,
        repo,
        prNumber: state.prNumber,
        taskSpec,
        pipeline: state,
      });
    }

    // === REVIEW STEP ===
    transition(state, "reviewing", `Reviewing (cycle ${cycle + 1})`);
    const diff = await getPRDiff(owner, repo, state.prNumber);

    const review = await runReviewerAgent({
      taskSpec,
      diff,
      repoConfig,
      reviewCycle: cycle,
    });

    // Post review comment on PR
    await commentOnPR(
      owner,
      repo,
      state.prNumber,
      formatReviewComment(review, cycle),
    );

    if (review.approved) {
      log.info("Review approved");
      await labelPR(owner, repo, state.prNumber, repoConfig.labels.done);
      return;
    }

    // Not approved - prepare for next cycle
    if (cycle < repoConfig.maxReviewCycles) {
      previousReview = review;
      transition(state, "addressing_review", `Addressing review feedback (cycle ${cycle + 1})`);
    }
  }

  throw new PipelineError(
    `Review not approved after ${repoConfig.maxReviewCycles} cycles`,
  );
}

function formatReviewComment(review: ReviewResult, cycle: number): string {
  const status = review.approved ? "APPROVED" : "CHANGES REQUESTED";
  const emoji = review.approved ? "approved" : "requesting changes";

  const issueTable =
    review.issues.length > 0
      ? `### Issues Found\n| Severity | File | Description |\n|----------|------|-------------|\n${review.issues.map((i) => `| ${i.severity} | \`${i.file}${i.line ? ":" + i.line : ""}\` | ${i.description} |`).join("\n")}\n`
      : "";

  return `## X-Force AI Review (Cycle ${cycle + 1}) - ${status}

### Summary
${review.summary}

${issueTable}
### Spec Adherence
**Met**: ${review.specAdherence.met.join(", ") || "None yet"}
**Unmet**: ${review.specAdherence.unmet.join(", ") || "All met"}

${review.securityConcerns.length > 0 ? `### Security Concerns\n${review.securityConcerns.map((c) => `- ${c}`).join("\n")}` : ""}

---
*Automated review by X-Force (${emoji})*`;
}
