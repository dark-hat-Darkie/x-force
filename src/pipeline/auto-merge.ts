import { createChildLogger } from "../core/logger.js";
import type { TaskSpec, ResolvedRepoConfig, SecurityReport } from "../core/types.js";

const log = createChildLogger("auto-merge");

const SIZE_ORDER: Record<TaskSpec["size"], number> = {
  xs: 1,
  s: 2,
  m: 3,
  l: 4,
  xl: 5,
};

export function isAutoMergeEligible(params: {
  taskSpec: TaskSpec;
  repoConfig: ResolvedRepoConfig;
  securityReport?: SecurityReport;
}): { eligible: boolean; reasons: string[] } {
  const { taskSpec, repoConfig, securityReport } = params;
  const rules = repoConfig.autoMergeRules;
  const reasons: string[] = [];

  if (!repoConfig.autoMerge) {
    return { eligible: false, reasons: ["Auto-merge is disabled for this repo"] };
  }

  if (!rules.types.includes(taskSpec.type)) {
    reasons.push(
      `Task type "${taskSpec.type}" is not in allowed types: [${rules.types.join(", ")}]`,
    );
  }

  if (SIZE_ORDER[taskSpec.size] > SIZE_ORDER[rules.maxSize]) {
    reasons.push(`Task size "${taskSpec.size}" exceeds max size "${rules.maxSize}"`);
  }

  if (rules.requireCleanSecurityScan && securityReport) {
    const hasCriticalOrHigh = securityReport.findings.some(
      (f) => f.severity === "critical" || f.severity === "high",
    );
    if (hasCriticalOrHigh) {
      reasons.push("Security scan found critical or high severity issues");
    }
  }

  if (reasons.length > 0) {
    log.info({ reasons }, "PR not eligible for auto-merge");
  }

  return { eligible: reasons.length === 0, reasons };
}
