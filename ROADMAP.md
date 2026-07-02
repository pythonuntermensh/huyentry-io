# ROADMAP.md

## Next Product Additions

### P0 - Make Core Triage Stronger

- Add issue assignment UI and assignee filtering.
- Add release and environment filters to dashboard and issue list.
- Add copy buttons for DSN, API keys, stack frame paths, and event ids.
- Add issue activity timeline: status changes, assignee changes, alert dispatches, comments.
- Add project onboarding snippets per platform after project creation.

### P1 - Close Sentry Parity Gaps

- Add source map upload UI and release artifact verification.
- Add stack trace source-map symbolication in ingestion or worker flow.
- Add issue comments and internal notes.
- Add saved searches and pinned dashboard filters.
- Add webhook signing and delivery logs.
- Add GitHub/GitLab issue linking and suspect commits.

### P2 - AI-First Layer

- Add AI Analysis persistence per issue.
- Add severity scoring with explainable inputs: frequency, affected users, environment, release, and stack owner.
- Add root-cause summaries from stack trace, breadcrumbs, tags, and recent deploys.
- Add "Fix with AI" webhook/MCP handoff with human approval.
- Add AI-generated regression test suggestions.

### Technical Health

- Add API route tests for org scoping and auth roles.
- Add SDK contract fixtures shared across JS, Node, Vue, Python, and Spring Boot SDKs.
- Add ClickHouse migration/version tracking.
- Add alert throttling tests and delivery retry policy.
- Add frontend smoke tests for login, dashboard, issue list, and issue detail.
