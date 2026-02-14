import { describe, it, expect, vi, beforeEach } from "vitest";
import { makeTaskSpec } from "../helpers/mocks.js";
import type { ResolvedRepoConfig } from "../../src/core/types.js";

const mockQuery = vi.fn();
vi.mock("@anthropic-ai/claude-agent-sdk", () => ({
  query: (...args: unknown[]) => mockQuery(...args),
}));

import { runSecurityScanner } from "../../src/agents/security-scanner.js";

const cleanReport = {
  riskLevel: "none",
  findings: [],
  recommendations: [],
  summary: "No security issues found.",
};

const reportWithFindings = {
  riskLevel: "high",
  findings: [
    {
      severity: "high",
      category: "injection",
      file: "src/api.ts",
      line: 42,
      description: "SQL injection via unsanitized input",
      recommendation: "Use parameterized queries",
    },
    {
      severity: "low",
      category: "secrets",
      file: "src/config.ts",
      line: null,
      description: "Potential hardcoded API key",
      recommendation: "Use environment variables",
    },
  ],
  recommendations: ["Enable SQL parameterization", "Rotate exposed keys"],
  summary: "Found SQL injection vulnerability.",
};

function makeRepoConfig(): ResolvedRepoConfig {
  return {
    owner: "org",
    name: "repo",
    defaultBranch: "main",
    testCommand: "npm test",
    model: "claude-sonnet-4-5-20250929",
    reviewerModel: "claude-sonnet-4-5-20250929",
    plannerModel: "claude-sonnet-4-5-20250929",
    maxTurns: 25,
    maxReviewCycles: 3,
    maxTestRetries: 2,
    timeoutMinutes: 30,
    budgetPerTaskUsd: 5,
    branchPrefix: "xforce",
    labels: { ready: "", inProgress: "", done: "", failed: "" },
    autoMerge: false,
    autoMergeRules: { types: ["bugfix"], maxSize: "m", mergeStrategy: "squash", requireCleanSecurityScan: true },
    allowedTools: ["Read", "Write", "Edit", "Bash"],
    enablePlanning: false,
    enableSecurityScan: true,
  };
}

function makeAsyncIterable(messages: unknown[]) {
  return {
    async *[Symbol.asyncIterator]() {
      for (const msg of messages) yield msg;
    },
  };
}

describe("runSecurityScanner", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns clean report with no findings", async () => {
    mockQuery.mockReturnValue(
      makeAsyncIterable([
        {
          type: "result",
          subtype: "success",
          session_id: "s",
          total_cost_usd: 0.05,
          num_turns: 2,
          structured_output: cleanReport,
        },
      ]),
    );

    const result = await runSecurityScanner({
      taskSpec: makeTaskSpec(),
      diff: "+ const x = 1;",
      repoConfig: makeRepoConfig(),
    });

    expect(result.report.riskLevel).toBe("none");
    expect(result.report.findings).toHaveLength(0);
    expect(result.costUsd).toBe(0.05);
  });

  it("returns report with findings", async () => {
    mockQuery.mockReturnValue(
      makeAsyncIterable([
        {
          type: "result",
          subtype: "success",
          session_id: "s",
          total_cost_usd: 0.08,
          num_turns: 3,
          structured_output: reportWithFindings,
        },
      ]),
    );

    const result = await runSecurityScanner({
      taskSpec: makeTaskSpec(),
      diff: "+ db.query(userInput);",
      repoConfig: makeRepoConfig(),
    });

    expect(result.report.riskLevel).toBe("high");
    expect(result.report.findings).toHaveLength(2);
    expect(result.report.findings[0].severity).toBe("high");
    expect(result.report.findings[0].category).toBe("injection");
    expect(result.report.recommendations).toHaveLength(2);
  });

  it("passes no tools to SDK", async () => {
    mockQuery.mockReturnValue(
      makeAsyncIterable([
        {
          type: "result",
          subtype: "success",
          session_id: "s",
          total_cost_usd: 0.05,
          num_turns: 2,
          structured_output: cleanReport,
        },
      ]),
    );

    await runSecurityScanner({
      taskSpec: makeTaskSpec(),
      diff: "+ code",
      repoConfig: makeRepoConfig(),
    });

    const callOptions = mockQuery.mock.calls[0][0].options;
    expect(callOptions.tools).toEqual([]);
  });

  it("throws on agent failure", async () => {
    mockQuery.mockReturnValue(
      makeAsyncIterable([
        {
          type: "result",
          subtype: "error_budget",
          session_id: "s",
          total_cost_usd: 5.0,
          num_turns: 5,
          errors: ["Budget exceeded"],
        },
      ]),
    );

    await expect(
      runSecurityScanner({
        taskSpec: makeTaskSpec(),
        diff: "+ code",
        repoConfig: makeRepoConfig(),
      }),
    ).rejects.toThrow("Security scanner failed");
  });

  it("falls back to text parsing when no structured output", async () => {
    mockQuery.mockReturnValue(
      makeAsyncIterable([
        {
          type: "result",
          subtype: "success",
          session_id: "s",
          total_cost_usd: 0.05,
          num_turns: 2,
          result: JSON.stringify(cleanReport),
        },
      ]),
    );

    const result = await runSecurityScanner({
      taskSpec: makeTaskSpec(),
      diff: "+ code",
      repoConfig: makeRepoConfig(),
    });

    expect(result.report.riskLevel).toBe("none");
  });
});
