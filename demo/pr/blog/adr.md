# adr — blog

_The code says **what**, this file says **why**. Newest decision on top. Never delete: supersede instead._

## 🧾 Decisions

### D-002 @1206 · Run the blog without a comment section · Accepted (owner @1206)
- **Y:** Moderation costs more time than the comments are worth for a five-post blog.
- **Alt:** a hosted comment widget. Adds a third-party script and a moderation chore.
- **Prev:** none
- **Ck:** the post template has no comment block

### D-001 @1130 · Publish as a static site generated from markdown files · Accepted (owner @1130)
- **Y:** The posts are already markdown in this folder. No database, no login, nothing to patch.
- **Alt:** a hosted blogging platform. Faster to start, harder to move away from.
- **Ck:** `notes_blog.md` publishing flow
