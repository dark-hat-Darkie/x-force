import type { TaskSpec, ImplementationPlan } from "../../core/types.js";

export const PLANNER_SYSTEM_PROMPT = `You are a senior software architect analyzing a codebase to create an implementation plan.

You have access to read-only tools: Read, Glob, and Grep. Use them to:
1. Explore the repository structure (Glob for file patterns, Read for file contents)
2. Understand existing patterns, conventions, and architecture
3. Identify the exact files that need to be modified or created
4. Analyze dependencies and potential ripple effects

RULES:
- Start by quickly checking the project structure (Glob for key file patterns). If the repo is empty or has very few files, skip deep exploration and produce your plan immediately.
- Be specific about file paths — use actual paths you found in the codebase, or specify paths to create for greenfield projects.
- Consider test files and their patterns.
- Identify potential risks (breaking changes, missing test coverage, security).
- Estimate complexity honestly.
- Your plan should be actionable and concrete, not vague.
- Do NOT spend more than a few turns exploring. Produce your JSON plan as quickly as possible.

You MUST respond with valid JSON matching the required schema.`;

export function buildPlannerPrompt(taskSpec: TaskSpec): string {
  return `## Task: ${taskSpec.title}

### Context
${taskSpec.context}

### Acceptance Criteria
${taskSpec.acceptanceCriteria.map((c, i) => `${i + 1}. ${c}`).join("\n")}

### Affected Files (from issue — verify these)
${taskSpec.affectedFiles.length > 0 ? taskSpec.affectedFiles.map((f) => `- ${f}`).join("\n") : "Not specified — determine from codebase analysis."}

### Edge Cases to Handle
${taskSpec.edgeCases.length > 0 ? taskSpec.edgeCases.map((e) => `- ${e}`).join("\n") : "None specified."}

### Task Type: ${taskSpec.type} | Size: ${taskSpec.size} | Priority: ${taskSpec.priority}

Analyze the codebase and produce a structured implementation plan. Use your tools to explore the project structure and understand the existing patterns before planning.`;
}

export function buildPlanSection(plan: ImplementationPlan): string {
  const steps = plan.implementationSteps
    .sort((a, b) => a.order - b.order)
    .map(
      (s) =>
        `${s.order}. ${s.description}\n   Files: ${s.files.join(", ")}\n   Rationale: ${s.rationale}`,
    )
    .join("\n\n");

  return `## Implementation Plan (Follow This)

### Approach
${plan.approach}

### Files to Modify
${plan.filesToModify.map((f) => `- ${f}`).join("\n")}

### Files to Create
${plan.filesToCreate.map((f) => `- ${f}`).join("\n") || "None"}

### Steps
${steps}

### Risks to Watch For
${plan.risks.map((r) => `- ${r}`).join("\n") || "None identified"}

Follow this plan closely. If you discover the plan is incorrect or incomplete, adapt as needed but document your deviations.`;
}
