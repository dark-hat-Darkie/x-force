import { describe, it, expect, vi, beforeEach } from "vitest";
import type { SimpleGit } from "simple-git";
import {
  makeConfig,
  makeCodingResult,
  makeApprovedReview,
  makeRejectedReview,
  makeTestResult,
  makeIssueResponse,
  makePlanningResult,
  makeSecurityScanResult,
  makeMergeResult,
  makeAutoMergeRules,
  makeSecurityReport,
} from "../helpers/mocks.js";

// --- Mock all external dependencies ---

vi.mock("nanoid", () => ({
  nanoid: () => "test-pipe-id",
}));

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...actual,
    rm: vi.fn().mockResolvedValue(undefined),
  };
});

const mockGit = {
  add: vi.fn().mockResolvedValue(undefined),
  status: vi.fn().mockResolvedValue({ staged: ["file.ts"], files: [{ path: "file.ts" }] }),
  commit: vi.fn().mockResolvedValue({ commit: "abc123" }),
  push: vi.fn().mockResolvedValue(undefined),
} as unknown as SimpleGit;

vi.mock("../../src/github/client.js", () => ({
  getIssue: vi.fn(),
  getIssueLabels: vi.fn(),
  addLabel: vi.fn().mockResolvedValue(undefined),
  removeLabel: vi.fn().mockResolvedValue(undefined),
  addComment: vi.fn().mockResolvedValue(undefined),
  getPRDiff: vi.fn(),
  parseIssueUrl: vi.fn((url: string) => {
    const match = url.match(/github\.com\/([^/]+)\/([^/]+)\/issues\/(\d+)/);
    return { owner: match![1], repo: match![2], issueNumber: parseInt(match![3]) };
  }),
}));

vi.mock("../../src/github/branch.js", () => ({
  setupBranch: vi.fn(),
  commitAndPush: vi.fn(),
}));

vi.mock("../../src/github/pr.js", () => ({
  createPullRequest: vi.fn(),
  updatePullRequest: vi.fn().mockResolvedValue(undefined),
  labelPR: vi.fn().mockResolvedValue(undefined),
  commentOnPR: vi.fn().mockResolvedValue(undefined),
  mergePR: vi.fn(),
}));

vi.mock("../../src/agents/coder.js", () => ({
  runCodingAgent: vi.fn(),
}));

vi.mock("../../src/agents/reviewer.js", () => ({
  runReviewerAgent: vi.fn(),
}));

vi.mock("../../src/agents/planner.js", () => ({
  runPlanningAgent: vi.fn(),
}));

vi.mock("../../src/agents/security-scanner.js", () => ({
  runSecurityScanner: vi.fn(),
}));

vi.mock("../../src/testing/test-runner.js", () => ({
  runTests: vi.fn(),
}));

vi.mock("../../src/notifications/sender.js", () => ({
  notify: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../src/tracking/cost-tracker.js", () => ({
  appendRecord: vi.fn().mockResolvedValue(undefined),
  buildRecordFromState: vi.fn().mockReturnValue({}),
}));

// Import after mocking
import { runPipeline } from "../../src/pipeline/orchestrator.js";
import { getIssue, getIssueLabels, addLabel, removeLabel, addComment, getPRDiff } from "../../src/github/client.js";
import { setupBranch, commitAndPush } from "../../src/github/branch.js";
import { createPullRequest, updatePullRequest, labelPR, commentOnPR, mergePR } from "../../src/github/pr.js";
import { runCodingAgent } from "../../src/agents/coder.js";
import { runReviewerAgent } from "../../src/agents/reviewer.js";
import { runPlanningAgent } from "../../src/agents/planner.js";
import { runSecurityScanner } from "../../src/agents/security-scanner.js";
import { runTests } from "../../src/testing/test-runner.js";
import { notify } from "../../src/notifications/sender.js";
import { appendRecord } from "../../src/tracking/cost-tracker.js";

describe("runPipeline - full integration", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    // Default happy-path mocks
    vi.mocked(getIssue).mockResolvedValue(makeIssueResponse() as any);
    vi.mocked(getIssueLabels).mockResolvedValue(["bug", "xforce:ready"]);
    vi.mocked(setupBranch).mockResolvedValue({
      workDir: "/tmp/xforce-repo-test",
      branchName: "xforce/42-add-rate-limiting",
      git: mockGit,
    });
    vi.mocked(commitAndPush).mockResolvedValue("abc123");
    vi.mocked(createPullRequest).mockResolvedValue({
      prNumber: 99,
      prUrl: "https://github.com/org/repo/pull/99",
    });
    vi.mocked(getPRDiff).mockResolvedValue("diff --git a/src/middleware.ts ...");
    vi.mocked(runCodingAgent).mockResolvedValue(makeCodingResult());
    vi.mocked(runTests).mockResolvedValue(makeTestResult());
    vi.mocked(runReviewerAgent).mockResolvedValue(makeApprovedReview());
  });

  it("completes happy-path pipeline: code → test → review → approve", async () => {
    const result = await runPipeline({
      issueUrl: "https://github.com/org/repo/issues/42",
      config: makeConfig(),
    });

    expect(result.status).toBe("awaiting_human");
    expect(result.prNumber).toBe(99);
    expect(result.prUrl).toBe("https://github.com/org/repo/pull/99");
    expect(result.totalCostUsd).toBe(0.25);
    expect(result.branchName).toBe("xforce/42-add-rate-limiting");

    // Verify label flow
    expect(vi.mocked(addLabel)).toHaveBeenCalledWith("org", "repo", 42, "xforce:in-progress");
    expect(vi.mocked(removeLabel)).toHaveBeenCalledWith("org", "repo", 42, "xforce:in-progress");
    expect(vi.mocked(addLabel)).toHaveBeenCalledWith("org", "repo", 42, "xforce:done");

    // Verify PR was created and labeled
    expect(vi.mocked(createPullRequest)).toHaveBeenCalledOnce();
    expect(vi.mocked(labelPR)).toHaveBeenCalledWith("org", "repo", 99, "xforce:done");

    // Verify issue comment posted
    const commentCalls = vi.mocked(addComment).mock.calls;
    const completionComment = commentCalls.find((c) => c[3].includes("pipeline completed"));
    expect(completionComment).toBeDefined();
  });

  it("handles review rejection and retry cycle", async () => {
    // First review rejects, second approves
    vi.mocked(runReviewerAgent)
      .mockResolvedValueOnce(makeRejectedReview())
      .mockResolvedValueOnce(makeApprovedReview());

    vi.mocked(runCodingAgent)
      .mockResolvedValueOnce(makeCodingResult({ costUsd: 0.30 }))
      .mockResolvedValueOnce(makeCodingResult({ costUsd: 0.20 }));

    const result = await runPipeline({
      issueUrl: "https://github.com/org/repo/issues/42",
      config: makeConfig(),
    });

    expect(result.status).toBe("awaiting_human");
    expect(result.reviewCycle).toBe(1);
    expect(result.totalCostUsd).toBeCloseTo(0.50);

    // Coder called twice, reviewer called twice
    expect(vi.mocked(runCodingAgent)).toHaveBeenCalledTimes(2);
    expect(vi.mocked(runReviewerAgent)).toHaveBeenCalledTimes(2);

    // Second coder call should receive the previous review
    expect(vi.mocked(runCodingAgent)).toHaveBeenLastCalledWith(
      expect.objectContaining({
        previousReview: expect.objectContaining({ approved: false }),
      }),
    );

    // PR created once, updated for second cycle
    expect(vi.mocked(createPullRequest)).toHaveBeenCalledOnce();
    expect(vi.mocked(updatePullRequest)).toHaveBeenCalledOnce();
  });

  it("handles test failure and retry", async () => {
    // First test fails, coder fixes, second test passes
    vi.mocked(runTests)
      .mockResolvedValueOnce(makeTestResult({ passed: false, output: "FAIL: assertion error" }))
      .mockResolvedValueOnce(makeTestResult({ passed: true }));

    // First coding call, then fix call
    vi.mocked(runCodingAgent)
      .mockResolvedValueOnce(makeCodingResult({ costUsd: 0.30 }))
      .mockResolvedValueOnce(makeCodingResult({ costUsd: 0.15 }));

    const result = await runPipeline({
      issueUrl: "https://github.com/org/repo/issues/42",
      config: makeConfig(),
    });

    expect(result.status).toBe("awaiting_human");
    expect(result.totalCostUsd).toBeCloseTo(0.45);

    // Coder called twice: initial + fix
    expect(vi.mocked(runCodingAgent)).toHaveBeenCalledTimes(2);
    // Second call has test failures
    expect(vi.mocked(runCodingAgent)).toHaveBeenLastCalledWith(
      expect.objectContaining({
        testFailures: expect.stringContaining("Tests failed"),
      }),
    );
  });

  it("fails when tests still fail after max retries", async () => {
    // All tests fail
    vi.mocked(runTests).mockResolvedValue(makeTestResult({ passed: false, output: "FAIL" }));

    const config = makeConfig();
    config.defaults.maxTestRetries = 1;

    const result = await runPipeline({
      issueUrl: "https://github.com/org/repo/issues/42",
      config,
    });

    expect(result.status).toBe("failed");
    expect(result.error).toContain("Tests still failing after 1 retries");

    // Failed label applied
    expect(vi.mocked(addLabel)).toHaveBeenCalledWith("org", "repo", 42, "xforce:failed");
  });

  it("fails when review not approved after max cycles", async () => {
    // Reviewer always rejects
    vi.mocked(runReviewerAgent).mockResolvedValue(makeRejectedReview());

    const config = makeConfig();
    config.defaults.maxReviewCycles = 1;

    const result = await runPipeline({
      issueUrl: "https://github.com/org/repo/issues/42",
      config,
    });

    expect(result.status).toBe("failed");
    expect(result.error).toContain("Review not approved after 1 cycles");
  });

  it("fails when coding agent makes no changes on first cycle", async () => {
    vi.mocked(commitAndPush).mockResolvedValue("");

    const result = await runPipeline({
      issueUrl: "https://github.com/org/repo/issues/42",
      config: makeConfig(),
    });

    expect(result.status).toBe("failed");
    expect(result.error).toContain("Coding agent made no changes");
  });

  it("accepts owner/repo/issueNumber params instead of URL", async () => {
    const result = await runPipeline({
      repoOwner: "org",
      repoName: "repo",
      issueNumber: 42,
      config: makeConfig(),
    });

    expect(result.status).toBe("awaiting_human");
    expect(vi.mocked(getIssue)).toHaveBeenCalledWith("org", "repo", 42);
  });

  it("throws when neither issueUrl nor repo params provided", async () => {
    await expect(
      runPipeline({ config: makeConfig() }),
    ).rejects.toThrow("Either issueUrl or (repoOwner + repoName + issueNumber) is required");
  });

  it("accumulates costs across multiple agent calls", async () => {
    vi.mocked(runReviewerAgent)
      .mockResolvedValueOnce(makeRejectedReview())
      .mockResolvedValueOnce(makeApprovedReview());

    vi.mocked(runTests)
      .mockResolvedValueOnce(makeTestResult({ passed: false, output: "FAIL" }))
      .mockResolvedValueOnce(makeTestResult({ passed: true }))
      .mockResolvedValueOnce(makeTestResult({ passed: true }));

    vi.mocked(runCodingAgent)
      .mockResolvedValueOnce(makeCodingResult({ costUsd: 0.30 })) // cycle 1 code
      .mockResolvedValueOnce(makeCodingResult({ costUsd: 0.10 })) // cycle 1 test fix
      .mockResolvedValueOnce(makeCodingResult({ costUsd: 0.20 })); // cycle 2 code

    const result = await runPipeline({
      issueUrl: "https://github.com/org/repo/issues/42",
      config: makeConfig(),
    });

    expect(result.status).toBe("awaiting_human");
    expect(result.totalCostUsd).toBeCloseTo(0.60);
  });

  it("posts review comments on PR", async () => {
    const result = await runPipeline({
      issueUrl: "https://github.com/org/repo/issues/42",
      config: makeConfig(),
    });

    expect(result.status).toBe("awaiting_human");
    expect(vi.mocked(commentOnPR)).toHaveBeenCalledWith(
      "org", "repo", 99,
      expect.stringContaining("X-Force AI Review"),
    );
  });

  it("persists cost tracking record on success", async () => {
    const result = await runPipeline({
      issueUrl: "https://github.com/org/repo/issues/42",
      config: makeConfig(),
    });

    expect(result.status).toBe("awaiting_human");
    expect(vi.mocked(appendRecord)).toHaveBeenCalledOnce();
  });

  it("persists cost tracking record on failure", async () => {
    vi.mocked(commitAndPush).mockResolvedValue("");

    const result = await runPipeline({
      issueUrl: "https://github.com/org/repo/issues/42",
      config: makeConfig(),
    });

    expect(result.status).toBe("failed");
    expect(vi.mocked(appendRecord)).toHaveBeenCalledOnce();
  });
});

describe("runPipeline - planning", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    vi.mocked(getIssue).mockResolvedValue(makeIssueResponse() as any);
    vi.mocked(getIssueLabels).mockResolvedValue(["bug", "xforce:ready"]);
    vi.mocked(setupBranch).mockResolvedValue({
      workDir: "/tmp/xforce-repo-test",
      branchName: "xforce/42-add-rate-limiting",
      git: mockGit,
    });
    vi.mocked(commitAndPush).mockResolvedValue("abc123");
    vi.mocked(createPullRequest).mockResolvedValue({
      prNumber: 99,
      prUrl: "https://github.com/org/repo/pull/99",
    });
    vi.mocked(getPRDiff).mockResolvedValue("diff --git a/src/middleware.ts ...");
    vi.mocked(runCodingAgent).mockResolvedValue(makeCodingResult());
    vi.mocked(runTests).mockResolvedValue(makeTestResult());
    vi.mocked(runReviewerAgent).mockResolvedValue(makeApprovedReview());
    vi.mocked(runPlanningAgent).mockResolvedValue(makePlanningResult());
  });

  it("runs planning step when enablePlanning is true", async () => {
    const config = makeConfig();
    config.defaults.enablePlanning = true;

    const result = await runPipeline({
      issueUrl: "https://github.com/org/repo/issues/42",
      config,
    });

    expect(result.status).toBe("awaiting_human");
    expect(vi.mocked(runPlanningAgent)).toHaveBeenCalledOnce();
    expect(result.plan).toBeDefined();
    expect(result.plan!.approach).toContain("rate limiting");

    // Planning cost is accumulated
    expect(result.totalCostUsd).toBeCloseTo(0.35); // 0.10 (planner) + 0.25 (coder)

    // Plan posted as issue comment
    expect(vi.mocked(addComment)).toHaveBeenCalledWith(
      "org", "repo", 42,
      expect.stringContaining("Implementation Plan"),
    );

    // Plan passed to coder on first cycle
    expect(vi.mocked(runCodingAgent)).toHaveBeenCalledWith(
      expect.objectContaining({
        plan: expect.objectContaining({ approach: expect.any(String) }),
      }),
    );
  });

  it("skips planning when enablePlanning is false", async () => {
    const config = makeConfig();
    config.defaults.enablePlanning = false;

    const result = await runPipeline({
      issueUrl: "https://github.com/org/repo/issues/42",
      config,
    });

    expect(result.status).toBe("awaiting_human");
    expect(vi.mocked(runPlanningAgent)).not.toHaveBeenCalled();
    expect(result.plan).toBeUndefined();
  });

  it("does not pass plan to coder on retry cycles", async () => {
    const config = makeConfig();
    config.defaults.enablePlanning = true;

    // First review rejects, second approves
    vi.mocked(runReviewerAgent)
      .mockResolvedValueOnce(makeRejectedReview())
      .mockResolvedValueOnce(makeApprovedReview());

    vi.mocked(runCodingAgent)
      .mockResolvedValueOnce(makeCodingResult())
      .mockResolvedValueOnce(makeCodingResult());

    await runPipeline({
      issueUrl: "https://github.com/org/repo/issues/42",
      config,
    });

    // Second coder call should NOT have plan
    const secondCall = vi.mocked(runCodingAgent).mock.calls[1][0];
    expect(secondCall.plan).toBeUndefined();
  });
});

describe("runPipeline - security scanner", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    vi.mocked(getIssue).mockResolvedValue(makeIssueResponse() as any);
    vi.mocked(getIssueLabels).mockResolvedValue(["bug", "xforce:ready"]);
    vi.mocked(setupBranch).mockResolvedValue({
      workDir: "/tmp/xforce-repo-test",
      branchName: "xforce/42-add-rate-limiting",
      git: mockGit,
    });
    vi.mocked(commitAndPush).mockResolvedValue("abc123");
    vi.mocked(createPullRequest).mockResolvedValue({
      prNumber: 99,
      prUrl: "https://github.com/org/repo/pull/99",
    });
    vi.mocked(getPRDiff).mockResolvedValue("diff --git a/src/middleware.ts ...");
    vi.mocked(runCodingAgent).mockResolvedValue(makeCodingResult());
    vi.mocked(runTests).mockResolvedValue(makeTestResult());
    vi.mocked(runReviewerAgent).mockResolvedValue(makeApprovedReview());
    vi.mocked(runSecurityScanner).mockResolvedValue(makeSecurityScanResult());
  });

  it("runs security scanner in parallel with reviewer when enabled", async () => {
    const config = makeConfig();
    config.defaults.enableSecurityScan = true;

    const result = await runPipeline({
      issueUrl: "https://github.com/org/repo/issues/42",
      config,
    });

    expect(result.status).toBe("awaiting_human");
    expect(vi.mocked(runSecurityScanner)).toHaveBeenCalledOnce();

    // Security cost accumulated
    expect(result.totalCostUsd).toBeCloseTo(0.30); // 0.25 (coder) + 0.05 (scanner)
  });

  it("skips security scanner when enableSecurityScan is false", async () => {
    const config = makeConfig();
    config.defaults.enableSecurityScan = false;

    await runPipeline({
      issueUrl: "https://github.com/org/repo/issues/42",
      config,
    });

    expect(vi.mocked(runSecurityScanner)).not.toHaveBeenCalled();
  });

  it("posts security comment on PR when findings exist", async () => {
    const config = makeConfig();
    config.defaults.enableSecurityScan = true;

    vi.mocked(runSecurityScanner).mockResolvedValue(
      makeSecurityScanResult({
        report: makeSecurityReport({
          riskLevel: "medium",
          findings: [
            {
              severity: "medium",
              category: "config",
              file: "config.ts",
              description: "Verbose error messages",
              recommendation: "Sanitize output",
            },
          ],
        }),
      }),
    );

    await runPipeline({
      issueUrl: "https://github.com/org/repo/issues/42",
      config,
    });

    expect(vi.mocked(commentOnPR)).toHaveBeenCalledWith(
      "org", "repo", 99,
      expect.stringContaining("Security Scan"),
    );
  });

  it("does not post security comment when no findings", async () => {
    const config = makeConfig();
    config.defaults.enableSecurityScan = true;

    vi.mocked(runSecurityScanner).mockResolvedValue(
      makeSecurityScanResult({
        report: makeSecurityReport({ findings: [] }),
      }),
    );

    await runPipeline({
      issueUrl: "https://github.com/org/repo/issues/42",
      config,
    });

    // commentOnPR called for review comment, but NOT for security
    const securityComments = vi.mocked(commentOnPR).mock.calls.filter(
      (c) => c[3].includes("Security Scan"),
    );
    expect(securityComments).toHaveLength(0);
  });
});

describe("runPipeline - auto-merge", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    vi.mocked(getIssue).mockResolvedValue(makeIssueResponse() as any);
    vi.mocked(getIssueLabels).mockResolvedValue(["bug", "xforce:ready"]);
    vi.mocked(setupBranch).mockResolvedValue({
      workDir: "/tmp/xforce-repo-test",
      branchName: "xforce/42-add-rate-limiting",
      git: mockGit,
    });
    vi.mocked(commitAndPush).mockResolvedValue("abc123");
    vi.mocked(createPullRequest).mockResolvedValue({
      prNumber: 99,
      prUrl: "https://github.com/org/repo/pull/99",
    });
    vi.mocked(getPRDiff).mockResolvedValue("diff --git a/src/middleware.ts ...");
    vi.mocked(runCodingAgent).mockResolvedValue(makeCodingResult());
    vi.mocked(runTests).mockResolvedValue(makeTestResult());
    vi.mocked(runReviewerAgent).mockResolvedValue(makeApprovedReview());
    vi.mocked(mergePR).mockResolvedValue(makeMergeResult());
  });

  it("auto-merges eligible bugfix PR", async () => {
    const config = makeConfig({
      repos: [{
        owner: "org",
        name: "repo",
        defaultBranch: "main",
        testCommand: "npm test",
        autoMerge: true,
        autoMergeRules: makeAutoMergeRules(),
      }],
    });

    // Issue parsed as bugfix/small
    vi.mocked(getIssue).mockResolvedValue({
      ...makeIssueResponse(),
      title: "Fix login bug",
      body: `## Context\nFix the login bug\n\n## Acceptance Criteria\n- Login works\n\n## Affected Files\n- src/auth.ts\n\n## Edge Cases\n- None`,
    } as any);
    vi.mocked(getIssueLabels).mockResolvedValue(["bug", "xforce:ready", "bugfix", "size:s"]);

    const result = await runPipeline({
      issueUrl: "https://github.com/org/repo/issues/42",
      config,
    });

    expect(result.status).toBe("completed");
    expect(vi.mocked(mergePR)).toHaveBeenCalledWith(
      expect.objectContaining({
        owner: "org",
        repo: "repo",
        prNumber: 99,
        strategy: "squash",
      }),
    );

    // Auto-merge comment posted on issue
    const commentCalls = vi.mocked(addComment).mock.calls;
    const mergeComment = commentCalls.find((c) => c[3].includes("auto-merged"));
    expect(mergeComment).toBeDefined();
  });

  it("falls back to awaiting_human when merge fails", async () => {
    const config = makeConfig({
      repos: [{
        owner: "org",
        name: "repo",
        defaultBranch: "main",
        testCommand: "npm test",
        autoMerge: true,
        autoMergeRules: makeAutoMergeRules(),
      }],
    });

    vi.mocked(getIssueLabels).mockResolvedValue(["bug", "xforce:ready", "bugfix", "size:s"]);
    vi.mocked(mergePR).mockResolvedValue(makeMergeResult({ merged: false, error: "Branch protection rule", sha: undefined }));

    const result = await runPipeline({
      issueUrl: "https://github.com/org/repo/issues/42",
      config,
    });

    expect(result.status).toBe("awaiting_human");
    expect(vi.mocked(commentOnPR)).toHaveBeenCalledWith(
      "org", "repo", 99,
      expect.stringContaining("Auto-merge failed"),
    );
  });

  it("skips auto-merge when autoMerge is disabled", async () => {
    const config = makeConfig(); // autoMerge: false by default

    const result = await runPipeline({
      issueUrl: "https://github.com/org/repo/issues/42",
      config,
    });

    expect(result.status).toBe("awaiting_human");
    expect(vi.mocked(mergePR)).not.toHaveBeenCalled();
  });

  it("skips auto-merge when task type not in allowed list", async () => {
    const config = makeConfig({
      repos: [{
        owner: "org",
        name: "repo",
        defaultBranch: "main",
        testCommand: "npm test",
        autoMerge: true,
        autoMergeRules: makeAutoMergeRules({ types: ["docs"] }), // only docs allowed
      }],
    });

    // Default issue is type "feature" which won't be in allowed list
    const result = await runPipeline({
      issueUrl: "https://github.com/org/repo/issues/42",
      config,
    });

    expect(result.status).toBe("awaiting_human");
    expect(vi.mocked(mergePR)).not.toHaveBeenCalled();
  });
});

describe("runPipeline - full flow with all features", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    vi.mocked(getIssue).mockResolvedValue(makeIssueResponse() as any);
    vi.mocked(getIssueLabels).mockResolvedValue(["bug", "xforce:ready", "bugfix", "size:s"]);
    vi.mocked(setupBranch).mockResolvedValue({
      workDir: "/tmp/xforce-repo-test",
      branchName: "xforce/42-add-rate-limiting",
      git: mockGit,
    });
    vi.mocked(commitAndPush).mockResolvedValue("abc123");
    vi.mocked(createPullRequest).mockResolvedValue({
      prNumber: 99,
      prUrl: "https://github.com/org/repo/pull/99",
    });
    vi.mocked(getPRDiff).mockResolvedValue("diff --git a/src/middleware.ts ...");
    vi.mocked(runCodingAgent).mockResolvedValue(makeCodingResult());
    vi.mocked(runTests).mockResolvedValue(makeTestResult());
    vi.mocked(runReviewerAgent).mockResolvedValue(makeApprovedReview());
    vi.mocked(runPlanningAgent).mockResolvedValue(makePlanningResult());
    vi.mocked(runSecurityScanner).mockResolvedValue(makeSecurityScanResult());
    vi.mocked(mergePR).mockResolvedValue(makeMergeResult());
  });

  it("plan → code → test → review + security scan → auto-merge", async () => {
    const config = makeConfig({
      defaults: {
        model: "claude-sonnet-4-5-20250929",
        reviewerModel: "claude-sonnet-4-5-20250929",
        plannerModel: "claude-sonnet-4-5-20250929",
        maxTurns: 25,
        maxReviewCycles: 3,
        maxTestRetries: 2,
        timeoutMinutes: 30,
        budgetPerTaskUsd: 5,
        branchPrefix: "xforce",
        labels: {
          ready: "xforce:ready",
          inProgress: "xforce:in-progress",
          done: "xforce:done",
          failed: "xforce:failed",
        },
        allowedTools: ["Read", "Write", "Edit", "Bash"],
        enablePlanning: true,
        enableSecurityScan: true,
      },
      repos: [{
        owner: "org",
        name: "repo",
        defaultBranch: "main",
        testCommand: "npm test",
        autoMerge: true,
        autoMergeRules: makeAutoMergeRules(),
      }],
    });

    const result = await runPipeline({
      issueUrl: "https://github.com/org/repo/issues/42",
      config,
    });

    // Pipeline completed via auto-merge
    expect(result.status).toBe("completed");

    // All agents were called
    expect(vi.mocked(runPlanningAgent)).toHaveBeenCalledOnce();
    expect(vi.mocked(runCodingAgent)).toHaveBeenCalledOnce();
    expect(vi.mocked(runTests)).toHaveBeenCalledOnce();
    expect(vi.mocked(runReviewerAgent)).toHaveBeenCalledOnce();
    expect(vi.mocked(runSecurityScanner)).toHaveBeenCalledOnce();
    expect(vi.mocked(mergePR)).toHaveBeenCalledOnce();

    // Plan stored in state
    expect(result.plan).toBeDefined();

    // Total cost includes planner + coder + security scanner
    // 0.10 (planner) + 0.25 (coder) + 0.05 (scanner) = 0.40
    expect(result.totalCostUsd).toBeCloseTo(0.40);

    // Cost record persisted
    expect(vi.mocked(appendRecord)).toHaveBeenCalledOnce();

    // Notifications sent
    expect(vi.mocked(notify)).toHaveBeenCalled();

    // Pipeline log includes all state transitions
    const statuses = result.logs.map((l) => l.status);
    expect(statuses).toContain("planning");
    expect(statuses).toContain("coding");
    expect(statuses).toContain("running_tests");
    expect(statuses).toContain("reviewing");
    expect(statuses).toContain("merging");
    expect(statuses).toContain("completed");
  });

  it("full flow with review rejection, test failure, and eventual merge", async () => {
    const config = makeConfig({
      defaults: {
        model: "claude-sonnet-4-5-20250929",
        reviewerModel: "claude-sonnet-4-5-20250929",
        plannerModel: "claude-sonnet-4-5-20250929",
        maxTurns: 25,
        maxReviewCycles: 3,
        maxTestRetries: 2,
        timeoutMinutes: 30,
        budgetPerTaskUsd: 5,
        branchPrefix: "xforce",
        labels: {
          ready: "xforce:ready",
          inProgress: "xforce:in-progress",
          done: "xforce:done",
          failed: "xforce:failed",
        },
        allowedTools: ["Read", "Write", "Edit", "Bash"],
        enablePlanning: true,
        enableSecurityScan: true,
      },
      repos: [{
        owner: "org",
        name: "repo",
        defaultBranch: "main",
        testCommand: "npm test",
        autoMerge: true,
        autoMergeRules: makeAutoMergeRules(),
      }],
    });

    // Cycle 1: code → test fails → fix → test passes → review rejects
    // Cycle 2: code → test passes → review approves → auto-merge
    vi.mocked(runCodingAgent)
      .mockResolvedValueOnce(makeCodingResult({ costUsd: 0.30 }))  // cycle 1 code
      .mockResolvedValueOnce(makeCodingResult({ costUsd: 0.10 }))  // cycle 1 test fix
      .mockResolvedValueOnce(makeCodingResult({ costUsd: 0.20 })); // cycle 2 code

    vi.mocked(runTests)
      .mockResolvedValueOnce(makeTestResult({ passed: false, output: "FAIL: assertion error" }))
      .mockResolvedValueOnce(makeTestResult({ passed: true }))
      .mockResolvedValueOnce(makeTestResult({ passed: true }));

    vi.mocked(runReviewerAgent)
      .mockResolvedValueOnce(makeRejectedReview())
      .mockResolvedValueOnce(makeApprovedReview());

    vi.mocked(runSecurityScanner)
      .mockResolvedValueOnce(makeSecurityScanResult({ costUsd: 0.03 }))
      .mockResolvedValueOnce(makeSecurityScanResult({ costUsd: 0.04 }));

    const result = await runPipeline({
      issueUrl: "https://github.com/org/repo/issues/42",
      config,
    });

    expect(result.status).toBe("completed");
    expect(result.reviewCycle).toBe(1);

    // Cost: 0.10 (planner) + 0.30 + 0.10 + 0.20 (coder) + 0.03 + 0.04 (scanner) = 0.77
    expect(result.totalCostUsd).toBeCloseTo(0.77);

    // Coder called 3 times, reviewer 2 times, scanner 2 times
    expect(vi.mocked(runCodingAgent)).toHaveBeenCalledTimes(3);
    expect(vi.mocked(runReviewerAgent)).toHaveBeenCalledTimes(2);
    expect(vi.mocked(runSecurityScanner)).toHaveBeenCalledTimes(2);

    // PR created once, updated once
    expect(vi.mocked(createPullRequest)).toHaveBeenCalledOnce();
    expect(vi.mocked(updatePullRequest)).toHaveBeenCalledOnce();

    // Auto-merged at the end
    expect(vi.mocked(mergePR)).toHaveBeenCalledOnce();
  });
});
