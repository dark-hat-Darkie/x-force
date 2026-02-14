import type { ReviewResult } from "../core/types.js";

/** Format review feedback for the coding agent to address */
export function formatReviewFeedback(review: ReviewResult): string {
  const issues = review.issues
    .filter((i) => i.severity === "critical" || i.severity === "major")
    .map(
      (i) =>
        `- [${i.severity.toUpperCase()}] ${i.file}${i.line ? `:${i.line}` : ""}: ${i.description}${i.suggestedFix ? ` (Fix: ${i.suggestedFix})` : ""}`,
    )
    .join("\n");

  const unmet = review.specAdherence.unmet.map((c) => `- ${c}`).join("\n");
  const security = review.securityConcerns.map((c) => `- ${c}`).join("\n");

  let feedback = `The AI reviewer found issues with your changes:\n\n${review.summary}\n`;
  if (issues) feedback += `\nCritical/Major Issues:\n${issues}\n`;
  if (unmet) feedback += `\nUnmet Acceptance Criteria:\n${unmet}\n`;
  if (security) feedback += `\nSecurity Concerns:\n${security}\n`;

  return feedback;
}

/** Format test failure output for the coding agent */
export function formatTestFeedback(testOutput: string): string {
  // Truncate very long test output to stay within prompt limits
  const maxLen = 8000;
  const truncated =
    testOutput.length > maxLen ? testOutput.slice(0, maxLen) + "\n\n... (truncated)" : testOutput;

  return `Tests failed. Output:\n\n${truncated}`;
}
