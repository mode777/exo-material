# SDK agent guidance

This directory contains the vendored `@exo/plugin-sdk` (version 1.12.0), the
typed client for the Exo v1 plugin protocol. See [README.md](README.md) for SDK
usage documentation.

## Vendored boundary

SDK source, package metadata, TypeScript/Vitest configuration, and tests are
vendored into this repository and must remain unmodified unless an approved
plan explicitly scopes an SDK change. Do not edit `sdk/src/**`,
`sdk/package.json`, `sdk/tsconfig.json`, `sdk/vitest.config.ts`, or
`sdk/src/**/*.test.ts` to work around plugin bugs or test failures.

Changes here are avoided because the plugin must stay compatible with the Exo
shell and other SDK consumers. Editing the vendored protocol client risks
diverging from the shell's message, handshake, origin-gate, and compatibility
contracts, or silently breaking the repository's vendored-SDK boundary.

## Testing entry point

`@exo/plugin-sdk/testing` (implemented in [`src/testing.ts`](src/testing.ts))
provides the test-only `FakePluginTransport`, which records outgoing envelopes
and injects incoming messages with explicit origin and source metadata. Use it
in plugin tests instead of hand-rolling transport fakes:

```ts
import { FakePluginTransport } from '@exo/plugin-sdk/testing'
```

Run the vendored SDK test suite with:

```bash
npm test --workspace sdk
```

## Shared documentation

- [README.md](README.md) — SDK install, entry points, workspace files, themes, testing, and compatibility policy.
- [../README.md](../README.md) — repository overview and component links.
- [../AGENTS.md](../AGENTS.md) — repository agent guidance and factory boundary.
- [../docs/project-context.md](../docs/project-context.md) — stack, conventions, and boundaries.
- [../docs/architecture.md](../docs/architecture.md) — framework/node architecture.
- [../docs/requirements/](../docs/requirements/) — living requirements docs.
