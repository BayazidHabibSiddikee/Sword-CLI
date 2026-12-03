# SwordCLI UI/UX Specification

## 1. Experience principles

- **CLI first:** the terminal is the fastest and most complete interface for core agent work.
- **One obvious workspace:** avoid forcing users to choose between a plain chat page and a separate agent page without understanding the difference.
- **Visible execution:** tool activity, approvals, progress, errors, and cancellation must be inspectable.
- **Minimal but capable:** prioritize hierarchy, whitespace, readable status, and task focus over decorative dashboards.
- **Keyboard-first and accessible:** shortcuts must be discoverable; controls need labels, focus states, and reduced-motion support.
- **Honest state:** never show a tool as available when its dependency is missing or it is disabled.

## 2. Current UI observations

The companion React app currently has top-level navigation for SwordCLI, Keys, Usage, Agent, Knowledge, Channels, and Settings. The SwordCLI page describes itself as text-only with server tools disabled, while the Agent page is the tool-enabled coding workflow. This is a product-level split that should be simplified, not hidden with a cosmetic restyle.

The current source uses Geist/Geist Mono and has dark/light theme support. Keep these strengths while standardizing the signal color and status semantics.

## 3. Target information architecture

### Primary navigation

1. **Workbench** — conversation, task plan, tool activity, terminal, and artifacts.
2. **Security Lab** — engagements, assets, findings, evidence, and reports.
3. **Engineering Lab** — embedded, electronics, robotics, and CAD/CAE workspaces.
4. **Knowledge** — sources, collections, indexing, retrieval tests.
5. **Missions** — saved objectives, plans, jobs, reports, and progress.
6. **Integrations** — providers, MCP servers, local tools, hardware interfaces.
7. **Settings** — permissions, privacy, appearance, paths, diagnostics.

Keys and Usage should be available within Integrations/Settings or as contextual views, not necessarily permanent primary navigation items.

## 4. Workbench layout

### Left rail
- Workspace/project selector.
- Recent missions and sessions.
- Create mission/session.
- Navigation to labs and knowledge.
- Collapsible to preserve space.

### Center workspace
- Conversation/task prompt.
- Visible plan with current step and completion state.
- Tool execution timeline.
- Terminal/output viewer.
- Generated artifacts and reports.
- Composer with mode and context indicators.

### Right inspector
- Active provider/model and connection status.
- Project root and active mission.
- Available tools and missing dependencies.
- Current permissions and approval grants.
- Security engagement scope, when relevant.
- Retrieved sources and citations.
- Session/job status and resource usage.

The inspector should be collapsible and should not crowd smaller screens.

## 5. Work modes

Use a single Workbench with explicit mode selection:
- **Ask:** answer/research; no tool execution unless user enables it.
- **Build:** code and project file workflows.
- **Security:** only enabled inside an explicit engagement; show target scope at all times.
- **Engineering:** embedded/electronics/robotics tools with device and hardware confirmations.

Modes are presets over available capabilities, not independent agents with different hidden permission rules.

## 6. Approval and execution UX

An approval card must show:
- exact tool and arguments;
- full command or request preview;
- working directory or remote target;
- engagement scope or selected device;
- risk level and expected side effects;
- whether it is reversible;
- approve once / deny / inspect details.

Never use ambiguous labels such as "Continue" when the action is a destructive command. Approval should be bound to the exact action; edits to the command invalidate the approval.

The activity timeline should show queued, waiting for approval, running, succeeded, failed, cancelled, timed out, and partial states. Each event should include duration and a collapsible raw result.

## 7. Visual system

- Dark theme: obsidian/near-black surfaces, electric-blue signal accent, readable neutral text.
- Light theme: warm cream/off-white surfaces, the same electric-blue signal accent.
- Green: success only.
- Amber: warning or needs attention.
- Red: destructive, denied, or failed.
- Use semantic design tokens; do not hardcode unrelated accent colors per page.
- Keep borders subtle and shadows restrained.
- Keep animation short and functional; respect `prefers-reduced-motion`.
- Preserve Geist and Geist Mono unless a later typography audit finds a concrete issue.

## 8. Responsive behaviour

- Desktop: left rail + center workspace + optional right inspector.
- Tablet: collapsible left rail and inspector drawer.
- Mobile: one primary panel at a time; approval details and target scope remain fully visible.
- Terminal output must wrap or scroll intentionally; never make the whole page horizontally overflow.

## 9. Accessibility and usability acceptance

- All actions reachable by keyboard.
- Visible focus ring and semantic headings/labels.
- Status changes announced to assistive technology.
- Color is never the only signal for state.
- Minimum readable contrast for body text and status labels.
- Confirm destructive actions and preserve drafts on errors.
- Empty states explain the next useful action.
- Errors provide a recovery step, not just a raw stack trace.

## 10. Suggested implementation order

1. Audit existing page components and shared UI primitives.
2. Build navigation and route mapping without changing API contracts.
3. Create a unified Workbench shell and migrate the existing Sword/Agent experiences incrementally.
4. Add activity timeline and execution detail components.
5. Add permission/scope inspector and approval drawer.
6. Add Security/Engineering lab shells only after their backend contracts exist.
7. Run keyboard, responsive, accessibility, and end-to-end checks.
