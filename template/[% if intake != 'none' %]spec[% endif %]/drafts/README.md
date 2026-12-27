# spec/drafts/

Copy an agent drafted at the owner's request, for sections the sources left
empty. It mirrors the `content/` path it targets and no build ever reads it.
Only the owner asks for drafted copy. Real people, figures, prices, clients,
legal text and collection entries are never drafted.

Every file starts with this front matter:

```yaml
---
status: draft          # draft | review. Never approved: approved copy lives in content/.
target: spec/content/about.md
draftedBy: ""          # e.g. Claude, at the request of <name>
draftedOn: ""          # YYYY-MM-DD
---
```

Each drafted section ends with a comment listing what it rests on (source paths
with lines) and what is still to confirm with the owner.

To approve a section, move it verbatim into its target file, comments
included, set the target's `approvedBy`, `approvedOn` and `source`, and delete
it from `drafts/`. Until then a line from a draft that shows up in a built page
is a leak, and `bun run gate` reports it.
