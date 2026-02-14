import type { PipelineStatus } from "../core/types.js";
import { PipelineError } from "../core/errors.js";

const VALID_TRANSITIONS: Record<PipelineStatus, PipelineStatus[]> = {
  parsing_issue: ["creating_branch", "failed"],
  creating_branch: ["planning", "coding", "failed"],
  planning: ["coding", "failed"],
  coding: ["running_tests", "failed"],
  running_tests: ["reviewing", "coding", "failed"],
  reviewing: ["awaiting_human", "addressing_review", "merging", "failed"],
  addressing_review: ["coding", "failed"],
  merging: ["completed", "awaiting_human", "failed"],
  awaiting_human: ["completed", "failed"],
  completed: [],
  failed: [],
};

export function validateTransition(from: PipelineStatus, to: PipelineStatus): void {
  const valid = VALID_TRANSITIONS[from];
  if (!valid.includes(to)) {
    throw new PipelineError(`Invalid state transition: ${from} -> ${to}`);
  }
}

export function isTerminal(status: PipelineStatus): boolean {
  return status === "completed" || status === "failed";
}
