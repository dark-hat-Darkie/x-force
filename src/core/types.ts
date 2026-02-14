/** Parsed from a structured GitHub Issue body */
export interface TaskSpec {
  title: string;
  context: string;
  acceptanceCriteria: string[];
  affectedFiles: string[];
  edgeCases: string[];
  priority: "critical" | "high" | "medium" | "low";
  type: "feature" | "bugfix" | "refactor" | "test" | "docs";
  size: "xs" | "s" | "m" | "l" | "xl";
  issueNumber: number;
  issueUrl: string;
  repoOwner: string;
  repoName: string;
}

/** Configuration for a single target repository */
export interface RepoConfig {
  owner: string;
  name: string;
  defaultBranch: string;
  testCommand: string;
  lintCommand?: string;
  buildCommand?: string;
  claudeMdPath?: string;
  maxTurns?: number;
  maxReviewCycles?: number;
  maxTestRetries?: number;
  budgetPerTaskUsd?: number;
  autoMerge: boolean;
  allowedTools?: string[];
}

/** Label configuration */
export interface LabelsConfig {
  ready: string;
  inProgress: string;
  done: string;
  failed: string;
}

/** Default settings applied to all repos unless overridden */
export interface DefaultsConfig {
  model: string;
  reviewerModel: string;
  maxTurns: number;
  maxReviewCycles: number;
  maxTestRetries: number;
  timeoutMinutes: number;
  budgetPerTaskUsd: number;
  branchPrefix: string;
  labels: LabelsConfig;
  allowedTools: string[];
}

/** Slack notification config */
export interface SlackConfig {
  webhookUrl: string;
  channels?: {
    success?: string;
    failure?: string;
  };
}

/** GitHub notification config */
export interface GitHubNotifyConfig {
  mentionOnFailure?: string[];
  mentionOnReview?: string[];
}

/** Notifications config */
export interface NotificationsConfig {
  slack?: SlackConfig;
  github?: GitHubNotifyConfig;
}

/** Top-level x-force configuration */
export interface XForceConfig {
  version: string;
  defaults: DefaultsConfig;
  repos: RepoConfig[];
  notifications?: NotificationsConfig;
}

/** Resolved config for a specific repo (defaults merged with repo overrides) */
export interface ResolvedRepoConfig {
  owner: string;
  name: string;
  defaultBranch: string;
  testCommand: string;
  lintCommand?: string;
  buildCommand?: string;
  claudeMdPath?: string;
  model: string;
  reviewerModel: string;
  maxTurns: number;
  maxReviewCycles: number;
  maxTestRetries: number;
  timeoutMinutes: number;
  budgetPerTaskUsd: number;
  branchPrefix: string;
  labels: LabelsConfig;
  autoMerge: boolean;
  allowedTools: string[];
}

/** Pipeline execution state */
export type PipelineStatus =
  | "parsing_issue"
  | "creating_branch"
  | "coding"
  | "running_tests"
  | "reviewing"
  | "addressing_review"
  | "awaiting_human"
  | "completed"
  | "failed";

/** A single log entry in the pipeline */
export interface PipelineLogEntry {
  timestamp: Date;
  status: PipelineStatus;
  message: string;
  costUsd?: number;
}

/** Full pipeline state at any point */
export interface PipelineState {
  id: string;
  taskSpec: TaskSpec;
  status: PipelineStatus;
  branchName: string;
  prNumber?: number;
  prUrl?: string;
  reviewCycle: number;
  testRetry: number;
  totalCostUsd: number;
  logs: PipelineLogEntry[];
  startedAt: Date;
  completedAt?: Date;
  error?: string;
}

/** Result from the coding agent */
export interface CodingResult {
  sessionId: string;
  costUsd: number;
  result: string;
  numTurns: number;
  filesChanged?: string[];
}

/** A single issue found during review */
export interface ReviewIssue {
  severity: "critical" | "major" | "minor" | "suggestion";
  file: string;
  line?: number;
  description: string;
  suggestedFix?: string;
}

/** Result from the reviewer agent */
export interface ReviewResult {
  approved: boolean;
  summary: string;
  issues: ReviewIssue[];
  securityConcerns: string[];
  specAdherence: {
    met: string[];
    unmet: string[];
  };
}

/** Result from running the target repo's test suite */
export interface TestResult {
  passed: boolean;
  output: string;
  durationMs: number;
}
