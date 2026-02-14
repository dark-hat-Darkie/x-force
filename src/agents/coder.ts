import { query, type SDKResultMessage } from "@anthropic-ai/claude-agent-sdk";
import { createChildLogger } from "../core/logger.js";
import { CodingAgentError } from "../core/errors.js";
import {
  CODER_SYSTEM_PROMPT_APPEND,
  buildCoderPrompt,
  buildReviewFeedbackSection,
  buildTestFailureFeedbackSection,
} from "./prompts/coder-system.js";
import { buildPlanSection } from "./prompts/planner-system.js";
import type { TaskSpec, ReviewResult, CodingResult, ResolvedRepoConfig, ImplementationPlan } from "../core/types.js";

const log = createChildLogger("coder");

export async function runCodingAgent(params: {
  taskSpec: TaskSpec;
  repoConfig: ResolvedRepoConfig;
  workingDir: string;
  previousReview?: ReviewResult;
  testFailures?: string;
  sessionId?: string;
  plan?: ImplementationPlan;
}): Promise<CodingResult> {
  const { taskSpec, repoConfig, workingDir, previousReview, testFailures, sessionId, plan } = params;

  let prompt = buildCoderPrompt(taskSpec);
  if (plan) {
    prompt += "\n\n" + buildPlanSection(plan);
  }
  if (previousReview) {
    prompt += "\n\n" + buildReviewFeedbackSection(previousReview);
  }
  if (testFailures) {
    prompt += "\n\n" + buildTestFailureFeedbackSection(testFailures);
  }

  log.info(
    {
      task: taskSpec.title,
      model: repoConfig.model,
      maxTurns: repoConfig.maxTurns,
      budget: repoConfig.budgetPerTaskUsd,
      hasReview: !!previousReview,
      hasTestFailures: !!testFailures,
    },
    "Starting coding agent",
  );

  const result = query({
    prompt,
    options: {
      cwd: workingDir,
      model: repoConfig.model,
      maxTurns: repoConfig.maxTurns,
      maxBudgetUsd: repoConfig.budgetPerTaskUsd,
      allowedTools: repoConfig.allowedTools,
      permissionMode: "bypassPermissions",
      allowDangerouslySkipPermissions: true,
      systemPrompt: {
        type: "preset",
        preset: "claude_code",
        append: CODER_SYSTEM_PROMPT_APPEND,
      },
      ...(sessionId ? { resume: sessionId } : {}),
    },
  });

  let resultMessage: SDKResultMessage | undefined;

  for await (const message of result) {
    if (message.type === "assistant") {
      log.debug("Agent turn completed");
    }
    if (message.type === "result") {
      resultMessage = message;
    }
  }

  if (!resultMessage) {
    throw new CodingAgentError("No result message received from coding agent", [], 0);
  }

  // error_max_turns means the agent ran out of turns but may have done useful work.
  // We treat it as a partial success — the orchestrator will check if files changed.
  if (resultMessage.subtype === "error_max_turns") {
    log.warn(
      {
        cost: resultMessage.total_cost_usd,
        turns: resultMessage.num_turns,
      },
      "Coding agent hit max turns — continuing with partial work",
    );

    return {
      sessionId: resultMessage.session_id,
      costUsd: resultMessage.total_cost_usd,
      result: "Agent hit max turns limit. Partial work may have been completed.",
      numTurns: resultMessage.num_turns,
    };
  }

  if (resultMessage.subtype !== "success") {
    throw new CodingAgentError(
      `Coding agent failed: ${resultMessage.subtype}`,
      "errors" in resultMessage ? resultMessage.errors : [],
      resultMessage.total_cost_usd,
    );
  }

  log.info(
    {
      cost: resultMessage.total_cost_usd,
      turns: resultMessage.num_turns,
    },
    "Coding agent completed",
  );

  return {
    sessionId: resultMessage.session_id,
    costUsd: resultMessage.total_cost_usd,
    result: resultMessage.result,
    numTurns: resultMessage.num_turns,
  };
}
