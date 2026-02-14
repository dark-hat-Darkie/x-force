import { execa } from "execa";
import { createChildLogger } from "../core/logger.js";
import type { TestResult } from "../core/types.js";

const log = createChildLogger("test-runner");

/** Run the target repo's test suite and capture output */
export async function runTests(params: {
  workingDir: string;
  testCommand: string;
  timeoutMs?: number;
}): Promise<TestResult> {
  const { workingDir, testCommand, timeoutMs = 300_000 } = params;
  const [cmd, ...args] = testCommand.split(" ");

  log.info({ testCommand, workingDir }, "Running tests");
  const start = Date.now();

  try {
    const result = await execa(cmd, args, {
      cwd: workingDir,
      timeout: timeoutMs,
      reject: false,
      all: true,
    });

    const durationMs = Date.now() - start;
    const passed = result.exitCode === 0;

    log.info({ passed, durationMs, exitCode: result.exitCode }, "Tests completed");

    return {
      passed,
      output: result.all ?? result.stdout + "\n" + result.stderr,
      durationMs,
    };
  } catch (error) {
    const durationMs = Date.now() - start;
    const message = error instanceof Error ? error.message : String(error);
    log.error({ error: message, durationMs }, "Test execution failed");

    return {
      passed: false,
      output: message,
      durationMs,
    };
  }
}
