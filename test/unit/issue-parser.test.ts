import { describe, it, expect } from "vitest";
import { parseIssueBody } from "../../src/github/issue-parser.js";

const baseParams = {
  issueNumber: 42,
  issueUrl: "https://github.com/myorg/myrepo/issues/42",
  repoOwner: "myorg",
  repoName: "myrepo",
};

describe("parseIssueBody", () => {
  it("parses a well-formed issue body", () => {
    const body = `
## Context
Users need rate limiting on the auth endpoint to prevent brute force attacks.

## Acceptance Criteria
- [ ] Rate limiter middleware added to /api/auth
- [ ] Returns 429 after 5 failed attempts in 15 minutes
- [ ] Rate limit resets after successful login

## Affected Files
- src/middleware/rate-limiter.ts
- src/routes/auth.ts

## Edge Cases
- Multiple users behind same IP
- Distributed rate limiting with Redis
`;
    const result = parseIssueBody({
      title: "Add rate limiting to /api/auth endpoint",
      body,
      labels: ["enhancement", "priority/high", "size/s"],
      ...baseParams,
    });

    expect(result.title).toBe("Add rate limiting to /api/auth endpoint");
    expect(result.context).toContain("rate limiting");
    expect(result.acceptanceCriteria).toHaveLength(3);
    expect(result.acceptanceCriteria[0]).toContain("Rate limiter middleware");
    expect(result.affectedFiles).toEqual([
      "src/middleware/rate-limiter.ts",
      "src/routes/auth.ts",
    ]);
    expect(result.edgeCases).toHaveLength(2);
    expect(result.priority).toBe("high");
    expect(result.type).toBe("feature");
    expect(result.size).toBe("s");
    expect(result.issueNumber).toBe(42);
    expect(result.repoOwner).toBe("myorg");
    expect(result.repoName).toBe("myrepo");
  });

  it("throws on empty body", () => {
    expect(() =>
      parseIssueBody({
        title: "Test",
        body: "",
        labels: [],
        ...baseParams,
      }),
    ).toThrow("Issue body is empty");
  });

  it("throws on missing Context section", () => {
    expect(() =>
      parseIssueBody({
        title: "Test",
        body: "## Acceptance Criteria\n- Do something",
        labels: [],
        ...baseParams,
      }),
    ).toThrow('Missing required section: "## Context"');
  });

  it("throws on missing Acceptance Criteria section", () => {
    expect(() =>
      parseIssueBody({
        title: "Test",
        body: "## Context\nSome context here",
        labels: [],
        ...baseParams,
      }),
    ).toThrow('Missing required section: "## Acceptance Criteria"');
  });

  it("throws on empty Acceptance Criteria section", () => {
    // Empty section content returns null from extractSection => "Missing required section"
    expect(() =>
      parseIssueBody({
        title: "Test",
        body: "## Context\nSome context\n\n## Acceptance Criteria\n\n## Edge Cases\nSomething",
        labels: [],
        ...baseParams,
      }),
    ).toThrow("Acceptance Criteria");
  });

  it("handles missing optional sections gracefully", () => {
    const body = `
## Context
Basic context.

## Acceptance Criteria
- [ ] One criterion
`;
    const result = parseIssueBody({
      title: "Simple task",
      body,
      labels: [],
      ...baseParams,
    });

    expect(result.affectedFiles).toEqual([]);
    expect(result.edgeCases).toEqual([]);
  });

  it("extracts priority from labels", () => {
    const body = "## Context\nCtx\n\n## Acceptance Criteria\n- Item";

    expect(
      parseIssueBody({ title: "T", body, labels: ["priority/high"], ...baseParams }).priority,
    ).toBe("high");
    expect(
      parseIssueBody({ title: "T", body, labels: ["priority/low"], ...baseParams }).priority,
    ).toBe("low");
    expect(
      parseIssueBody({ title: "T", body, labels: ["critical"], ...baseParams }).priority,
    ).toBe("critical");
    expect(
      parseIssueBody({ title: "T", body, labels: [], ...baseParams }).priority,
    ).toBe("medium");
  });

  it("extracts type from labels", () => {
    const body = "## Context\nCtx\n\n## Acceptance Criteria\n- Item";

    expect(
      parseIssueBody({ title: "T", body, labels: ["bug"], ...baseParams }).type,
    ).toBe("bugfix");
    expect(
      parseIssueBody({ title: "T", body, labels: ["enhancement"], ...baseParams }).type,
    ).toBe("feature");
    expect(
      parseIssueBody({ title: "T", body, labels: ["refactor"], ...baseParams }).type,
    ).toBe("refactor");
  });

  it("extracts size from labels", () => {
    const body = "## Context\nCtx\n\n## Acceptance Criteria\n- Item";

    expect(
      parseIssueBody({ title: "T", body, labels: ["size/xs"], ...baseParams }).size,
    ).toBe("xs");
    expect(
      parseIssueBody({ title: "T", body, labels: ["size/xl"], ...baseParams }).size,
    ).toBe("xl");
  });

  it("extracts size from Estimated Size section", () => {
    const body = `
## Context
Ctx

## Acceptance Criteria
- Item

## Estimated Size
XS (< 50 lines)
`;
    const result = parseIssueBody({ title: "T", body, labels: [], ...baseParams });
    expect(result.size).toBe("xs");
  });

  it("handles checkbox-style bullet lists", () => {
    const body = `
## Context
Ctx

## Acceptance Criteria
- [x] Completed item
- [ ] Pending item
- Regular item
`;
    const result = parseIssueBody({ title: "T", body, labels: [], ...baseParams });
    expect(result.acceptanceCriteria).toEqual(["Completed item", "Pending item", "Regular item"]);
  });
});
