---
name: Storage Strategy
description: Per-chat isolation rules for anchor persistence
---
# Storage Strategy

## Key-Value Isolation

Each chat/conversation gets its own storage key. Anchors are NEVER shared between chats.

### Storage Key Format

```
anchorly_anchors_{pageKey}
```

### Page Key Generation

| Platform | Key Format | Example |
|----------|------------|---------|
| ChatGPT | `chatgpt_{conversation-id}` | `chatgpt_abc123-def456` |
| Claude | `claude_{conversation-id}` | `claude_789xyz` |
| Gemini | `gemini_{hash}` | `gemini_123456789` |
| Other | `{origin}{pathname}` | `https://example.com/page` |

### ChatGPT URL Pattern
```
https://chat.openai.com/c/[conversation-id]
https://chatgpt.com/c/[conversation-id]
```

### Claude URL Pattern
```
https://claude.ai/chat/[conversation-id]
```

### Gemini Heuristic
Gemini URLs don't always contain unique IDs, so we hash the first user message:
```javascript
const text = firstUserMessage.textContent.substring(0, 30);
let hash = 0;
for (let i = 0; i < text.length; i++) {
    hash = (hash << 5) - hash + text.charCodeAt(i);
    hash |= 0;
}
return "gemini_" + Math.abs(hash);
```

## SPA Navigation Detection

LLM interfaces are Single Page Applications. URL changes don't trigger page reloads.

### Detection Methods (in order of reliability)

1. **History API Interception**
   ```javascript
   history.pushState = function(...args) {
       originalPushState.apply(this, args);
       onPossibleUrlChange('pushState');
   };
   ```

2. **Popstate Event** (back/forward navigation)
   ```javascript
   window.addEventListener('popstate', () => {
       onPossibleUrlChange('popstate');
   });
   ```

3. **Polling Fallback** (every 500ms)
   ```javascript
   if (location.href !== lastUrl) {
       onPossibleUrlChange('polling');
   }
   ```

## Chat Switch Flow

When URL changes to a different chat:

1. **Debounce** (300ms) - Prevent rapid triggers
2. **Compare Page Keys** - Only act if key changed
3. **Clear Minimap** - Remove all markers and anchor spans
4. **Close UI** - Hide form, label, stream
5. **Load New Anchors** - Fetch from storage for new key
6. **Rehydrate** - Re-insert anchor spans in DOM
7. **Render Markers** - Update sidebar display

## Data Structure

```json
{
  "anchorly_anchors_chatgpt_abc123": [
    {
      "id": "vibe-anchor-1707345600000",
      "label": 1,
      "textSnippet": "First 50 chars...",
      "customLabel": "User's chapter name",
      "xpath": "/html/body/div[2]/main/...",
      "textOffset": 15
    }
  ],
  "anchorly_anchors_claude_xyz789": [
    // Different chat's anchors
  ]
}
```

## Isolation Guarantee

- `saveAnchorsForCurrentPage()` only writes to `currentPageKey`
- `loadAnchorsForCurrentPage()` only reads from `currentPageKey`
- Switching chats calls `clearMinimap()` first
