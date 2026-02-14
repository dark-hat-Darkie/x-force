import { query, type SDKResultMessage } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { createChildLogger } from "../core/logger.js";
import { ReviewerError } from "../core/errors.js";
import { REVIEWER_SYSTEM_PROMPT, buildReviewerUserPrompt } from "./prompts/reviewer-system.js";
import type { TaskSpec, ReviewResult, ResolvedRepoConfig } from "../core/types.js";

const log = createChildLogger("reviewer");

const ReviewIssueSchema = z.object({
  severity: z.enum(["critical", "major", "minor", "suggestion"]),
  file: z.string(),
  line: z.number().nullable().optional(),
  description: z.string(),
  suggestedFix: z.string().nullable().optional(),
});

const ReviewResultSchema = z.object({
  approved: z.boolean(),
  summary: z.string(),
  issues: z.array(ReviewIssueSchema),
  securityConcerns: z.array(z.string()),
  specAdherence: z.object({
    met: z.array(z.string()),
    unmet: z.array(z.string()),
  }),
});

/** JSON Schema for the reviewer's structured output */
const REVIEW_JSON_SCHEMA = {
  type: "object",
  properties: {
    approved: { type: "boolean" },
    summary: { type: "string" },
    issues: {
      type: "array",
      items: {
        type: "object",
        properties: {
          severity: { type: "string", enum: ["critical", "major", "minor", "suggestion"] },
          file: { type: "string" },
          line: { type: ["number", "null"] },
          description: { type: "string" },
          suggestedFix: { type: ["string", "null"] },
        },
        required: ["severity", "file", "description"],
      },
    },
    securityConcerns: { type: "array", items: { type: "string" } },
    specAdherence: {
      type: "object",
      properties: {
        met: { type: "array", items: { type: "string" } },
        unmet: { type: "array", items: { type: "string" } },
      },
      required: ["met", "unmet"],
    },
  },
  required: ["approved", "summary", "issues", "securityConcerns", "specAdherence"],
} as const;

/** Extract JSON from a potentially wrapped response text */
function extractJSON(text: string): string {
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (jsonMatch) return jsonMatch[0];

  const fenceMatch = text.match(/```(?:json)?\s*\n?([\s\S]*?)\n?```/);
  if (fenceMatch) return fenceMatch[1].trim();

  throw new ReviewerError("Could not extract JSON from reviewer response");
}

/** Validate raw parsed data against the ReviewResult schema */
function validateReviewResult(parsed: unknown): ReviewResult {
  const validated = ReviewResultSchema.safeParse(parsed);
  if (!validated.success) {
    const errors = validated.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join(", ");
    throw new ReviewerError(`Reviewer response validation failed: ${errors}`);
  }

  return {
    ...validated.data,
    issues: validated.data.issues.map((issue) => ({
      ...issue,
      line: issue.line ?? undefined,
      suggestedFix: issue.suggestedFix ?? undefined,
    })),
  };
}

export async function runReviewerAgent(params: {
  taskSpec: TaskSpec;
  diff: string;
  repoConfig: ResolvedRepoConfig;
  reviewCycle: number;
}): Promise<ReviewResult> {
  const { taskSpec, diff, repoConfig, reviewCycle } = params;

  log.info(
    { model: repoConfig.reviewerModel, cycle: reviewCycle },
    "Starting reviewer agent",
  );

  const userPrompt = buildReviewerUserPrompt(taskSpec, diff, reviewCycle);

  // Use the Agent SDK so auth goes through Claude Code subscription (Max plan)
  // instead of requiring a separate ANTHROPIC_API_KEY.
  // The reviewer gets NO tools — it can only analyze the diff, not modify files.
  const agentResult = query({
    prompt: userPrompt,
    options: {
      model: repoConfig.reviewerModel,
      maxTurns: 5,
      tools: [],
      systemPrompt: REVIEWER_SYSTEM_PROMPT,
      permissionMode: "bypassPermissions",
      allowDangerouslySkipPermissions: true,
      outputFormat: {
        type: "json_schema",
        schema: REVIEW_JSON_SCHEMA as Record<string, unknown>,
      },
    },
  });

  let resultMessage: SDKResultMessage | undefined;

  for await (const message of agentResult) {
    if (message.type === "result") {
      resultMessage = message;
    }
  }

  if (!resultMessage) {
    throw new ReviewerError("No result message received from reviewer agent");
  }

  // Handle error subtypes — allow error_max_turns if we got structured output
  const isSuccess = resultMessage.subtype === "success";
  const isMaxTurns = resultMessage.subtype === "error_max_turns";

  if (!isSuccess && !isMaxTurns) {
    const errorDetail = "errors" in resultMessage ? resultMessage.errors.join(", ") : "unknown";
    throw new ReviewerError(`Reviewer agent failed (${resultMessage.subtype}): ${errorDetail}`);
  }

  if (isMaxTurns) {
    log.warn("Reviewer hit max turns — attempting to extract result");
  }

  // Parse the result — prefer structured_output, fall back to text parsing
  let parsed: unknown;
  if ("structured_output" in resultMessage && resultMessage.structured_output) {
    parsed = resultMessage.structured_output;
  } else if ("result" in resultMessage && resultMessage.result) {
    const jsonStr = extractJSON(resultMessage.result);
    try {
      parsed = JSON.parse(jsonStr);
    } catch {
      throw new ReviewerError(`Reviewer returned invalid JSON: ${String(resultMessage.result).slice(0, 200)}`);
    }
  } else {
    throw new ReviewerError("Reviewer agent produced no output");
  }

  const review = validateReviewResult(parsed);

  log.info(
    {
      approved: review.approved,
      issueCount: review.issues.length,
      cycle: reviewCycle,
    },
    "Review completed",
  );

  return review;
}
