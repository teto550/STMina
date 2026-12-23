// Text that goes into an HTML string (innerHTML of the old screens) must pass through one of these two. Names, notes, phones and document ids are
// written by other people, so without escaping a crafted value would run as code in the reader's session (stored XSS, fixed 2026-12-24).
const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** For text and for attribute values: `<div>${esc(name)}</div>`, `title="${esc(name)}"`. */
export function esc(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ENTITIES[c]!);
}

/** For a string argument inside an inline handler: `onclick="openProfile('${jsArg(id)}')"`. */
export function jsArg(value: unknown): string {
  return esc(String(value ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/[\r\n\u2028\u2029]+/g, ' '));
}
