import { createChildLogger } from "../core/logger.js";
import { addComment } from "../github/client.js";
import type { NotificationsConfig, PipelineState } from "../core/types.js";

const log = createChildLogger("notifications");

type PipelineEvent = "started" | "tests_passed" | "tests_failed" | "review_approved" | "review_rejected" | "completed" | "failed";

/** Send a Slack notification via incoming webhook */
async function sendSlackWebhook(webhookUrl: string, message: SlackMessage): Promise<void> {
  try {
    const response = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(message),
    });

    if (!response.ok) {
      log.warn({ status: response.status }, "Slack webhook request failed");
    }
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    log.warn({ error: msg }, "Failed to send Slack notification");
  }
}

interface SlackMessage {
  text: string;
  blocks?: SlackBlock[];
}

interface SlackBlock {
  type: string;
  text?: { type: string; text: string };
  elements?: Array<{ type: string; text: string }>;
}

/** Format a pipeline event as a Slack message */
function formatSlackMessage(state: PipelineState, event: PipelineEvent): SlackMessage {
  const taskTitle = state.taskSpec?.title ?? "Unknown task";
  const pipelineId = state.id;
  const cost = `$${state.totalCostUsd.toFixed(4)}`;

  const eventDescriptions: Record<PipelineEvent, string> = {
    started: `Pipeline started for: *${taskTitle}*`,
    tests_passed: `Tests passed for: *${taskTitle}*`,
    tests_failed: `Tests failed for: *${taskTitle}*`,
    review_approved: `Review approved for: *${taskTitle}*`,
    review_rejected: `Review rejected for: *${taskTitle}* (cycle ${state.reviewCycle + 1})`,
    completed: `Pipeline completed for: *${taskTitle}*\nPR: ${state.prUrl ?? "N/A"}\nCost: ${cost}`,
    failed: `Pipeline failed for: *${taskTitle}*\nError: ${state.error ?? "Unknown"}\nCost: ${cost}`,
  };

  const icons: Record<PipelineEvent, string> = {
    started: ":rocket:",
    tests_passed: ":white_check_mark:",
    tests_failed: ":x:",
    review_approved: ":thumbsup:",
    review_rejected: ":eyes:",
    completed: ":tada:",
    failed: ":rotating_light:",
  };

  return {
    text: `${icons[event]} [X-Force ${pipelineId}] ${eventDescriptions[event]}`,
  };
}

/** Determine the Slack channel for an event */
function getSlackChannel(config: NotificationsConfig, event: PipelineEvent): string | undefined {
  if (!config.slack?.channels) return undefined;
  if (event === "completed" || event === "review_approved" || event === "tests_passed") {
    return config.slack.channels.success;
  }
  if (event === "failed" || event === "tests_failed") {
    return config.slack.channels.failure;
  }
  return undefined;
}

/** Post @mentions on a GitHub issue for relevant events */
async function postGitHubMentions(
  config: NotificationsConfig,
  owner: string,
  repo: string,
  issueNumber: number,
  event: PipelineEvent,
  state: PipelineState,
): Promise<void> {
  const github = config.github;
  if (!github) return;

  let mentions: string[] = [];
  let message = "";

  if (event === "failed" && github.mentionOnFailure?.length) {
    mentions = github.mentionOnFailure;
    message = `X-Force pipeline failed. ${mentions.join(" ")} — please review.\n\n**Error**: ${state.error ?? "Unknown"}`;
  }

  if ((event === "completed" || event === "review_approved") && github.mentionOnReview?.length) {
    mentions = github.mentionOnReview;
    message = `X-Force pipeline completed. ${mentions.join(" ")} — PR ready for review: ${state.prUrl ?? "N/A"}`;
  }

  if (message) {
    try {
      await addComment(owner, repo, issueNumber, message);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      log.warn({ error: msg }, "Failed to post GitHub mention");
    }
  }
}

/** Send all configured notifications for a pipeline event */
export async function notify(params: {
  config: NotificationsConfig | undefined;
  state: PipelineState;
  event: PipelineEvent;
  owner: string;
  repo: string;
  issueNumber: number;
}): Promise<void> {
  const { config, state, event, owner, repo, issueNumber } = params;
  if (!config) return;

  const promises: Promise<void>[] = [];

  // Slack notification
  if (config.slack?.webhookUrl) {
    const message = formatSlackMessage(state, event);
    promises.push(sendSlackWebhook(config.slack.webhookUrl, message));
  }

  // GitHub mentions
  promises.push(postGitHubMentions(config, owner, repo, issueNumber, event, state));

  // Fire all notifications in parallel, don't block pipeline on failures
  await Promise.allSettled(promises);
}
