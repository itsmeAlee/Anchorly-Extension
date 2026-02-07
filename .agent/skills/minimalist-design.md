---
name: Minimalist Design
description: Design system and guidelines for the Anchorly extension
---
# Minimalist Design

## Theme: "Anchorly Blue"

### Color Palette
| Token | Value | Usage |
|-------|-------|-------|
| **Primary Brand** | `#00BFFF` (Deep Sky Blue) | Main UI bar, active states, brand accent |
| **Primary Hover** | `#38BDF8` (Lighter Sky) | Hover states on primary elements |
| **Text on Primary** | `#FFFFFF` | All text/icons on blue backgrounds |
| **Tooltip Background** | `#1E293B` (Slate 800) | Dark tooltip boxes |
| **Tooltip Text** | `#F1F5F9` (Slate 100) | Light readable text in tooltips |
| **Marker Circle** | `#FFFFFF` | White numbered circles inside blue bar |
| **Marker Text** | `#0F172A` (Slate 900) | Dark numbers on white circles |

### UI States
1. **Idle Tab**: Vertical "Anchorly" text on right edge
2. **Expanded Stream**: Blue bar with scrollable numbered circles (on hover)
3. **Tooltip**: Dark slate box appearing left of hovered circle

### Isolation
All UI must be injected into a **Shadow DOM** to prevent style conflicts with the host page.

### Positioning Rules
- Use `right: calc(0px + 16px)` to avoid overlapping the browser scrollbar (~16px width).
- Use `position: fixed` for viewport-relative placement.
- Use `writing-mode: vertical-rl` and `text-orientation: mixed` for vertical tab text.
