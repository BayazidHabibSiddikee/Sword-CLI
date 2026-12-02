---
name: web-design-craft
description: Craft intentional, responsive, non-generic web UIs and landing pages with strong typographic hierarchy, disciplined color systems, accessible contrast, and real-world layout structure.
---

# Web Design Craft

Build web interfaces that look deliberately designed rather than generated from a default template.

## Core Principles
1. **Typographic Hierarchy First:** Pair one expressive display/heading font with a clean body font; enforce clear scale steps (`clamp()` for fluid headings) and readable line lengths (`60–75ch`).
2. **Disciplined Color & Surface System:** Use 1 primary brand hue, 1 neutral surface ramp, and 1 semantic accent. Avoid gratuitous purple-pink gradients, neon glows, and glassmorphism on every card.
3. **Layout & Rhythm:** Use CSS Grid and Flexbox with consistent spacing tokens (`4/8px` scale). Break monotonous 3-column card grids with asymmetric splits, editorial callouts, or data-dense tables where appropriate.
4. **Accessibility & States:** Meet WCAG AA contrast (`4.5:1` text, `3:1` UI), visible `:focus-visible` rings, and design explicit empty, loading, and error states.
5. **Motion with Purpose:** Animate only `transform` and `opacity` for state transitions; respect `prefers-reduced-motion`.
