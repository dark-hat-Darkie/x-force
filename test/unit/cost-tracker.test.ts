import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { join } from "node:path";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import {
  appendRecord,
  readRecords,
  summarize,
  buildRecordFromState,
  getHistoryPath,
} from "../../src/tracking/cost-tracker.js";
import { makeRunRecord } from "../helpers/mocks.js";
import type { PipelineState, ResolvedRepoConfig } from "../../src/core/types.js";

describe("cost-tracker", () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), "xforce-cost-test-"));
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  describe("getHistoryPath", () => {
    it("uses provided base path", () => {
      expect(getHistoryPath("/custom/dir")).toBe("/custom/dir/history.jsonl");
    });
  });

  describe("appendRecord", () => {
    it("creates directory and writes JSONL line", async () => {
      const subDir = join(tempDir, "nested");
      const record = makeRunRecord();
      await appendRecord(record, subDir);

      const content = await readFile(join(subDir, "history.jsonl"), "utf-8");
      const parsed = JSON.parse(content.trim());
      expect(parsed.id).toBe("run-123");
      expect(parsed.repo).toBe("org/repo");
    });

    it("appends multiple records", async () => {
      await appendRecord(makeRunRecord({ id: "run-1" }), tempDir);
      await appendRecord(makeRunRecord({ id: "run-2" }), tempDir);

      const content = await readFile(join(tempDir, "history.jsonl"), "utf-8");
      const lines = content.trim().split("\n");
      expect(lines).toHaveLength(2);
      expect(JSON.parse(lines[0]).id).toBe("run-1");
      expect(JSON.parse(lines[1]).id).toBe("run-2");
    });
  });

  describe("readRecords", () => {
    it("returns empty array when file does not exist", async () => {
      const records = await readRecords(undefined, tempDir);
      expect(records).toEqual([]);
    });

    it("parses valid JSONL", async () => {
      await appendRecord(makeRunRecord({ id: "r1" }), tempDir);
      await appendRecord(makeRunRecord({ id: "r2" }), tempDir);

      const records = await readRecords(undefined, tempDir);
      expect(records).toHaveLength(2);
      expect(records[0].id).toBe("r1");
      expect(records[1].id).toBe("r2");
    });

    it("filters by repo", async () => {
      await appendRecord(makeRunRecord({ repo: "org/app" }), tempDir);
      await appendRecord(makeRunRecord({ repo: "org/other" }), tempDir);

      const records = await readRecords({ repo: "org/app" }, tempDir);
      expect(records).toHaveLength(1);
      expect(records[0].repo).toBe("org/app");
    });

    it("filters by since date", async () => {
      await appendRecord(makeRunRecord({ startedAt: "2025-01-01T00:00:00Z" }), tempDir);
      await appendRecord(makeRunRecord({ startedAt: "2025-06-01T00:00:00Z" }), tempDir);

      const records = await readRecords({ since: new Date("2025-03-01") }, tempDir);
      expect(records).toHaveLength(1);
      expect(records[0].startedAt).toBe("2025-06-01T00:00:00Z");
    });

    it("filters by until date", async () => {
      await appendRecord(makeRunRecord({ startedAt: "2025-01-01T00:00:00Z" }), tempDir);
      await appendRecord(makeRunRecord({ startedAt: "2025-06-01T00:00:00Z" }), tempDir);

      const records = await readRecords({ until: new Date("2025-03-01") }, tempDir);
      expect(records).toHaveLength(1);
      expect(records[0].startedAt).toBe("2025-01-01T00:00:00Z");
    });

    it("skips malformed lines", async () => {
      const { appendFile } = await import("node:fs/promises");
      const filePath = join(tempDir, "history.jsonl");
      await appendFile(filePath, "not valid json\n", "utf-8");
      await appendRecord(makeRunRecord({ id: "valid" }), tempDir);

      const records = await readRecords(undefined, tempDir);
      expect(records).toHaveLength(1);
      expect(records[0].id).toBe("valid");
    });
  });

  describe("summarize", () => {
    it("returns zeros for empty records", () => {
      const summary = summarize([]);
      expect(summary.totalRuns).toBe(0);
      expect(summary.totalCostUsd).toBe(0);
      expect(summary.avgCostPerRun).toBe(0);
    });

    it("computes correct totals and averages", () => {
      const records = [
        makeRunRecord({ totalCostUsd: 1.0, durationMs: 60000, status: "completed" }),
        makeRunRecord({ totalCostUsd: 2.0, durationMs: 120000, status: "completed" }),
        makeRunRecord({ totalCostUsd: 0.5, durationMs: 30000, status: "failed" }),
      ];

      const summary = summarize(records);
      expect(summary.totalRuns).toBe(3);
      expect(summary.successfulRuns).toBe(2);
      expect(summary.failedRuns).toBe(1);
      expect(summary.totalCostUsd).toBeCloseTo(3.5);
      expect(summary.avgCostPerRun).toBeCloseTo(3.5 / 3);
      expect(summary.avgDurationMs).toBeCloseTo(70000);
    });

    it("computes per-repo breakdown", () => {
      const records = [
        makeRunRecord({ repo: "org/app", totalCostUsd: 1.0 }),
        makeRunRecord({ repo: "org/app", totalCostUsd: 2.0 }),
        makeRunRecord({ repo: "org/other", totalCostUsd: 0.5 }),
      ];

      const summary = summarize(records);
      expect(summary.costByRepo["org/app"]).toBeCloseTo(3.0);
      expect(summary.costByRepo["org/other"]).toBeCloseTo(0.5);
    });
  });

  describe("buildRecordFromState", () => {
    it("converts PipelineState to PipelineRunRecord", () => {
      const now = new Date();
      const state: PipelineState = {
        id: "pipe-456",
        taskSpec: {
          title: "Fix bug",
          context: "Fix the login bug",
          acceptanceCriteria: [],
          affectedFiles: [],
          edgeCases: [],
          priority: "high",
          type: "bugfix",
          size: "s",
          issueNumber: 10,
          issueUrl: "https://github.com/org/repo/issues/10",
          repoOwner: "org",
          repoName: "repo",
        },
        status: "completed",
        branchName: "xforce/10-fix-bug",
        prNumber: 50,
        prUrl: "https://github.com/org/repo/pull/50",
        reviewCycle: 2,
        testRetry: 0,
        totalCostUsd: 3.25,
        logs: [],
        startedAt: now,
        completedAt: new Date(now.getTime() + 180000),
      };

      const repoConfig = {
        owner: "org",
        name: "repo",
        model: "claude-sonnet-4-5-20250929",
      } as ResolvedRepoConfig;

      const record = buildRecordFromState(state, repoConfig);
      expect(record.id).toBe("pipe-456");
      expect(record.repo).toBe("org/repo");
      expect(record.issueNumber).toBe(10);
      expect(record.prNumber).toBe(50);
      expect(record.status).toBe("completed");
      expect(record.totalCostUsd).toBe(3.25);
      expect(record.durationMs).toBe(180000);
      expect(record.reviewCycles).toBe(2);
      expect(record.taskTitle).toBe("Fix bug");
      expect(record.taskType).toBe("bugfix");
      expect(record.taskSize).toBe("s");
    });

    it("sets status to failed for failed pipelines", () => {
      const state = {
        id: "pipe-789",
        taskSpec: {
          title: "Task",
          context: "",
          acceptanceCriteria: [],
          affectedFiles: [],
          edgeCases: [],
          priority: "medium",
          type: "feature",
          size: "m",
          issueNumber: 1,
          issueUrl: "https://github.com/org/repo/issues/1",
          repoOwner: "org",
          repoName: "repo",
        },
        status: "failed",
        branchName: "",
        reviewCycle: 0,
        testRetry: 0,
        totalCostUsd: 0.5,
        logs: [],
        startedAt: new Date(),
        completedAt: new Date(),
        error: "Timeout",
      } as PipelineState;

      const repoConfig = { owner: "org", name: "repo", model: "test" } as ResolvedRepoConfig;
      const record = buildRecordFromState(state, repoConfig);
      expect(record.status).toBe("failed");
      expect(record.error).toBe("Timeout");
    });
  });
});
