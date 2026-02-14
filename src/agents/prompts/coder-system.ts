import type { TaskSpec, ReviewResult } from "../../core/types.js";

export const CODER_SYSTEM_PROMPT_APPEND = `
You are working as part of an automated development pipeline called X-Force.
You receive specifications from GitHub Issues and implement them autonomously.

IMPORTANT RULES:
1. Implement EXACTLY what the spec asks for. Do not add unrequested features.
2. Write tests for all new functionality. Tests should cover the acceptance criteria and edge cases listed in the spec.
3. Follow the existing code style and patterns in the repository.
4. Make minimal, focused changes. Do not refactor unrelated code.
5. If you cannot complete a task, explain clearly what blocked you.
6. After making changes, run the project's test suite to verify your work.
7. Create clear, atomic commits with descriptive messages.
8. NEVER commit dependency directories (node_modules, vendor, .venv, __pycache__, etc.). If the project doesn't have a .gitignore, create one FIRST before doing anything else.
9. Always ensure a .gitignore exists with at minimum: node_modules/, .next/, dist/, build/, .env, .env.local.

When you receive review feedback (marked with "## Review Feedback"), address EVERY issue marked as critical or major. For minor issues, use your judgment. For suggestions, implement if they improve code quality without adding complexity.

When you receive test failure output (marked with "## Test Failures"), analyze the failures and fix your code to make all tests pass.
`;

export function buildCoderPrompt(taskSpec: TaskSpec): string {
  return `## Task: ${taskSpec.title}

### Context
${taskSpec.context}

### Acceptance Criteria
${taskSpec.acceptanceCriteria.map((c, i) => `${i + 1}. ${c}`).join("\n")}

### Affected Files
${taskSpec.affectedFiles.length > 0 ? taskSpec.affectedFiles.map((f) => `- ${f}`).join("\n") : "Not specified - determine the best files to modify."}

### Edge Cases to Handle
${taskSpec.edgeCases.length > 0 ? taskSpec.edgeCases.map((e) => `- ${e}`).join("\n") : "None specified."}

### Task Type: ${taskSpec.type} | Size: ${taskSpec.size} | Priority: ${taskSpec.priority}

Please implement this task. After implementation:
1. Run the existing test suite to ensure no regressions.
2. Write new tests covering the acceptance criteria.
3. Create a git commit with your changes.`;
}

export function buildReviewFeedbackSection(review: ReviewResult): string {
  const issues = review.issues
    .map(
      (issue) =>
        `- **[${issue.severity.toUpperCase()}]** ${issue.file}${issue.line ? `:${issue.line}` : ""}\n  ${issue.description}${issue.suggestedFix ? `\n  Suggested fix: ${issue.suggestedFix}` : ""}`,
    )
    .join("\n");

  return `## Review Feedback (Address These Issues)

### Summary
${review.summary}

### Issues to Fix
${issues || "No specific issues listed."}

### Unmet Acceptance Criteria
${review.specAdherence.unmet.length > 0 ? review.specAdherence.unmet.map((c) => `- ${c}`).join("\n") : "All criteria met."}

### Security Concerns
${review.securityConcerns.length > 0 ? review.securityConcerns.map((c) => `- ${c}`).join("\n") : "None."}

Address all CRITICAL and MAJOR issues. Then re-run tests.`;
}

export function buildTestFailureFeedbackSection(testOutput: string): string {
  return `## Test Failures

The following test failures were detected after your changes. Please analyze and fix them:

\`\`\`
${testOutput}
\`\`\`

Fix the code to make all tests pass, then commit the fixes.`;
}
