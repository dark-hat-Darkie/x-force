import { describe, it, expect, vi, beforeEach } from "vitest";
import { makeTaskSpec } from "../helpers/mocks.js";
import type { ResolvedRepoConfig } from "../../src/core/types.js";

const mockQuery = vi.fn();
vi.mock("@anthropic-ai/claude-agent-sdk", () => ({
  query: (...args: unknown[]) => mockQuery(...args),
}));

import { runPlanningAgent } from "../../src/agents/planner.js";

const validPlan = {
  approach: "Add rate limiting middleware",
  filesToModify: ["src/middleware.ts"],
  filesToCreate: ["src/rate-limiter.ts"],
  estimatedComplexity: "medium",
  risks: ["May affect latency"],
  implementationSteps: [
    {
      order: 1,
      description: "Create rate limiter",
      files: ["src/rate-limiter.ts"],
      rationale: "Encapsulate logic",
    },
  ],
  estimatedTurns: 10,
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
    enablePlanning: true,
    enableSecurityScan: false,
  };
}

function makeAsyncIterable(messages: unknown[]) {
  return {
    async *[Symbol.asyncIterator]() {
      for (const msg of messages) {
        yield msg;
      }
    },
  };
}

describe("runPlanningAgent", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns valid plan with structured output", async () => {
    mockQuery.mockReturnValue(
      makeAsyncIterable([
        {
          type: "result",
          subtype: "success",
          session_id: "sess-plan",
          total_cost_usd: 0.15,
          num_turns: 5,
          result: "done",
          structured_output: validPlan,
        },
      ]),
    );

    const result = await runPlanningAgent({
      taskSpec: makeTaskSpec(),
      repoConfig: makeRepoConfig(),
      workingDir: "/tmp/test",
    });

    expect(result.plan.approach).toBe("Add rate limiting middleware");
    expect(result.plan.estimatedComplexity).toBe("medium");
    expect(result.plan.implementationSteps).toHaveLength(1);
    expect(result.costUsd).toBe(0.15);
    expect(result.numTurns).toBe(5);
  });

  it("passes read-only tools to SDK", async () => {
    mockQuery.mockReturnValue(
      makeAsyncIterable([
        {
          type: "result",
          subtype: "success",
          session_id: "s",
          total_cost_usd: 0.1,
          num_turns: 3,
          structured_output: validPlan,
        },
      ]),
    );

    await runPlanningAgent({
      taskSpec: makeTaskSpec(),
      repoConfig: makeRepoConfig(),
      workingDir: "/tmp/test",
    });

    const callOptions = mockQuery.mock.calls[0][0].options;
    expect(callOptions.allowedTools).toEqual(["Read", "Glob", "Grep"]);
    expect(callOptions.cwd).toBe("/tmp/test");
  });

  it("handles error_max_turns with structured output", async () => {
    mockQuery.mockReturnValue(
      makeAsyncIterable([
        {
          type: "result",
          subtype: "error_max_turns",
          session_id: "s",
          total_cost_usd: 0.2,
          num_turns: 15,
          structured_output: validPlan,
        },
      ]),
    );

    const result = await runPlanningAgent({
      taskSpec: makeTaskSpec(),
      repoConfig: makeRepoConfig(),
      workingDir: "/tmp/test",
    });

    expect(result.plan.approach).toBe("Add rate limiting middleware");
  });

  it("falls back to text parsing when no structured output", async () => {
    mockQuery.mockReturnValue(
      makeAsyncIterable([
        {
          type: "result",
          subtype: "success",
          session_id: "s",
          total_cost_usd: 0.1,
          num_turns: 3,
          result: JSON.stringify(validPlan),
        },
      ]),
    );

    const result = await runPlanningAgent({
      taskSpec: makeTaskSpec(),
      repoConfig: makeRepoConfig(),
      workingDir: "/tmp/test",
    });

    expect(result.plan.approach).toBe("Add rate limiting middleware");
  });

  it("throws on agent failure", async () => {
    mockQuery.mockReturnValue(
      makeAsyncIterable([
        {
          type: "result",
          subtype: "error_budget",
          session_id: "s",
          total_cost_usd: 5.0,
          num_turns: 25,
          errors: ["Budget exceeded"],
        },
      ]),
    );

    await expect(
      runPlanningAgent({
        taskSpec: makeTaskSpec(),
        repoConfig: makeRepoConfig(),
        workingDir: "/tmp/test",
      }),
    ).rejects.toThrow("Planning agent failed");
  });

  it("throws on invalid plan schema", async () => {
    mockQuery.mockReturnValue(
      makeAsyncIterable([
        {
          type: "result",
          subtype: "success",
          session_id: "s",
          total_cost_usd: 0.1,
          num_turns: 3,
          structured_output: { approach: "test" }, // missing required fields
        },
      ]),
    );

    await expect(
      runPlanningAgent({
        taskSpec: makeTaskSpec(),
        repoConfig: makeRepoConfig(),
        workingDir: "/tmp/test",
      }),
    ).rejects.toThrow("validation failed");
  });
});
