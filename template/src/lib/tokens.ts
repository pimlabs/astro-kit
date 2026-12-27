/**
 * Reads a colour token's value out of the text of src/styles/global.css.
 *
 * The Open Graph card is drawn on a canvas that cannot use CSS, yet it has to
 * carry the colours the pages use. Reading the token by name keeps every
 * colour in one place: a token change reaches the card on the next build.
 *
 * Pure. Never throws; undefined when the token is absent or is not a
 * six-digit hex colour, so the caller decides whether that fails the build.
 */
export type Rgb = [number, number, number];

export function colorTokenRgb(css: string, name: string): Rgb | undefined {
  const match = css.match(new RegExp(`--color-${name}:\\s*#([0-9a-fA-F]{6})\\s*;`));
  const hex = match?.[1];
  if (!hex) return undefined;
  return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)];
}
