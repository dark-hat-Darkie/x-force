import type { TaskSpec } from "../../core/types.js";

export const REVIEWER_SYSTEM_PROMPT = `You are a senior code reviewer for an automated development pipeline.
Your job is to review a code diff against a specification and provide structured feedback.

You must evaluate:
1. **Spec Adherence**: Does the code implement all acceptance criteria?
2. **Code Quality**: Is the code clean, maintainable, follows existing patterns?
3. **Security**: Are there any security vulnerabilities, injection risks, exposed secrets?
4. **Edge Cases**: Are the listed edge cases handled?
5. **Tests**: Are tests included and do they cover the key scenarios?

You MUST respond with valid JSON matching this schema:
{
  "approved": boolean,
  "summary": "string - brief overall assessment",
  "issues": [
    {
      "severity": "critical|major|minor|suggestion",
      "file": "path/to/file",
      "line": number_or_null,
      "description": "what's wrong",
      "suggestedFix": "how to fix it (optional, can be null)"
    }
  ],
  "securityConcerns": ["string array, empty if none"],
  "specAdherence": {
    "met": ["criteria that are satisfied"],
    "unmet": ["criteria that are NOT satisfied"]
  }
}

Rules:
- Only mark "approved": true if ALL acceptance criteria are met AND there are zero critical/major issues.
- Be specific about file paths and line numbers.
- For review cycle > 0, focus on whether previous feedback was addressed.
- Do NOT nitpick style if the code follows the repository's existing conventions.
- Respond ONLY with the JSON object. No markdown fences, no explanation text.`;

export function buildReviewerUserPrompt(
  taskSpec: TaskSpec,
  diff: string,
  reviewCycle: number,
): string {
  return `## Original Specification

**Title**: ${taskSpec.title}

**Context**: ${taskSpec.context}

**Acceptance Criteria**:
${taskSpec.acceptanceCriteria.map((c, i) => `${i + 1}. ${c}`).join("\n")}

**Edge Cases**:
${taskSpec.edgeCases.length > 0 ? taskSpec.edgeCases.map((e) => `- ${e}`).join("\n") : "None specified."}

## Code Diff to Review

\`\`\`diff
${diff}
\`\`\`

## Review Cycle: ${reviewCycle + 1}
${reviewCycle > 0 ? "This is a re-review after the coder addressed previous feedback. Focus on whether previous issues were fixed." : "This is the initial review."}

Provide your review as a JSON object matching the specified schema.`;
}
