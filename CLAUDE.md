# X-Force

AI-powered autonomous development pipeline. Specs go in as GitHub Issues, code comes out as PRs.

## Project Structure

- `src/core/` - Types, config, logging, error handling
- `src/github/` - GitHub API client, issue parsing, branch/PR management
- `src/agents/` - Claude coding agent and reviewer agent (both use Agent SDK)
- `src/pipeline/` - Orchestrator, state machine, feedback loop
- `src/testing/` - Test runner for target repos
- `src/cli/` - CLI commands (yargs)
- `templates/` - Issue templates and example config
- `actions/` - GitHub Actions composite actions
- `workflows/` - Reusable GitHub Actions workflows

## Tech Stack

- TypeScript, ESM, Node.js 20+
- `@anthropic-ai/claude-agent-sdk` for both agents (auth via Claude Code login, no API key needed locally)
- `@octokit/rest` for GitHub API
- `simple-git` for git operations
- `zod` for config validation
- `vitest` for testing

## Commands

- `npm run dev` - Run CLI in dev mode via tsx
- `npm run build` - Build with tsup
- `npm test` - Run tests with vitest
- `npm run typecheck` - Type check
- `npm run lint` - Lint
