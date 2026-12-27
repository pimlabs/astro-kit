# spec/references/

Reference material the design is measured from.

- `<host>/` is written by `astro-kit capture <url>`: full-page screenshots at
  390 and 1440, one `*.tokens.json` per page, `tokens.md`, and `capture.json`
  with provenance. A screenshot is for looking; a value comes from the tokens.
  A full-page capture resizes the viewport, so a page that moves things on
  `resize` can show a slider mid-way in the image.
- `moodboard/` holds images the owner supplied. Add one row below per file.
- `palette/` is written by `astro-kit palette spec/references/moodboard/*`:
  the extracted colours as JSON, Markdown and a swatch image.

Nothing in this folder is applied to the site. It becomes a token only through
a row in `spec/design.md` that a person approved.

## Moodboard

| file | from whom | what they said they like about it |
|---|---|---|
