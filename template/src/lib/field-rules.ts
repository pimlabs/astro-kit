/**
 * Rules for values an editor types. The admin form and the settings reader
 * both read them, so the form cannot accept what the site would drop. Imports
 * nothing, so the Keystatic admin bundle can import it without the site.
 */

/** A web address with its scheme. Without one a browser reads `instagram.com/x` as a page of this site. */
export const WEB_ADDRESS = /^https?:\/\/[^\s/.]+\.[^\s]+$/i;

/** A phone number as printed, `(+62) 21 555 0100` included. Anything else, such as "call the office", would make a `tel:` link that dials nothing. */
export const PHONE_NUMBER = /^[\s(]*\+?[\d\s().-]*\d[\d\s().-]*$/;

/** The same rule for a field that may stay empty: Keystatic runs a pattern against the empty string too. */
export const orEmpty = (rule: RegExp): RegExp => new RegExp(`^$|${rule.source}`, rule.flags);
