export class XForceError extends Error {
  constructor(
    message: string,
    public readonly code: string,
  ) {
    super(message);
    this.name = "XForceError";
  }
}

export class ConfigError extends XForceError {
  constructor(message: string) {
    super(message, "CONFIG_ERROR");
    this.name = "ConfigError";
  }
}

export class IssueParseError extends XForceError {
  constructor(message: string) {
    super(message, "ISSUE_PARSE_ERROR");
    this.name = "IssueParseError";
  }
}

export class CodingAgentError extends XForceError {
  constructor(
    message: string,
    public readonly errors: string[],
    public readonly costUsd: number,
  ) {
    super(message, "CODING_AGENT_ERROR");
    this.name = "CodingAgentError";
  }
}

export class ReviewerError extends XForceError {
  constructor(message: string) {
    super(message, "REVIEWER_ERROR");
    this.name = "ReviewerError";
  }
}

export class PipelineError extends XForceError {
  constructor(message: string) {
    super(message, "PIPELINE_ERROR");
    this.name = "PipelineError";
  }
}

export class RetryableError extends Error {
  constructor(
    message: string,
    public readonly retryAfterMs?: number,
  ) {
    super(message);
    this.name = "RetryableError";
  }
}

export async function withRetry<T>(
  fn: () => Promise<T>,
  options: {
    maxRetries: number;
    baseDelayMs: number;
    maxDelayMs: number;
    onRetry?: (error: Error, attempt: number) => void;
  },
): Promise<T> {
  let lastError: Error | undefined;
  for (let attempt = 0; attempt <= options.maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error as Error;
      if (attempt === options.maxRetries) break;
      const delay =
        error instanceof RetryableError && error.retryAfterMs
          ? error.retryAfterMs
          : Math.min(options.baseDelayMs * 2 ** attempt, options.maxDelayMs);
      options.onRetry?.(lastError, attempt + 1);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  throw lastError!;
}
