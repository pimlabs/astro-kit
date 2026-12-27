---
status: draft          # draft | review | approved
approvedBy: ""         # a named person; required when approved
approvedOn: ""         # YYYY-MM-DD; required when approved
source: []             # required when approved, at least one entry, see README.md
seo:
  title: ""            # the full <title> as shipped; required when approved
  description: ""      # required when approved
---

<!--
Copy this file to spec/content/<route>.md (/about/ is about.md, /a/b/ is a/b.md)
and add the route to sitemap.md. Notes for whoever builds the page go in
comments like this one. A comment is never rendered.

A source is a repo path with optional lines, or an owner answer:
  spec/sources/narrative.md#L12-L40
  owner: Full Name, 2026-09-30, WhatsApp
Every field above except status is required once the file is approved. A file
whose name starts with an underscore is not a route and needs no seo.
-->

## hero

<!-- headline. source: spec/sources/narrative.md#L12 -->
The exact words from the source go here, unchanged.

<!-- cta, leads to /contact/ -->
- The exact words of the button

## another-section

<!-- An empty section is a gap. It renders nothing and becomes a row in questions.md. -->

## unplaced

<!-- Approved copy with no section yet. Never rendered; a human moves each block into a section. -->
