import type { DefaultsConfig } from "./types.js";

export const DEFAULT_CONFIG: DefaultsConfig = {
  model: "claude-sonnet-4-5-20250929",
  reviewerModel: "claude-sonnet-4-5-20250929",
  plannerModel: "claude-sonnet-4-5-20250929",
  maxTurns: 25,
  maxReviewCycles: 3,
  maxTestRetries: 2,
  timeoutMinutes: 30,
  budgetPerTaskUsd: 5.0,
  branchPrefix: "xforce",
  labels: {
    ready: "xforce:ready",
    inProgress: "xforce:in-progress",
    done: "xforce:done",
    failed: "xforce:failed",
  },
  allowedTools: ["Read", "Write", "Edit", "Bash", "Glob", "Grep"],
  enablePlanning: true,
  enableSecurityScan: true,
};

export const CONFIG_FILE_NAMES = [
  "xforce.config.yaml",
  "xforce.config.yml",
  ".xforce/config.yaml",
  ".xforce/config.yml",
];
