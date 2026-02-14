import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock the Agent SDK
const mockAsyncIterator = vi.fn();
vi.mock("@anthropic-ai/claude-agent-sdk", () => ({
  query: vi.fn(() => ({
    [Symbol.asyncIterator]: () => mockAsyncIterator(),
  })),
}));

import { runReviewerAgent } from "../../src/agents/reviewer.js";
import { query } from "@anthropic-ai/claude-agent-sdk";
import type { TaskSpec, ResolvedRepoConfig } from "../../src/core/types.js";

const mockedQuery = vi.mocked(query);

function makeTaskSpec(overrides: Partial<TaskSpec> = {}): TaskSpec {
  return {
    title: "Add rate limiting",
    context: "Add rate limiting to the API endpoints",
    acceptanceCriteria: ["Rate limit of 100 req/min", "Return 429 on limit"],
    affectedFiles: ["src/middleware.ts"],
    edgeCases: ["Concurrent requests"],
    priority: "high",
    type: "feature",
    size: "m",
    issueNumber: 42,
    issueUrl: "https://github.com/org/repo/issues/42",
    repoOwner: "org",
    repoName: "repo",
    ...overrides,
  };
}

function makeRepoConfig(overrides: Partial<ResolvedRepoConfig> = {}): ResolvedRepoConfig {
  return {
    owner: "org",
    name: "repo",
    defaultBranch: "main",
    testCommand: "npm test",
    model: "claude-sonnet-4-5-20250929",
    reviewerModel: "claude-sonnet-4-5-20250929",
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
    autoMerge: false,
    allowedTools: ["Read", "Write", "Edit", "Bash"],
    ...overrides,
  };
}

function makeSuccessResult(review: Record<string, unknown>) {
  return {
    type: "result" as const,
    subtype: "success" as const,
    result: JSON.stringify(review),
    structured_output: review,
    total_cost_usd: 0.01,
    num_turns: 1,
    session_id: "sess-123",
    duration_ms: 5000,
    duration_api_ms: 4000,
    is_error: false,
    usage: { input_tokens: 1000, output_tokens: 500, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
  };
}

function setupMockIterator(messages: any[]) {
  let index = 0;
  mockAsyncIterator.mockReturnValue({
    next: () => {
      if (index < messages.length) {
        return Promise.resolve({ value: messages[index++], done: false });
      }
      return Promise.resolve({ value: undefined, done: true });
    },
  });
}

describe("runReviewerAgent", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns approved review when reviewer approves", async () => {
    const reviewData = {
      approved: true,
      summary: "Code looks good. All criteria met.",
      issues: [],
      securityConcerns: [],
      specAdherence: { met: ["Rate limiting implemented"], unmet: [] },
    };

    setupMockIterator([makeSuccessResult(reviewData)]);

    const result = await runReviewerAgent({
      taskSpec: makeTaskSpec(),
      diff: "diff --git a/src/middleware.ts ...",
      repoConfig: makeRepoConfig(),
      reviewCycle: 0,
    });

    expect(result.approved).toBe(true);
    expect(result.summary).toBe("Code looks good. All criteria met.");
    expect(result.issues).toHaveLength(0);
  });

  it("returns rejected review with issues", async () => {
    const reviewData = {
      approved: false,
      summary: "Several issues found.",
      issues: [
        {
          severity: "critical",
          file: "src/middleware.ts",
          line: 15,
          description: "Rate limit not enforced",
          suggestedFix: "Add middleware check",
        },
        {
          severity: "minor",
          file: "src/types.ts",
          line: null,
          description: "Missing type export",
          suggestedFix: null,
        },
      ],
      securityConcerns: ["No IP-based limiting"],
      specAdherence: {
        met: ["Basic structure"],
        unmet: ["429 response not implemented"],
      },
    };

    setupMockIterator([makeSuccessResult(reviewData)]);

    const result = await runReviewerAgent({
      taskSpec: makeTaskSpec(),
      diff: "diff --git ...",
      repoConfig: makeRepoConfig(),
      reviewCycle: 1,
    });

    expect(result.approved).toBe(false);
    expect(result.issues).toHaveLength(2);
    expect(result.issues[0].severity).toBe("critical");
    expect(result.issues[0].line).toBe(15);
    expect(result.issues[1].line).toBeUndefined(); // null mapped to undefined
    expect(result.issues[1].suggestedFix).toBeUndefined(); // null mapped to undefined
    expect(result.securityConcerns).toContain("No IP-based limiting");
    expect(result.specAdherence.unmet).toContain("429 response not implemented");
  });

  it("passes correct options to Agent SDK", async () => {
    const reviewData = {
      approved: true,
      summary: "OK",
      issues: [],
      securityConcerns: [],
      specAdherence: { met: [], unmet: [] },
    };

    setupMockIterator([makeSuccessResult(reviewData)]);

    await runReviewerAgent({
      taskSpec: makeTaskSpec(),
      diff: "some diff",
      repoConfig: makeRepoConfig({ reviewerModel: "claude-opus-4-6" }),
      reviewCycle: 0,
    });

    expect(mockedQuery).toHaveBeenCalledWith(
      expect.objectContaining({
        options: expect.objectContaining({
          model: "claude-opus-4-6",
          maxTurns: 5,
          tools: [],
          permissionMode: "bypassPermissions",
          allowDangerouslySkipPermissions: true,
        }),
      }),
    );
  });

  it("throws when no result message received", async () => {
    setupMockIterator([]); // No messages at all

    await expect(
      runReviewerAgent({
        taskSpec: makeTaskSpec(),
        diff: "diff",
        repoConfig: makeRepoConfig(),
        reviewCycle: 0,
      }),
    ).rejects.toThrow("No result message received from reviewer agent");
  });

  it("throws on non-success/non-max-turns error", async () => {
    const errorResult = {
      type: "result" as const,
      subtype: "error_during_execution" as const,
      errors: ["Something went wrong"],
      total_cost_usd: 0.01,
      num_turns: 1,
      session_id: "sess-err",
      duration_ms: 1000,
      duration_api_ms: 800,
      is_error: true,
      usage: { input_tokens: 100, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
    };

    setupMockIterator([errorResult]);

    await expect(
      runReviewerAgent({
        taskSpec: makeTaskSpec(),
        diff: "diff",
        repoConfig: makeRepoConfig(),
        reviewCycle: 0,
      }),
    ).rejects.toThrow("Reviewer agent failed (error_during_execution)");
  });

  it("falls back to text parsing when structured_output is absent", async () => {
    const reviewData = {
      approved: true,
      summary: "Parsed from text.",
      issues: [],
      securityConcerns: [],
      specAdherence: { met: [], unmet: [] },
    };

    const result = {
      type: "result" as const,
      subtype: "success" as const,
      result: JSON.stringify(reviewData),
      // No structured_output
      total_cost_usd: 0.01,
      num_turns: 1,
      session_id: "sess-text",
      duration_ms: 5000,
      duration_api_ms: 4000,
      is_error: false,
      usage: { input_tokens: 1000, output_tokens: 500, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
    };

    setupMockIterator([result]);

    const review = await runReviewerAgent({
      taskSpec: makeTaskSpec(),
      diff: "diff",
      repoConfig: makeRepoConfig(),
      reviewCycle: 0,
    });

    expect(review.approved).toBe(true);
    expect(review.summary).toBe("Parsed from text.");
  });

  it("throws on invalid JSON in text response", async () => {
    const result = {
      type: "result" as const,
      subtype: "success" as const,
      result: "This is not JSON at all",
      total_cost_usd: 0.01,
      num_turns: 1,
      session_id: "sess-bad",
      duration_ms: 5000,
      duration_api_ms: 4000,
      is_error: false,
      usage: { input_tokens: 1000, output_tokens: 500, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
    };

    setupMockIterator([result]);

    await expect(
      runReviewerAgent({
        taskSpec: makeTaskSpec(),
        diff: "diff",
        repoConfig: makeRepoConfig(),
        reviewCycle: 0,
      }),
    ).rejects.toThrow("Could not extract JSON from reviewer response");
  });

  it("validates review result schema", async () => {
    // Missing required fields
    const badReview = {
      approved: true,
      // missing summary, issues, etc.
    };

    setupMockIterator([makeSuccessResult(badReview)]);

    await expect(
      runReviewerAgent({
        taskSpec: makeTaskSpec(),
        diff: "diff",
        repoConfig: makeRepoConfig(),
        reviewCycle: 0,
      }),
    ).rejects.toThrow("Reviewer response validation failed");
  });
});
