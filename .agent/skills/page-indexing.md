---
name: Page Indexing
description: Strategies for indexing pages and generating unique keys
---
# Page Indexing

**Keying:** Use `location.origin + location.pathname` as the primary storage key.

**Gemini Exception:** If the URL is generic (e.g., just `https://gemini.google.com/app`), hash the first user message as the ID.
