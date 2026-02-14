import { IssueParseError } from "../core/errors.js";
import type { TaskSpec } from "../core/types.js";

/** Extract a section's content from markdown by heading */
function extractSection(body: string, heading: string): string | null {
  // Find the heading line
  const headingRegex = new RegExp(`^#{2,3}\\s+${escapeRegex(heading)}\\s*$`, "mi");
  const headingMatch = headingRegex.exec(body);
  if (!headingMatch) return null;

  // Get everything after the heading until the next heading or end of string
  const startIdx = headingMatch.index + headingMatch[0].length;
  const rest = body.slice(startIdx);
  const nextHeadingMatch = rest.match(/\n#{2,3}\s+/);
  const content = nextHeadingMatch ? rest.slice(0, nextHeadingMatch.index) : rest;
  const trimmed = content.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Parse a bullet list section into an array of strings */
function parseBulletList(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.replace(/^[-*]\s*(\[[ x]\]\s*)?/, "").trim())
    .filter((line) => line.length > 0);
}

/** Map label names to priority values */
function extractPriority(labels: string[]): TaskSpec["priority"] {
  for (const label of labels) {
    const lower = label.toLowerCase();
    if (lower.includes("critical")) return "critical";
    if (lower.includes("priority/high") || lower === "high") return "high";
    if (lower.includes("priority/medium") || lower === "medium") return "medium";
    if (lower.includes("priority/low") || lower === "low") return "low";
  }
  return "medium";
}

/** Map label names to task type */
function extractType(labels: string[]): TaskSpec["type"] {
  for (const label of labels) {
    const lower = label.toLowerCase();
    if (lower.includes("feature") || lower.includes("enhancement")) return "feature";
    if (lower.includes("bug")) return "bugfix";
    if (lower.includes("refactor")) return "refactor";
    if (lower.includes("test")) return "test";
    if (lower.includes("doc")) return "docs";
  }
  return "feature";
}

/** Map label or section content to size */
function extractSize(labels: string[], body: string): TaskSpec["size"] {
  // Check labels first
  for (const label of labels) {
    const lower = label.toLowerCase();
    if (lower.includes("size/xs") || lower.includes("extra small")) return "xs";
    if (lower.includes("size/s") || lower === "small") return "s";
    if (lower.includes("size/m") || lower === "medium") return "m";
    if (lower.includes("size/l") && !lower.includes("xl")) return "l";
    if (lower.includes("size/xl") || lower.includes("extra large")) return "xl";
  }

  // Check for Estimated Size section (from GitHub issue form)
  const sizeSection = extractSection(body, "Estimated Size");
  if (sizeSection) {
    const lower = sizeSection.toLowerCase();
    if (lower.includes("xs") || lower.includes("extra small")) return "xs";
    if (lower.includes("xl") || lower.includes("extra large")) return "xl";
    if (lower.includes("< 50") || lower.match(/\bs\b/)) return "s";
    if (lower.includes("150-500") || lower.match(/\bm\b/)) return "m";
    if (lower.includes("500-1000") || lower.match(/\bl\b/)) return "l";
  }

  return "m";
}

/** Parse a structured GitHub issue body into a TaskSpec */
export function parseIssueBody(params: {
  title: string;
  body: string;
  labels: string[];
  issueNumber: number;
  issueUrl: string;
  repoOwner: string;
  repoName: string;
}): TaskSpec {
  const { title, body, labels, issueNumber, issueUrl, repoOwner, repoName } = params;

  if (!body || body.trim().length === 0) {
    throw new IssueParseError("Issue body is empty");
  }

  const context = extractSection(body, "Context");
  if (!context) {
    throw new IssueParseError('Missing required section: "## Context"');
  }

  const criteriaSection = extractSection(body, "Acceptance Criteria");
  if (!criteriaSection) {
    throw new IssueParseError('Missing required section: "## Acceptance Criteria"');
  }
  const acceptanceCriteria = parseBulletList(criteriaSection);
  if (acceptanceCriteria.length === 0) {
    throw new IssueParseError("Acceptance Criteria section has no items");
  }

  const filesSection = extractSection(body, "Affected Files");
  const affectedFiles = filesSection ? parseBulletList(filesSection) : [];

  const edgeCasesSection = extractSection(body, "Edge Cases");
  const edgeCases = edgeCasesSection ? parseBulletList(edgeCasesSection) : [];

  return {
    title,
    context,
    acceptanceCriteria,
    affectedFiles,
    edgeCases,
    priority: extractPriority(labels),
    type: extractType(labels),
    size: extractSize(labels, body),
    issueNumber,
    issueUrl,
    repoOwner,
    repoName,
  };
}
