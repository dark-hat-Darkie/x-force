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
  autoMergeRules?: AutoMergeRules;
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
  plannerModel: string;
  maxTurns: number;
  maxReviewCycles: number;
  maxTestRetries: number;
  timeoutMinutes: number;
  budgetPerTaskUsd: number;
  branchPrefix: string;
  labels: LabelsConfig;
  allowedTools: string[];
  enablePlanning: boolean;
  enableSecurityScan: boolean;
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

/** Top-level xforce configuration */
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
  plannerModel: string;
  maxTurns: number;
  maxReviewCycles: number;
  maxTestRetries: number;
  timeoutMinutes: number;
  budgetPerTaskUsd: number;
  branchPrefix: string;
  labels: LabelsConfig;
  autoMerge: boolean;
  autoMergeRules: AutoMergeRules;
  allowedTools: string[];
  enablePlanning: boolean;
  enableSecurityScan: boolean;
}

/** Rules for auto-merging approved PRs */
export interface AutoMergeRules {
  types: Array<TaskSpec["type"]>;
  maxSize: TaskSpec["size"];
  mergeStrategy: "squash" | "merge" | "rebase";
  requireCleanSecurityScan: boolean;
}

/** Pipeline execution state */
export type PipelineStatus =
  | "parsing_issue"
  | "creating_branch"
  | "planning"
  | "coding"
  | "running_tests"
  | "reviewing"
  | "addressing_review"
  | "merging"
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
  plan?: ImplementationPlan;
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

/** A single step in an implementation plan */
export interface ImplementationStep {
  order: number;
  description: string;
  files: string[];
  rationale: string;
}

/** Structured plan produced by the planning agent */
export interface ImplementationPlan {
  approach: string;
  filesToModify: string[];
  filesToCreate: string[];
  estimatedComplexity: "low" | "medium" | "high";
  risks: string[];
  implementationSteps: ImplementationStep[];
  estimatedTurns: number;
}

/** Result from the planning agent */
export interface PlanningResult {
  plan: ImplementationPlan;
  costUsd: number;
  numTurns: number;
}

/** A single security finding from the scanner */
export interface SecurityFinding {
  severity: "critical" | "high" | "medium" | "low" | "info";
  category: string;
  file: string;
  line?: number;
  description: string;
  recommendation: string;
}

/** Full security scan report */
export interface SecurityReport {
  riskLevel: "critical" | "high" | "medium" | "low" | "none";
  findings: SecurityFinding[];
  recommendations: string[];
  summary: string;
}

/** Result from the security scanner agent */
export interface SecurityScanResult {
  report: SecurityReport;
  costUsd: number;
}

/** Result from attempting to merge a PR */
export interface MergeResult {
  merged: boolean;
  sha?: string;
  error?: string;
}

/** A record of a completed pipeline run, persisted to disk */
export interface PipelineRunRecord {
  id: string;
  repo: string;
  issueNumber: number;
  issueUrl: string;
  prNumber?: number;
  prUrl?: string;
  status: "completed" | "failed";
  totalCostUsd: number;
  durationMs: number;
  reviewCycles: number;
  model: string;
  startedAt: string;
  completedAt: string;
  taskTitle: string;
  taskType: string;
  taskSize: string;
  error?: string;
}

/** Summary of cost tracking data for display */
export interface CostSummary {
  totalCostUsd: number;
  totalRuns: number;
  successfulRuns: number;
  failedRuns: number;
  avgCostPerRun: number;
  avgDurationMs: number;
  costByRepo: Record<string, number>;
}
