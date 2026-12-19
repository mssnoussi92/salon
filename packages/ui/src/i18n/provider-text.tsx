// Provider text on screen (UI-03; PRD US-61 AC4, I18N-05; 05 §7.6; 04 §3.3, §7.3): titles,
// category names and plots get `dir="auto"`, so each takes its direction from its own first strong
// letter ("French Movies | أفلام فرنسية", "[مترجم] Series Title 2"), and is isolated from the
// interface text around it (`<bdi>`, or `[dir='auto'] { unicode-bidi: isolate }` in base.css).
import { h } from 'preact';

/** The elements provider text is rendered in. */
type ProviderTextElement = 'bdi' | 'span' | 'p' | 'div' | 'h1' | 'h2' | 'h3';

export interface ProviderTextProps {
  readonly text: string;
  /**
   * `bdi` (the default) inside a line or a row that follows the interface direction, so every row
   * lines up on one side (05 §7.6); a heading or a block when the text stands alone (a detail
   * page's `h1`). To cut it to one line, give this element `UTILITY_CLASSES.truncate` and a block
   * element, so the ellipsis falls at the text's own end (UI-02a).
   */
  readonly as?: ProviderTextElement;
  readonly class?: string | undefined;
  readonly id?: string;
}

export function ProviderText({ text, as = 'bdi', class: className, id }: ProviderTextProps) {
  return h(as, { dir: 'auto', class: className, id }, text);
}
