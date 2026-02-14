import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock execa before importing the module
vi.mock("execa", () => ({
  execa: vi.fn(),
}));

import { runTests } from "../../src/testing/test-runner.js";
import { execa } from "execa";

const mockedExeca = vi.mocked(execa);

describe("runTests", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns passed=true when exit code is 0", async () => {
    mockedExeca.mockResolvedValue({
      exitCode: 0,
      all: "All tests passed\n3 passing",
      stdout: "",
      stderr: "",
    } as any);

    const result = await runTests({
      workingDir: "/tmp/repo",
      testCommand: "npm test",
    });

    expect(result.passed).toBe(true);
    expect(result.output).toContain("All tests passed");
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
  });

  it("returns passed=false when exit code is non-zero", async () => {
    mockedExeca.mockResolvedValue({
      exitCode: 1,
      all: "FAIL: 2 tests failed",
      stdout: "",
      stderr: "",
    } as any);

    const result = await runTests({
      workingDir: "/tmp/repo",
      testCommand: "npm test",
    });

    expect(result.passed).toBe(false);
    expect(result.output).toContain("FAIL: 2 tests failed");
  });

  it("splits test command into cmd and args", async () => {
    mockedExeca.mockResolvedValue({
      exitCode: 0,
      all: "ok",
      stdout: "",
      stderr: "",
    } as any);

    await runTests({
      workingDir: "/tmp/repo",
      testCommand: "pytest -x --verbose",
    });

    expect(mockedExeca).toHaveBeenCalledWith(
      "pytest",
      ["-x", "--verbose"],
      expect.objectContaining({
        cwd: "/tmp/repo",
        reject: false,
        all: true,
      }),
    );
  });

  it("uses custom timeout", async () => {
    mockedExeca.mockResolvedValue({
      exitCode: 0,
      all: "ok",
      stdout: "",
      stderr: "",
    } as any);

    await runTests({
      workingDir: "/tmp/repo",
      testCommand: "npm test",
      timeoutMs: 60000,
    });

    expect(mockedExeca).toHaveBeenCalledWith(
      "npm",
      ["test"],
      expect.objectContaining({ timeout: 60000 }),
    );
  });

  it("defaults to 300s timeout", async () => {
    mockedExeca.mockResolvedValue({
      exitCode: 0,
      all: "ok",
      stdout: "",
      stderr: "",
    } as any);

    await runTests({
      workingDir: "/tmp/repo",
      testCommand: "npm test",
    });

    expect(mockedExeca).toHaveBeenCalledWith(
      "npm",
      ["test"],
      expect.objectContaining({ timeout: 300_000 }),
    );
  });

  it("returns failed with error message on exception", async () => {
    mockedExeca.mockRejectedValue(new Error("Command not found: pytest"));

    const result = await runTests({
      workingDir: "/tmp/repo",
      testCommand: "pytest",
    });

    expect(result.passed).toBe(false);
    expect(result.output).toContain("Command not found: pytest");
  });

  it("falls back to stdout+stderr when all is undefined", async () => {
    mockedExeca.mockResolvedValue({
      exitCode: 0,
      all: undefined,
      stdout: "stdout output",
      stderr: "stderr output",
    } as any);

    const result = await runTests({
      workingDir: "/tmp/repo",
      testCommand: "npm test",
    });

    expect(result.output).toContain("stdout output");
    expect(result.output).toContain("stderr output");
  });
});
