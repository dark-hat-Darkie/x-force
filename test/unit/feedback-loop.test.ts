import { describe, it, expect } from "vitest";
import { formatReviewFeedback, formatTestFeedback } from "../../src/pipeline/feedback-loop.js";
import type { ReviewResult } from "../../src/core/types.js";

describe("formatReviewFeedback", () => {
  it("includes summary in output", () => {
    const review: ReviewResult = {
      approved: false,
      summary: "Code needs improvements in error handling.",
      issues: [],
      securityConcerns: [],
      specAdherence: { met: [], unmet: [] },
    };

    const result = formatReviewFeedback(review);
    expect(result).toContain("Code needs improvements in error handling.");
  });

  it("includes only critical and major issues", () => {
    const review: ReviewResult = {
      approved: false,
      summary: "Issues found.",
      issues: [
        { severity: "critical", file: "auth.ts", line: 10, description: "SQL injection risk" },
        { severity: "major", file: "api.ts", description: "Missing error handler" },
        { severity: "minor", file: "style.css", description: "Use rem units" },
        { severity: "suggestion", file: "utils.ts", description: "Could use a helper" },
      ],
      securityConcerns: [],
      specAdherence: { met: [], unmet: [] },
    };

    const result = formatReviewFeedback(review);
    expect(result).toContain("[CRITICAL] auth.ts:10: SQL injection risk");
    expect(result).toContain("[MAJOR] api.ts: Missing error handler");
    expect(result).not.toContain("Use rem units");
    expect(result).not.toContain("Could use a helper");
  });

  it("includes suggested fixes", () => {
    const review: ReviewResult = {
      approved: false,
      summary: "Fix needed.",
      issues: [
        {
          severity: "critical",
          file: "db.ts",
          description: "Raw query",
          suggestedFix: "Use parameterized queries",
        },
      ],
      securityConcerns: [],
      specAdherence: { met: [], unmet: [] },
    };

    const result = formatReviewFeedback(review);
    expect(result).toContain("(Fix: Use parameterized queries)");
  });

  it("includes unmet acceptance criteria", () => {
    const review: ReviewResult = {
      approved: false,
      summary: "Not complete.",
      issues: [],
      securityConcerns: [],
      specAdherence: {
        met: ["Added endpoint"],
        unmet: ["Missing rate limiting", "No input validation"],
      },
    };

    const result = formatReviewFeedback(review);
    expect(result).toContain("Missing rate limiting");
    expect(result).toContain("No input validation");
  });

  it("includes security concerns", () => {
    const review: ReviewResult = {
      approved: false,
      summary: "Security issues.",
      issues: [],
      securityConcerns: ["Hardcoded API key", "No CSRF protection"],
      specAdherence: { met: [], unmet: [] },
    };

    const result = formatReviewFeedback(review);
    expect(result).toContain("Hardcoded API key");
    expect(result).toContain("No CSRF protection");
  });

  it("handles empty review gracefully", () => {
    const review: ReviewResult = {
      approved: true,
      summary: "Looks good.",
      issues: [],
      securityConcerns: [],
      specAdherence: { met: ["All criteria met"], unmet: [] },
    };

    const result = formatReviewFeedback(review);
    expect(result).toContain("Looks good.");
    expect(result).not.toContain("Critical/Major Issues:");
    expect(result).not.toContain("Unmet Acceptance Criteria:");
    expect(result).not.toContain("Security Concerns:");
  });
});

describe("formatTestFeedback", () => {
  it("wraps test output in feedback format", () => {
    const output = "FAIL src/index.test.ts\n  ✕ should return 42";
    const result = formatTestFeedback(output);
    expect(result).toContain("Tests failed. Output:");
    expect(result).toContain("should return 42");
  });

  it("truncates output longer than 8000 chars", () => {
    const longOutput = "x".repeat(10000);
    const result = formatTestFeedback(longOutput);
    expect(result.length).toBeLessThan(10000);
    expect(result).toContain("... (truncated)");
  });

  it("does not truncate output under 8000 chars", () => {
    const shortOutput = "FAIL: 1 test failed";
    const result = formatTestFeedback(shortOutput);
    expect(result).not.toContain("(truncated)");
    expect(result).toContain("FAIL: 1 test failed");
  });
});
