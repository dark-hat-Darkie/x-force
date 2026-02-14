import { query, type SDKResultMessage } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { createChildLogger } from "../core/logger.js";
import { PipelineError } from "../core/errors.js";
import { PLANNER_SYSTEM_PROMPT, buildPlannerPrompt } from "./prompts/planner-system.js";
import type { TaskSpec, PlanningResult, ImplementationPlan, ResolvedRepoConfig } from "../core/types.js";

const log = createChildLogger("planner");

const ImplementationStepSchema = z.object({
  order: z.number().int().positive(),
  description: z.string(),
  files: z.array(z.string()),
  rationale: z.string(),
});

const ImplementationPlanSchema = z.object({
  approach: z.string(),
  filesToModify: z.array(z.string()),
  filesToCreate: z.array(z.string()),
  estimatedComplexity: z.enum(["low", "medium", "high"]),
  risks: z.array(z.string()),
  implementationSteps: z.array(ImplementationStepSchema),
  estimatedTurns: z.number().int().positive(),
});

const PLAN_JSON_SCHEMA = {
  type: "object",
  properties: {
    approach: { type: "string" },
    filesToModify: { type: "array", items: { type: "string" } },
    filesToCreate: { type: "array", items: { type: "string" } },
    estimatedComplexity: { type: "string", enum: ["low", "medium", "high"] },
    risks: { type: "array", items: { type: "string" } },
    implementationSteps: {
      type: "array",
      items: {
        type: "object",
        properties: {
          order: { type: "number" },
          description: { type: "string" },
          files: { type: "array", items: { type: "string" } },
          rationale: { type: "string" },
        },
        required: ["order", "description", "files", "rationale"],
      },
    },
    estimatedTurns: { type: "number" },
  },
  required: [
    "approach",
    "filesToModify",
    "filesToCreate",
    "estimatedComplexity",
    "risks",
    "implementationSteps",
    "estimatedTurns",
  ],
} as const;

function extractJSON(text: string): string {
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (jsonMatch) return jsonMatch[0];

  const fenceMatch = text.match(/```(?:json)?\s*\n?([\s\S]*?)\n?```/);
  if (fenceMatch) return fenceMatch[1].trim();

  throw new PipelineError("Could not extract JSON from planner response");
}

function validatePlan(parsed: unknown): ImplementationPlan {
  const validated = ImplementationPlanSchema.safeParse(parsed);
  if (!validated.success) {
    const errors = validated.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join(", ");
    throw new PipelineError(`Planner response validation failed: ${errors}`);
  }
  return validated.data;
}

export async function runPlanningAgent(params: {
  taskSpec: TaskSpec;
  repoConfig: ResolvedRepoConfig;
  workingDir: string;
}): Promise<PlanningResult> {
  const { taskSpec, repoConfig, workingDir } = params;

  const prompt = buildPlannerPrompt(taskSpec);

  log.info(
    { task: taskSpec.title, model: repoConfig.plannerModel },
    "Starting planning agent",
  );

  const result = query({
    prompt,
    options: {
      cwd: workingDir,
      model: repoConfig.plannerModel,
      maxTurns: 15,
      allowedTools: ["Read", "Glob", "Grep"],
      permissionMode: "bypassPermissions",
      allowDangerouslySkipPermissions: true,
      systemPrompt: PLANNER_SYSTEM_PROMPT,
      outputFormat: {
        type: "json_schema",
        schema: PLAN_JSON_SCHEMA as Record<string, unknown>,
      },
    },
  });

  let resultMessage: SDKResultMessage | undefined;
  let lastAssistantText = "";

  for await (const message of result) {
    if (message.type === "assistant" && "content" in message) {
      // Capture text from assistant messages as fallback for max_turns
      const textParts = (message.content as Array<{ type: string; text?: string }>)
        .filter((c) => c.type === "text" && c.text)
        .map((c) => c.text!);
      if (textParts.length > 0) {
        lastAssistantText = textParts.join("\n");
      }
    }
    if (message.type === "result") {
      resultMessage = message;
    }
  }

  if (!resultMessage) {
    throw new PipelineError("No result message received from planning agent");
  }

  const isSuccess = resultMessage.subtype === "success";
  const isMaxTurns = resultMessage.subtype === "error_max_turns";

  if (!isSuccess && !isMaxTurns) {
    const errorDetail =
      "errors" in resultMessage ? resultMessage.errors.join(", ") : "unknown";
    throw new PipelineError(
      `Planning agent failed (${resultMessage.subtype}): ${errorDetail}`,
    );
  }

  if (isMaxTurns) {
    log.warn("Planning agent hit max turns — attempting to extract plan");
  }

  let parsed: unknown;
  if ("structured_output" in resultMessage && resultMessage.structured_output) {
    parsed = resultMessage.structured_output;
  } else if ("result" in resultMessage && resultMessage.result) {
    const jsonStr = extractJSON(resultMessage.result);
    try {
      parsed = JSON.parse(jsonStr);
    } catch {
      throw new PipelineError(
        `Planner returned invalid JSON: ${String(resultMessage.result).slice(0, 200)}`,
      );
    }
  } else if (lastAssistantText) {
    // Fallback: try to extract plan from last assistant message (common on max_turns)
    log.warn("No result output — extracting plan from last assistant message");
    const jsonStr = extractJSON(lastAssistantText);
    try {
      parsed = JSON.parse(jsonStr);
    } catch {
      throw new PipelineError(
        `Planner returned invalid JSON in assistant message: ${lastAssistantText.slice(0, 200)}`,
      );
    }
  } else {
    throw new PipelineError("Planning agent produced no output");
  }

  const plan = validatePlan(parsed);

  log.info(
    {
      complexity: plan.estimatedComplexity,
      steps: plan.implementationSteps.length,
      filesToModify: plan.filesToModify.length,
    },
    "Plan created",
  );

  return {
    plan,
    costUsd: resultMessage.total_cost_usd,
    numTurns: resultMessage.num_turns,
  };
}
