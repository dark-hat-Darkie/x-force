import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { parse as parseYaml } from "yaml";
import { z } from "zod";
import { DEFAULT_CONFIG, CONFIG_FILE_NAMES } from "./constants.js";
import { ConfigError } from "./errors.js";
import type { XForceConfig, ResolvedRepoConfig } from "./types.js";

const LabelsSchema = z.object({
  ready: z.string().default(DEFAULT_CONFIG.labels.ready),
  inProgress: z.string().default(DEFAULT_CONFIG.labels.inProgress),
  done: z.string().default(DEFAULT_CONFIG.labels.done),
  failed: z.string().default(DEFAULT_CONFIG.labels.failed),
});

const AutoMergeRulesSchema = z.object({
  types: z.array(z.enum(["feature", "bugfix", "refactor", "test", "docs"])).default(["bugfix", "test", "docs"]),
  maxSize: z.enum(["xs", "s", "m", "l", "xl"]).default("m"),
  mergeStrategy: z.enum(["squash", "merge", "rebase"]).default("squash"),
  requireCleanSecurityScan: z.boolean().default(true),
});

const RepoConfigSchema = z.object({
  owner: z.string().min(1),
  name: z.string().min(1),
  defaultBranch: z.string().default("main"),
  testCommand: z.string().min(1),
  lintCommand: z.string().optional(),
  buildCommand: z.string().optional(),
  claudeMdPath: z.string().optional(),
  maxTurns: z.number().int().positive().optional(),
  maxReviewCycles: z.number().int().min(1).max(10).optional(),
  maxTestRetries: z.number().int().min(0).max(5).optional(),
  budgetPerTaskUsd: z.number().positive().optional(),
  autoMerge: z.boolean().default(false),
  autoMergeRules: AutoMergeRulesSchema.optional(),
  allowedTools: z.array(z.string()).optional(),
});

const DefaultsSchema = z.object({
  model: z.string().default(DEFAULT_CONFIG.model),
  reviewerModel: z.string().default(DEFAULT_CONFIG.reviewerModel),
  plannerModel: z.string().default(DEFAULT_CONFIG.plannerModel),
  maxTurns: z.number().int().positive().default(DEFAULT_CONFIG.maxTurns),
  maxReviewCycles: z.number().int().min(1).max(10).default(DEFAULT_CONFIG.maxReviewCycles),
  maxTestRetries: z.number().int().min(0).max(5).default(DEFAULT_CONFIG.maxTestRetries),
  timeoutMinutes: z.number().int().positive().default(DEFAULT_CONFIG.timeoutMinutes),
  budgetPerTaskUsd: z.number().positive().default(DEFAULT_CONFIG.budgetPerTaskUsd),
  branchPrefix: z.string().default(DEFAULT_CONFIG.branchPrefix),
  labels: LabelsSchema.default({}),
  allowedTools: z.array(z.string()).default([...DEFAULT_CONFIG.allowedTools]),
  enablePlanning: z.boolean().default(DEFAULT_CONFIG.enablePlanning),
  enableSecurityScan: z.boolean().default(DEFAULT_CONFIG.enableSecurityScan),
});

const XForceConfigSchema = z.object({
  version: z.literal("1"),
  defaults: DefaultsSchema.default({}),
  repos: z.array(RepoConfigSchema).min(1),
  notifications: z
    .object({
      slack: z
        .object({
          webhookUrl: z.string(),
          channels: z
            .object({
              success: z.string().optional(),
              failure: z.string().optional(),
            })
            .optional(),
        })
        .optional(),
      github: z
        .object({
          mentionOnFailure: z.array(z.string()).optional(),
          mentionOnReview: z.array(z.string()).optional(),
        })
        .optional(),
    })
    .optional(),
});

/** Interpolate ${ENV_VAR} references in a string */
function interpolateEnvVars(value: string): string {
  return value.replace(/\$\{([^}]+)\}/g, (_match, varName: string) => {
    const envValue = process.env[varName];
    if (envValue === undefined) {
      throw new ConfigError(`Environment variable ${varName} is not set`);
    }
    return envValue;
  });
}

/** Recursively interpolate env vars in an object */
function interpolateDeep(obj: unknown): unknown {
  if (typeof obj === "string") return interpolateEnvVars(obj);
  if (Array.isArray(obj)) return obj.map(interpolateDeep);
  if (obj !== null && typeof obj === "object") {
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(obj)) {
      result[key] = interpolateDeep(value);
    }
    return result;
  }
  return obj;
}

/** Find the config file by checking known paths */
function findConfigFile(basePath: string): string | null {
  for (const name of CONFIG_FILE_NAMES) {
    const fullPath = resolve(basePath, name);
    if (existsSync(fullPath)) return fullPath;
  }
  return null;
}

/** Load and validate the xforce config file */
export function loadConfig(configPath?: string): XForceConfig {
  let filePath: string;

  if (configPath) {
    filePath = resolve(configPath);
    if (!existsSync(filePath)) {
      throw new ConfigError(`Config file not found: ${filePath}`);
    }
  } else {
    const found = findConfigFile(process.cwd());
    if (!found) {
      throw new ConfigError(
        `No config file found. Create xforce.config.yaml or specify --config path.`,
      );
    }
    filePath = found;
  }

  const raw = readFileSync(filePath, "utf-8");
  const parsed = parseYaml(raw);
  const interpolated = interpolateDeep(parsed);

  const result = XForceConfigSchema.safeParse(interpolated);
  if (!result.success) {
    const errors = result.error.issues
      .map((i) => `  - ${i.path.join(".")}: ${i.message}`)
      .join("\n");
    throw new ConfigError(`Invalid config:\n${errors}`);
  }

  return result.data;
}

/** Resolve config for a specific repo by merging defaults with repo overrides */
export function resolveRepoConfig(config: XForceConfig, owner: string, name: string): ResolvedRepoConfig {
  const repo = config.repos.find((r) => r.owner === owner && r.name === name);
  if (!repo) {
    throw new ConfigError(
      `Repository ${owner}/${name} not found in config. Add it under the 'repos' section.`,
    );
  }

  return {
    owner: repo.owner,
    name: repo.name,
    defaultBranch: repo.defaultBranch,
    testCommand: repo.testCommand,
    lintCommand: repo.lintCommand,
    buildCommand: repo.buildCommand,
    claudeMdPath: repo.claudeMdPath,
    model: config.defaults.model,
    reviewerModel: config.defaults.reviewerModel,
    plannerModel: config.defaults.plannerModel,
    maxTurns: repo.maxTurns ?? config.defaults.maxTurns,
    maxReviewCycles: repo.maxReviewCycles ?? config.defaults.maxReviewCycles,
    maxTestRetries: repo.maxTestRetries ?? config.defaults.maxTestRetries,
    timeoutMinutes: config.defaults.timeoutMinutes,
    budgetPerTaskUsd: repo.budgetPerTaskUsd ?? config.defaults.budgetPerTaskUsd,
    branchPrefix: config.defaults.branchPrefix,
    labels: config.defaults.labels,
    autoMerge: repo.autoMerge,
    autoMergeRules: repo.autoMergeRules ?? {
      types: ["bugfix", "test", "docs"],
      maxSize: "m",
      mergeStrategy: "squash",
      requireCleanSecurityScan: true,
    },
    allowedTools: repo.allowedTools ?? config.defaults.allowedTools,
    enablePlanning: config.defaults.enablePlanning,
    enableSecurityScan: config.defaults.enableSecurityScan,
  };
}
