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

export class TimeoutError extends XForceError {
  constructor(message: string) {
    super(message, "TIMEOUT_ERROR");
    this.name = "TimeoutError";
  }
}

/** Run a promise with a timeout. Rejects with TimeoutError if the timeout is exceeded. */
export function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label = "Operation"): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new TimeoutError(`${label} timed out after ${Math.round(timeoutMs / 1000)}s`));
    }, timeoutMs);

    promise
      .then((result) => { clearTimeout(timer); resolve(result); })
      .catch((error) => { clearTimeout(timer); reject(error); });
  });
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
