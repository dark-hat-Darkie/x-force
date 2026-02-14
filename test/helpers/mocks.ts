import type {
  TaskSpec,
  CodingResult,
  ReviewResult,
  TestResult,
  ResolvedRepoConfig,
  XForceConfig,
  ImplementationPlan,
  PlanningResult,
  SecurityReport,
  SecurityScanResult,
  AutoMergeRules,
  MergeResult,
  PipelineRunRecord,
} from "../../src/core/types.js";

export function makeTaskSpec(overrides: Partial<TaskSpec> = {}): TaskSpec {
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

export function makeCodingResult(overrides: Partial<CodingResult> = {}): CodingResult {
  return {
    sessionId: "sess-123",
    costUsd: 0.25,
    result: "Implementation complete.",
    numTurns: 10,
    ...overrides,
  };
}

export function makeApprovedReview(overrides: Partial<ReviewResult> = {}): ReviewResult {
  return {
    approved: true,
    summary: "Code looks good.",
    issues: [],
    securityConcerns: [],
    specAdherence: { met: ["All criteria met"], unmet: [] },
    ...overrides,
  };
}

export function makeRejectedReview(overrides: Partial<ReviewResult> = {}): ReviewResult {
  return {
    approved: false,
    summary: "Issues found.",
    issues: [
      {
        severity: "major",
        file: "src/middleware.ts",
        line: 15,
        description: "Missing error handling",
      },
    ],
    securityConcerns: [],
    specAdherence: { met: ["Basic structure"], unmet: ["Error handling"] },
    ...overrides,
  };
}

export function makeTestResult(overrides: Partial<TestResult> = {}): TestResult {
  return {
    passed: true,
    output: "All tests passed\n3 passing (2s)",
    durationMs: 2000,
    ...overrides,
  };
}

export function makeConfig(overrides: Partial<XForceConfig> = {}): XForceConfig {
  return {
    version: "1",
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
      enablePlanning: false,
      enableSecurityScan: false,
    },
    repos: [
      {
        owner: "org",
        name: "repo",
        defaultBranch: "main",
        testCommand: "npm test",
        autoMerge: false,
      },
    ],
    ...overrides,
  };
}

export function makeIssueResponse() {
  return {
    title: "Add rate limiting",
    body: `## Context\nAdd rate limiting to the API endpoints\n\n## Acceptance Criteria\n- Rate limit of 100 req/min\n- Return 429 on limit\n\n## Affected Files\n- src/middleware.ts\n\n## Edge Cases\n- Concurrent requests`,
    html_url: "https://github.com/org/repo/issues/42",
    number: 42,
  };
}

export function makeImplementationPlan(overrides: Partial<ImplementationPlan> = {}): ImplementationPlan {
  return {
    approach: "Add rate limiting middleware using a token bucket algorithm",
    filesToModify: ["src/middleware.ts"],
    filesToCreate: ["src/rate-limiter.ts"],
    estimatedComplexity: "medium",
    risks: ["May affect response latency"],
    implementationSteps: [
      {
        order: 1,
        description: "Create rate limiter module",
        files: ["src/rate-limiter.ts"],
        rationale: "Encapsulate rate limiting logic",
      },
      {
        order: 2,
        description: "Integrate middleware",
        files: ["src/middleware.ts"],
        rationale: "Apply rate limiter to API routes",
      },
    ],
    estimatedTurns: 10,
    ...overrides,
  };
}

export function makePlanningResult(overrides: Partial<PlanningResult> = {}): PlanningResult {
  return {
    plan: makeImplementationPlan(),
    costUsd: 0.10,
    numTurns: 5,
    ...overrides,
  };
}

export function makeSecurityReport(overrides: Partial<SecurityReport> = {}): SecurityReport {
  return {
    riskLevel: "low",
    findings: [],
    recommendations: [],
    summary: "No significant security issues found.",
    ...overrides,
  };
}

export function makeSecurityScanResult(overrides: Partial<SecurityScanResult> = {}): SecurityScanResult {
  return {
    report: makeSecurityReport(),
    costUsd: 0.05,
    ...overrides,
  };
}

export function makeAutoMergeRules(overrides: Partial<AutoMergeRules> = {}): AutoMergeRules {
  return {
    types: ["bugfix", "test", "docs"],
    maxSize: "m",
    mergeStrategy: "squash",
    requireCleanSecurityScan: true,
    ...overrides,
  };
}

export function makeMergeResult(overrides: Partial<MergeResult> = {}): MergeResult {
  return {
    merged: true,
    sha: "abc123def456",
    ...overrides,
  };
}

export function makeRunRecord(overrides: Partial<PipelineRunRecord> = {}): PipelineRunRecord {
  return {
    id: "run-123",
    repo: "org/repo",
    issueNumber: 42,
    issueUrl: "https://github.com/org/repo/issues/42",
    prNumber: 99,
    prUrl: "https://github.com/org/repo/pull/99",
    status: "completed",
    totalCostUsd: 1.50,
    durationMs: 120000,
    reviewCycles: 1,
    model: "claude-sonnet-4-5-20250929",
    startedAt: "2025-01-15T10:00:00Z",
    completedAt: "2025-01-15T10:02:00Z",
    taskTitle: "Add rate limiting",
    taskType: "feature",
    taskSize: "m",
    ...overrides,
  };
}
