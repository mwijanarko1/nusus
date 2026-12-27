// Opt-in output budget for tool results. Self-contained so it works with the published SDK.
import type { Passage } from "nusus";

type BoundedPassage = Passage & {
  /** Set only when text was cut. Both values count UTF-16 code units of the full text. */
  truncation?: { offset: number; originalLength: number };
};

const splitsPair = (text: string, index: number): boolean =>
  /[\uD800-\uDBFF]/.test(text[index - 1] ?? "") && /[\uDC00-\uDFFF]/.test(text[index] ?? "");

/** Search hits mark matched terms with <em> in the raw snippet. */
const matchTerms = ({ raw, snippet }: Passage): string[] => {
  // SAFETY: only `snip` is read, and it is used only after String() on a truthy value.
  const snip = (raw as { snip?: string } | undefined)?.snip;
  const marked = String(snip || "").matchAll(/<em\b[^>]*>([\s\S]*?)<\/em>/gi);
  return [...marked].map((match) => (match[1] ?? "").replace(/<[^>]*>/g, "")).concat(snippet ?? []);
};

/** Window start that keeps the requested context page, or else the matched term, in the budget. */
const windowStart = (passage: Passage, maxChars: number): number => {
  const { text, segments, location } = passage;
  let focus = segments?.find((segment) => segment.location.internalPage === location.internalPage);
  if (!focus) {
    const term = matchTerms(passage).find((candidate) => candidate && text.includes(candidate));
    if (!term) return 0;
    const start = text.indexOf(term);
    focus = { ...passage, start, end: start + term.length };
  }
  const spare = maxChars - (focus.end - focus.start);
  if (spare <= 0) return focus.start;
  return Math.max(0, Math.min(focus.start - Math.floor(spare / 2), text.length - maxChars));
};

/** The snippet is dropped when text is cut, so it cannot carry text past the budget. */
export const boundPassage = (passage: Passage, maxChars: number): BoundedPassage => {
  const { raw: _raw, snippet, ...rest } = passage;
  const { text, segments } = passage;
  if (text.length <= maxChars) {
    return snippet !== undefined && snippet.length <= maxChars ? { ...rest, snippet } : rest;
  }
  let start = windowStart(passage, maxChars);
  if (splitsPair(text, start)) start += 1;
  let end = Math.min(text.length, start + maxChars);
  if (splitsPair(text, end)) end -= 1;
  const clipped = segments?.flatMap((segment) => {
    const from = Math.max(segment.start, start);
    const to = Math.min(segment.end, end);
    return from < to ? [{ ...segment, start: from - start, end: to - start }] : [];
  });
  return {
    ...rest,
    text: text.slice(start, end),
    ...(clipped && { segments: clipped }),
    truncation: { offset: start, originalLength: text.length },
  };
};
