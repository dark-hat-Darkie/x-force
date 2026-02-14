import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { join } from "node:path";
import { mkdtemp, readFile, rm, access } from "node:fs/promises";
import { tmpdir } from "node:os";
import { initCommand } from "../../src/cli/commands/init.js";

describe("initCommand", () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), "xforce-init-test-"));
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  it("creates all scaffold files", async () => {
    await initCommand({ path: tempDir, owner: "test-org", name: "test-repo" });

    // Check workflow
    const workflow = await readFile(join(tempDir, ".github", "workflows", "xforce.yml"), "utf-8");
    expect(workflow).toContain("xforce:ready");
    expect(workflow).toContain("test-org/xforce/actions/run-pipeline@main");

    // Check config
    const config = await readFile(join(tempDir, "xforce.config.yaml"), "utf-8");
    expect(config).toContain('owner: "test-org"');
    expect(config).toContain('name: "test-repo"');

    // Check issue templates
    await expect(access(join(tempDir, ".github", "ISSUE_TEMPLATE", "feature-request.yml"))).resolves.toBeUndefined();
    await expect(access(join(tempDir, ".github", "ISSUE_TEMPLATE", "bug-fix.yml"))).resolves.toBeUndefined();
    await expect(access(join(tempDir, ".github", "ISSUE_TEMPLATE", "refactor.yml"))).resolves.toBeUndefined();
  });

  it("uses custom branch and test command", async () => {
    await initCommand({
      path: tempDir,
      owner: "org",
      name: "app",
      branch: "develop",
      testCommand: "pytest -x",
    });

    const config = await readFile(join(tempDir, "xforce.config.yaml"), "utf-8");
    expect(config).toContain('defaultBranch: "develop"');
    expect(config).toContain('testCommand: "pytest -x"');
  });

  it("does not overwrite existing files", async () => {
    // Run init twice
    await initCommand({ path: tempDir, owner: "org", name: "app" });

    const originalConfig = await readFile(join(tempDir, "xforce.config.yaml"), "utf-8");

    // Run again — should not overwrite
    await initCommand({ path: tempDir, owner: "different-org", name: "different-app" });

    const afterConfig = await readFile(join(tempDir, "xforce.config.yaml"), "utf-8");
    expect(afterConfig).toBe(originalConfig); // Unchanged
    expect(afterConfig).toContain('owner: "org"'); // Still original
  });

  it("defaults owner from directory name", async () => {
    await initCommand({ path: tempDir });

    const config = await readFile(join(tempDir, "xforce.config.yaml"), "utf-8");
    expect(config).toContain('owner: "your-org"');
  });
});
