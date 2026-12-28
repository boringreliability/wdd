# Backlog — WDD CLI

## v0.2.0 (current)

### Priority 2 — Should Have
- [ ] **CLI-013**: `wdd bootstrap windsurf` — Windsurf adapter
- [ ] **CLI-014**: `wdd condense` — superseded by context-001 (generated working memory). Close in context-002.
- [ ] **CLI-016**: Real-world validation in another project (kmd-regelsim, vgrid)

### Priority 3 — Nice to Have
- [ ] **CLI-015**: `wdd bootstrap` with interactive adapter selection
- [ ] **CLI-017**: Additional language parsers (Go, Rust, Java) for `wdd api`
- [ ] **CLI-018**: `wdd api` multi-line signature support (currently single-line only)

## Delegated review design

- [ ] **REVIEW-001** Design evidence recollection for `insufficient_evidence`.
  Allow the assigned reviewer to request missing or fresh evidence on
  unchanged tests and implementation. Preserve the original decision and
  reports, bind the replacement evidence to the same revision and mandate,
  and require independent reapproval. Specify how to handle stale inputs,
  failed checks, mixed decisions and both signed and recorded workflows.
  Test that authors cannot use recollection to bypass a defect, missing
  coverage, scope violation or specification conflict. Keep the current
  gates until this design is approved.

## Tracked Elsewhere

The WDD v2 orchestration ideas (parallel batches, DAG queries, locks, review
modes, multi-agent contests) are formalized as planned Wards in
**Epic 02 — Orchestration** (Wards 20-25). Source design: `wdd_v2.md`.

## Completed

### v0.2.0
- [x] **CLI-012**: Publish to npm as `@boringreliability/wdd` — *first public
  release 2026-06-03. Binary is `wdd`; install: `npm i -g @boringreliability/wdd`.
  `wdd` name was taken on npm registry; chose scoped under boringreliability
  org for namespace consistency with GitHub.*
- [x] **BUG-001**: CLI `ward status 13b` parses as ward 13 — *fixed in Ward 16
  (parseInt removed from cli.ts handlers; `parseWardId` now threaded through
  `updateWardStatus`, `reopenWard`, `completeWard`)*

### v0.1.0
- [x] **CLI-001**: `wdd init`
- [x] **CLI-002**: `wdd ward create`
- [x] **CLI-003**: `wdd ward status`
- [x] **CLI-004**: `wdd ward reopen`
- [x] **CLI-005**: `wdd complete`
- [x] **CLI-006**: `wdd session`
- [x] **CLI-007**: `wdd status`
- [x] **CLI-008**: `wdd progress`
- [x] **CLI-009**: `wdd validate`
- [x] **CLI-010**: `wdd search`
- [x] **CLI-011**: `wdd bootstrap claude|cursor`
- [x] **CLI-011b**: Skill commands /wdd, /ward, /ward-new
- [x] **CLI-011c**: Skill format fix — directory-based SKILL.md
