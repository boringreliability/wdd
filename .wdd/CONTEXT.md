# Context — WDD CLI

## Active Constraints

- Keep runtime dependencies limited to Node built-ins. Delegated reviews use Git.
- Keep project state in .wdd/. Identity keys and the trust registry stay outside the checkout.
- Ward frontmatter owns lifecycle state. Derive working memory with `wdd session`.
- Treat this file as read-only during ward work. Use `wdd handoff` for current notes.
- Preserve the human approval gates unless an owner has explicitly delegated the epic.
- Preserve user content on upgrades. Never rewrite a project's context automatically.
