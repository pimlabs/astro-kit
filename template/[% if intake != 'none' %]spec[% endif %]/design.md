# Design

The kit never edits this file. `astro-kit capture` and `astro-kit palette`
print ready-made rows with status `proposed`; a person or an agent pastes them
here. Approved rows are copied into `src/styles/global.css` by hand, each with
a one-line comment naming its source row. A `proposed` row is never applied.

## Sources

One row per reference. The last cell points at `spec/references/<host>/` or
`spec/references/moodboard/<file>`. On a rebuild the first row is the live site,
`audit/design/`.

| reference | what to take, in the owner's words | captured |
|---|---|---|

## Directions

Two or three named directions (A, B, C). Each is a short paragraph, the token
rows it changes, and a lab route (`/lab/a/`, listed in `sitemap.md` as `lab`)
that overrides the `--color-*` and `--font-*` variables on its own wrapper, so
`global.css` stays untouched. Choose by looking at the preview links.

## Tokens

`status` is `proposed`, `approved` or `rejected`. `source` names the measured
file and the value in it (`spec/references/example.org/index.tokens.json, h1
font-size 56px at 1440`) or the derivation (`derived: ink at 14% over white`). A
value with no source is a guess, and the source cell says `guess`.

### Colour

| token | value | source | status | used for |
|---|---|---|---|---|

### Typography

| token | value | source | status | used for |
|---|---|---|---|---|

### Spacing and radius

| token | value | source | status | used for |
|---|---|---|---|---|

### Breakpoints

| token | value | source | status | used for |
|---|---|---|---|---|

### Motion

| token | value | source | status | used for |
|---|---|---|---|---|

## Choices agreed

A dated log of what the owner chose and between what.

| date | chosen | between | said by, channel |
|---|---|---|---|
