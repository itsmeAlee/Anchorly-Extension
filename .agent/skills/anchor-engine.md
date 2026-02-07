---
name: Anchor Engine
description: Logic for inserting, persisting, and rehydrating anchors with precision cross-tab sync
---
# Anchor Engine

## Pinning Workflow

1. **Text Selection**: User selects text → "📌 Pin" button appears above selection
2. **Pin Button Click**: Opens micro input form near selection
3. **Form Contains**:
   - Text input (placeholder: "Chapter Name...")
   - "OK" and "Cancel" buttons (Slate style)
4. **Behaviors**:
   - **OK / Enter**: Inserts invisible anchor span, saves with context, closes form
   - **Cancel / Escape / Click-away**: Closes form without saving

## Anchor Data Structure

Each anchor stores comprehensive context for precise rehydration:

```json
{
  "id": "vibe-anchor-1707345600000",
  "label": 1,
  "textSnippet": "First 50 chars of selected text...",
  "customLabel": "User's chapter name",
  "xpath": "/html/body/div[2]/main/article/p[3]",
  "textOffset": 15,
  "contextBefore": "10 chars before selection",
  "contextAfter": "15 chars after selection"
}
```

### Context Fields (NEW in Phase 2.10)

| Field | Description | Purpose |
|-------|-------------|---------|
| `contextBefore` | 10 chars before selection | Additional validation |
| `contextAfter` | 15 chars after selection | Primary rehydration key for cross-tab |

## Rehydration Strategy (3-Tier)

When rehydrating anchors in another tab:

### Strategy 1: XPath with Context Validation
```javascript
const xpathNode = evaluateXPath(anchor.xpath);
if (xpathNode) {
    const nodeText = getTextContent(xpathNode);
    if (nodeText.includes(anchor.contextAfter.substring(0, 10))) {
        targetNode = xpathNode; // XPath validated!
    }
}
```

### Strategy 2: Text Search by contextAfter
```javascript
if (!targetNode && anchor.contextAfter.length >= 5) {
    targetNode = findTextInPage(anchor.contextAfter);
}
```

### Strategy 3: Fallback to textSnippet
```javascript
if (!targetNode && anchor.textSnippet) {
    targetNode = findTextInPage(anchor.textSnippet);
}
```

## Cross-Tab Sync Flow

```
Tab A: User pins text
       ↓
   chrome.storage.local.set({
     id, label, xpath,
     contextBefore, contextAfter
   })
       ↓
   chrome.storage.onChanged fires
       ↓
Tab B: Listener receives new anchor
       ↓
   rehydrateAnchors()
       ↓
   1. Try XPath → validate with contextAfter
   2. If fails → search for contextAfter text
   3. If fails → search for textSnippet
       ↓
   Insert <span class="vibe-anchor"> at found location
       ↓
   renderMarkers() updates sidebar
```

## Jump-to-Anchor Logic

Always scrolls to the actual `<span id="vibe-anchor-xxx">` element:

```javascript
function jumpToAnchor(anchor) {
    let element = document.getElementById(anchor.id);
    
    if (!element) {
        // On-demand rehydration using context
        targetNode = findTextInPage(anchor.contextAfter || anchor.textSnippet);
        // Insert span...
        element = span;
    }
    
    element.scrollIntoView({ behavior: "smooth", block: "center" });
}
```

## Why Context-Based Rehydration?

| Approach | Reliability | Issue |
|----------|-------------|-------|
| XPath only | Low | DOM structure differs between tabs |
| Relative position | Low | Scroll position varies |
| Text snippet | Medium | May match multiple locations |
| **contextAfter** | **High** | Unique text fingerprint |

The `contextAfter` acts as a unique fingerprint for the exact text location, making cross-tab sync precise even when DOM structure differs slightly.
