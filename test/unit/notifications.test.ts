import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock GitHub client
vi.mock("../../src/github/client.js", () => ({
  addComment: vi.fn().mockResolvedValue(undefined),
}));

// Mock global fetch for Slack webhook
const mockFetch = vi.fn().mockResolvedValue({ ok: true });
vi.stubGlobal("fetch", mockFetch);

import { notify } from "../../src/notifications/sender.js";
import { addComment } from "../../src/github/client.js";
import type { PipelineState, NotificationsConfig } from "../../src/core/types.js";

function makeState(overrides: Partial<PipelineState> = {}): PipelineState {
  return {
    id: "test-123",
    taskSpec: {
      title: "Add feature",
      context: "Test context",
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
    status: "completed",
    branchName: "xforce/1-add-feature",
    reviewCycle: 0,
    testRetry: 0,
    totalCostUsd: 1.50,
    logs: [],
    startedAt: new Date(),
    prNumber: 99,
    prUrl: "https://github.com/org/repo/pull/99",
    ...overrides,
  };
}

describe("notify", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("does nothing when config is undefined", async () => {
    await notify({
      config: undefined,
      state: makeState(),
      event: "completed",
      owner: "org",
      repo: "repo",
      issueNumber: 1,
    });

    expect(mockFetch).not.toHaveBeenCalled();
    expect(vi.mocked(addComment)).not.toHaveBeenCalled();
  });

  it("sends Slack notification on completion", async () => {
    const config: NotificationsConfig = {
      slack: {
        webhookUrl: "https://hooks.slack.com/test",
        channels: { success: "#builds" },
      },
    };

    await notify({
      config,
      state: makeState(),
      event: "completed",
      owner: "org",
      repo: "repo",
      issueNumber: 1,
    });

    expect(mockFetch).toHaveBeenCalledOnce();
    expect(mockFetch).toHaveBeenCalledWith(
      "https://hooks.slack.com/test",
      expect.objectContaining({
        method: "POST",
        headers: { "Content-Type": "application/json" },
      }),
    );

    const body = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(body.text).toContain("Add feature");
    expect(body.text).toContain("Pipeline completed");
  });

  it("sends Slack notification on failure", async () => {
    const config: NotificationsConfig = {
      slack: {
        webhookUrl: "https://hooks.slack.com/test",
      },
    };

    await notify({
      config,
      state: makeState({ status: "failed", error: "Tests failed" }),
      event: "failed",
      owner: "org",
      repo: "repo",
      issueNumber: 1,
    });

    const body = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(body.text).toContain("failed");
    expect(body.text).toContain("Tests failed");
  });

  it("posts GitHub mention on failure", async () => {
    const config: NotificationsConfig = {
      github: {
        mentionOnFailure: ["@org/leads", "@alice"],
      },
    };

    await notify({
      config,
      state: makeState({ status: "failed", error: "Timeout" }),
      event: "failed",
      owner: "org",
      repo: "repo",
      issueNumber: 1,
    });

    expect(vi.mocked(addComment)).toHaveBeenCalledWith(
      "org", "repo", 1,
      expect.stringContaining("@org/leads"),
    );
  });

  it("posts GitHub mention on completed for reviewers", async () => {
    const config: NotificationsConfig = {
      github: {
        mentionOnReview: ["@org/reviewers"],
      },
    };

    await notify({
      config,
      state: makeState(),
      event: "completed",
      owner: "org",
      repo: "repo",
      issueNumber: 1,
    });

    expect(vi.mocked(addComment)).toHaveBeenCalledWith(
      "org", "repo", 1,
      expect.stringContaining("@org/reviewers"),
    );
  });

  it("does not post mention for unrelated events", async () => {
    const config: NotificationsConfig = {
      github: {
        mentionOnFailure: ["@admin"],
      },
    };

    await notify({
      config,
      state: makeState(),
      event: "started",
      owner: "org",
      repo: "repo",
      issueNumber: 1,
    });

    expect(vi.mocked(addComment)).not.toHaveBeenCalled();
  });

  it("handles Slack webhook failure gracefully", async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, status: 500 });

    const config: NotificationsConfig = {
      slack: { webhookUrl: "https://hooks.slack.com/bad" },
    };

    // Should not throw
    await notify({
      config,
      state: makeState(),
      event: "completed",
      owner: "org",
      repo: "repo",
      issueNumber: 1,
    });
  });
});
