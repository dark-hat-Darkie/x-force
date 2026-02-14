import { describe, it, expect } from "vitest";
import { isAutoMergeEligible } from "../../src/pipeline/auto-merge.js";
import { makeTaskSpec, makeAutoMergeRules, makeSecurityReport } from "../helpers/mocks.js";
import type { ResolvedRepoConfig } from "../../src/core/types.js";

function makeRepoConfig(
  overrides: Partial<ResolvedRepoConfig> = {},
): ResolvedRepoConfig {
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
    autoMerge: true,
    autoMergeRules: makeAutoMergeRules(),
    allowedTools: ["Read", "Write", "Edit", "Bash"],
    enablePlanning: false,
    enableSecurityScan: false,
    ...overrides,
  };
}

describe("isAutoMergeEligible", () => {
  it("returns eligible for matching type and size", () => {
    const result = isAutoMergeEligible({
      taskSpec: makeTaskSpec({ type: "bugfix", size: "s" }),
      repoConfig: makeRepoConfig(),
    });
    expect(result.eligible).toBe(true);
    expect(result.reasons).toHaveLength(0);
  });

  it("returns ineligible when autoMerge is false", () => {
    const result = isAutoMergeEligible({
      taskSpec: makeTaskSpec({ type: "bugfix", size: "s" }),
      repoConfig: makeRepoConfig({ autoMerge: false }),
    });
    expect(result.eligible).toBe(false);
    expect(result.reasons).toContain("Auto-merge is disabled for this repo");
  });

  it("returns ineligible when type not in allowed list", () => {
    const result = isAutoMergeEligible({
      taskSpec: makeTaskSpec({ type: "feature", size: "s" }),
      repoConfig: makeRepoConfig(),
    });
    expect(result.eligible).toBe(false);
    expect(result.reasons[0]).toContain('Task type "feature"');
  });

  it("returns ineligible when size exceeds max", () => {
    const result = isAutoMergeEligible({
      taskSpec: makeTaskSpec({ type: "bugfix", size: "xl" }),
      repoConfig: makeRepoConfig(),
    });
    expect(result.eligible).toBe(false);
    expect(result.reasons[0]).toContain('Task size "xl"');
  });

  it("returns ineligible when security scan has critical findings", () => {
    const result = isAutoMergeEligible({
      taskSpec: makeTaskSpec({ type: "bugfix", size: "s" }),
      repoConfig: makeRepoConfig(),
      securityReport: makeSecurityReport({
        riskLevel: "critical",
        findings: [
          {
            severity: "critical",
            category: "injection",
            file: "src/api.ts",
            description: "SQL injection",
            recommendation: "Use parameterized queries",
          },
        ],
      }),
    });
    expect(result.eligible).toBe(false);
    expect(result.reasons[0]).toContain("Security scan found critical or high severity issues");
  });

  it("returns eligible when security scan only has low/medium findings", () => {
    const result = isAutoMergeEligible({
      taskSpec: makeTaskSpec({ type: "bugfix", size: "s" }),
      repoConfig: makeRepoConfig(),
      securityReport: makeSecurityReport({
        riskLevel: "medium",
        findings: [
          {
            severity: "medium",
            category: "config",
            file: "config.ts",
            description: "Verbose error messages",
            recommendation: "Sanitize error output",
          },
        ],
      }),
    });
    expect(result.eligible).toBe(true);
  });

  it("returns multiple reasons when multiple criteria fail", () => {
    const result = isAutoMergeEligible({
      taskSpec: makeTaskSpec({ type: "feature", size: "xl" }),
      repoConfig: makeRepoConfig(),
      securityReport: makeSecurityReport({
        riskLevel: "high",
        findings: [
          {
            severity: "high",
            category: "secrets",
            file: "env.ts",
            description: "Hardcoded key",
            recommendation: "Use env vars",
          },
        ],
      }),
    });
    expect(result.eligible).toBe(false);
    expect(result.reasons.length).toBeGreaterThanOrEqual(3);
  });

  it("skips security check when requireCleanSecurityScan is false", () => {
    const result = isAutoMergeEligible({
      taskSpec: makeTaskSpec({ type: "bugfix", size: "s" }),
      repoConfig: makeRepoConfig({
        autoMergeRules: makeAutoMergeRules({ requireCleanSecurityScan: false }),
      }),
      securityReport: makeSecurityReport({
        riskLevel: "critical",
        findings: [
          {
            severity: "critical",
            category: "injection",
            file: "api.ts",
            description: "SQL injection",
            recommendation: "Fix it",
          },
        ],
      }),
    });
    expect(result.eligible).toBe(true);
  });
});
