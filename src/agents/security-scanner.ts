import { query, type SDKResultMessage } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { createChildLogger } from "../core/logger.js";
import { PipelineError } from "../core/errors.js";
import type { TaskSpec, SecurityReport, SecurityScanResult, ResolvedRepoConfig } from "../core/types.js";

const log = createChildLogger("security-scanner");

const SecurityFindingSchema = z.object({
  severity: z.enum(["critical", "high", "medium", "low", "info"]),
  category: z.string(),
  file: z.string(),
  line: z.number().nullable().optional(),
  description: z.string(),
  recommendation: z.string(),
});

const SecurityReportSchema = z.object({
  riskLevel: z.enum(["critical", "high", "medium", "low", "none"]),
  findings: z.array(SecurityFindingSchema),
  recommendations: z.array(z.string()),
  summary: z.string(),
});

const SECURITY_REPORT_JSON_SCHEMA = {
  type: "object",
  properties: {
    riskLevel: { type: "string", enum: ["critical", "high", "medium", "low", "none"] },
    findings: {
      type: "array",
      items: {
        type: "object",
        properties: {
          severity: { type: "string", enum: ["critical", "high", "medium", "low", "info"] },
          category: { type: "string" },
          file: { type: "string" },
          line: { type: ["number", "null"] },
          description: { type: "string" },
          recommendation: { type: "string" },
        },
        required: ["severity", "category", "file", "description", "recommendation"],
      },
    },
    recommendations: { type: "array", items: { type: "string" } },
    summary: { type: "string" },
  },
  required: ["riskLevel", "findings", "recommendations", "summary"],
} as const;

const SECURITY_SCANNER_SYSTEM_PROMPT = `You are a security-focused code reviewer for an automated development pipeline.
Your job is to analyze code diffs for security vulnerabilities and risks.

Focus areas:
1. **Injection**: SQL injection, command injection, XSS, template injection
2. **Authentication/Authorization**: Broken auth, missing access controls, privilege escalation
3. **Secrets**: Hardcoded credentials, API keys, tokens, connection strings
4. **Data Exposure**: Sensitive data in logs, error messages, or responses
5. **Dependencies**: Known vulnerable patterns, unsafe imports
6. **Input Validation**: Missing or inadequate validation, buffer overflows
7. **Cryptography**: Weak algorithms, improper random generation, insecure hashing
8. **Configuration**: Insecure defaults, debug mode in production, CORS misconfiguration

Rules:
- Only report actual vulnerabilities visible in the diff, not hypothetical ones.
- Be specific about file paths and line numbers.
- Provide actionable recommendations.
- Set riskLevel based on the highest severity finding (or "none" if no findings).
- Respond ONLY with the JSON object. No markdown fences, no explanation text.`;

function extractJSON(text: string): string {
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (jsonMatch) return jsonMatch[0];
  throw new PipelineError("Could not extract JSON from security scanner response");
}

function validateReport(parsed: unknown): SecurityReport {
  const validated = SecurityReportSchema.safeParse(parsed);
  if (!validated.success) {
    const errors = validated.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join(", ");
    throw new PipelineError(`Security report validation failed: ${errors}`);
  }
  return {
    ...validated.data,
    findings: validated.data.findings.map((f) => ({
      ...f,
      line: f.line ?? undefined,
    })),
  };
}

export async function runSecurityScanner(params: {
  taskSpec: TaskSpec;
  diff: string;
  repoConfig: ResolvedRepoConfig;
}): Promise<SecurityScanResult> {
  const { taskSpec, diff, repoConfig } = params;

  log.info({ task: taskSpec.title }, "Starting security scan");

  const prompt = `## Security Review Request

**Task**: ${taskSpec.title}
**Type**: ${taskSpec.type}

## Code Diff to Analyze

\`\`\`diff
${diff}
\`\`\`

Analyze this diff for security vulnerabilities. Provide your report as a JSON object matching the required schema.`;

  const result = query({
    prompt,
    options: {
      model: repoConfig.reviewerModel,
      maxTurns: 5,
      tools: [],
      systemPrompt: SECURITY_SCANNER_SYSTEM_PROMPT,
      permissionMode: "bypassPermissions",
      allowDangerouslySkipPermissions: true,
      outputFormat: {
        type: "json_schema",
        schema: SECURITY_REPORT_JSON_SCHEMA as Record<string, unknown>,
      },
    },
  });

  let resultMessage: SDKResultMessage | undefined;

  for await (const message of result) {
    if (message.type === "result") {
      resultMessage = message;
    }
  }

  if (!resultMessage) {
    throw new PipelineError("No result message received from security scanner");
  }

  const isSuccess = resultMessage.subtype === "success";
  const isMaxTurns = resultMessage.subtype === "error_max_turns";

  if (!isSuccess && !isMaxTurns) {
    const errorDetail =
      "errors" in resultMessage ? resultMessage.errors.join(", ") : "unknown";
    throw new PipelineError(
      `Security scanner failed (${resultMessage.subtype}): ${errorDetail}`,
    );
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
        `Security scanner returned invalid JSON: ${String(resultMessage.result).slice(0, 200)}`,
      );
    }
  } else {
    throw new PipelineError("Security scanner produced no output");
  }

  const report = validateReport(parsed);

  log.info(
    {
      riskLevel: report.riskLevel,
      findingCount: report.findings.length,
    },
    "Security scan completed",
  );

  return {
    report,
    costUsd: resultMessage.total_cost_usd,
  };
}
