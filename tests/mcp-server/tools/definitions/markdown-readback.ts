/**
 * @fileoverview Read `content[]` Markdown back the way a client renders it:
 * through a CommonMark parser (markdown-it, raw HTML enabled so markup shows
 * up as an HTML token rather than passing as text). Returns the visible text
 * of every heading and paragraph line by line, with the raw HTML and links the
 * parse found, so a test can compare `content[]` against the
 * `structuredContent` value it was rendered from.
 * @module tests/mcp-server/tools/definitions/markdown-readback
 */

import MarkdownIt from 'markdown-it';

const parser = new MarkdownIt('default', { html: true });
/**
 * A link's destination as parsed — escapes and references decoded — rather
 * than percent-encoded for an HTML `href`, which is a rendering step: it is
 * the parsed string that must equal the URL `structuredContent` carries.
 */
parser.normalizeLink = (url) => url;

/** One block of parsed text. */
export interface ReadBackBlock {
  /** Heading level 1–6; 0 for every other block. */
  level: number;
  /**
   * The block's visible text by line: a soft break starts a new line, while a
   * hard break or a decoded `&#10;` stays inside its line as LF. Emphasis and
   * link markup are dropped, their text kept; raw HTML is left out.
   */
  lines: string[];
  /** How many list items enclose the block. */
  listDepth: number;
  /** Whether a block quote encloses the block. */
  quoted: boolean;
  /** `heading`, `paragraph`, `code` (indented or fenced), or `html` (an HTML block). */
  type: 'code' | 'heading' | 'html' | 'paragraph';
}

export interface ReadBack {
  blocks: ReadBackBlock[];
  /** Raw HTML the parse found, block and inline, as written. */
  html: string[];
  /** Every line of every heading and paragraph, in document order. */
  lines: string[];
  /** Every link, by its visible text and destination. */
  links: { text: string; href: string }[];
}

/** Parse `markdown` and read back what a reader sees. */
export function readBack(markdown: string): ReadBack {
  const blocks: ReadBackBlock[] = [];
  const html: string[] = [];
  const links: ReadBack['links'] = [];
  let listDepth = 0;
  let quoteDepth = 0;
  let pending: Pick<ReadBackBlock, 'level' | 'type'> | undefined;

  for (const token of parser.parse(markdown, {})) {
    switch (token.type) {
      case 'list_item_open':
        listDepth++;
        break;
      case 'list_item_close':
        listDepth--;
        break;
      case 'blockquote_open':
        quoteDepth++;
        break;
      case 'blockquote_close':
        quoteDepth--;
        break;
      case 'heading_open':
        pending = { type: 'heading', level: Number(token.tag.slice(1)) };
        break;
      case 'paragraph_open':
        pending = { type: 'paragraph', level: 0 };
        break;
      case 'html_block':
        html.push(token.content);
        blocks.push({ type: 'html', level: 0, listDepth, quoted: quoteDepth > 0, lines: [] });
        break;
      case 'code_block':
      case 'fence':
        blocks.push({
          type: 'code',
          level: 0,
          listDepth,
          quoted: quoteDepth > 0,
          lines: token.content.replace(/\n$/, '').split('\n'),
        });
        break;
      case 'inline': {
        const lines = [''];
        let link: { text: string; href: string } | undefined;
        const append = (text: string) => {
          lines[lines.length - 1] += text;
          if (link) link.text += text;
        };
        for (const child of token.children ?? []) {
          switch (child.type) {
            case 'text':
            case 'code_inline':
              append(child.content);
              break;
            case 'softbreak':
              lines.push('');
              break;
            case 'hardbreak':
              append('\n');
              break;
            case 'html_inline':
              html.push(child.content);
              break;
            case 'link_open':
              link = { text: '', href: String(child.attrGet('href') ?? '') };
              break;
            case 'link_close':
              if (link) links.push(link);
              link = undefined;
              break;
            case 'image':
              append(child.content);
              break;
          }
        }
        blocks.push({
          type: pending?.type ?? 'paragraph',
          level: pending?.level ?? 0,
          listDepth,
          quoted: quoteDepth > 0,
          lines,
        });
        pending = undefined;
        break;
      }
    }
  }

  return {
    blocks,
    lines: blocks
      .filter((b) => b.type === 'heading' || b.type === 'paragraph')
      .flatMap((b) => b.lines),
    html,
    links,
  };
}

/** `text` with CR and CRLF read as LF, which is how a CommonMark parse returns a line break. */
export const asParsed = (text: string): string => text.replace(/\r\n?/g, '\n');

/**
 * One-line values a CommonMark parse would read as syntax, or strip at a
 * line's edge, if `content[]` carried them as written: emphasis, links, raw
 * HTML, autolinks, entities, an `&` reference a following `;` would complete,
 * a trailing backslash, edge spaces, code, pipes, and every block marker a
 * line can open with. `and_chr` is an identifier that must stay readable.
 */
export const HOSTILE_TEXT = [
  '*starred* and **strong**',
  '_under_ and trailing_',
  '[label](https://example.com) and [ref]',
  '<b>bold</b> <a href=""> </CENTER>',
  'Luiz <stephanie@terrisa2024.com> <https://example.com>',
  '&amp; &copy; &#38;',
  'R&amp',
  'ends in a backslash \\',
  '  lead and trail  ',
  '`code` | pipe ~~strike~~',
  '# heading',
  '- item',
  '1. item',
  '> quote',
  'Name ###',
  '---',
  'and_chr',
] as const;

/** A value spanning lines, every line break form included, each line opening with a block marker. */
export const MULTI_LINE_TEXT = 'first <b>line</b>\n- second\n\n# third\r\n1. fourth\rfifth\n';

/**
 * One value carrying emphasis, a link, raw HTML, an entity, edge spaces, and a
 * line break. A tool test writes it into every upstream slot of a record
 * header to prove each slot is encoded; the escaper itself is tabled at its
 * own seam.
 */
export const HOSTILE_HEADER =
  '  *starred* _under_ [label](https://x.test) <b>tag</b> &amp;\nnext line  ';
