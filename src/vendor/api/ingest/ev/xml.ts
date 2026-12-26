// Copied by `npm run ingest-public:sync`. Do not edit here.
import { SaxesParser } from 'saxes';

export interface XmlNode {
  name: string;
  attrs: Record<string, string>;
  children: XmlNode[];
  text: string;
}

/** Far above the official feeds: a broken one fails instead of filling the memory. */
export const XML_LIMITS = { bytes: 500e6, depth: 40, nodesPerElement: 50_000, text: 10_000 };

const localName = (name: string) => name.slice(name.indexOf(':') + 1);

/**
 * Streams a large XML document, building a tree only for the `wanted` elements (one at a time)
 * and dropping the `skip` subtrees. Namespace prefixes are ignored. Throws on truncated input.
 */
export async function streamElements(
  chunks: AsyncIterable<Uint8Array | string>,
  wanted: ReadonlySet<string>,
  onElement: (node: XmlNode) => void,
  skip: ReadonlySet<string> = new Set(),
): Promise<void> {
  const parser = new SaxesParser();
  const stack: XmlNode[] = [];
  let skipped = 0;
  let nodes = 0;
  let bytes = 0;

  parser.on('opentag', (tag) => {
    const name = localName(tag.name);
    if (skipped > 0 || skip.has(name)) {
      skipped += 1;
      return;
    }
    if (stack.length === 0) {
      if (!wanted.has(name)) return;
      nodes = 0;
    }
    if (stack.length >= XML_LIMITS.depth || ++nodes > XML_LIMITS.nodesPerElement) {
      throw new Error(`XML element <${name}> is too large`);
    }
    const attrs: Record<string, string> = {};
    for (const [key, value] of Object.entries(tag.attributes)) attrs[localName(key)] = String(value);
    const node: XmlNode = { name, attrs, children: [], text: '' };
    stack.at(-1)?.children.push(node);
    stack.push(node);
  });
  parser.on('text', (text) => {
    const node = stack.at(-1);
    if (node && skipped === 0 && node.text.length < XML_LIMITS.text) node.text += text.slice(0, XML_LIMITS.text);
  });
  parser.on('closetag', () => {
    if (skipped > 0) {
      skipped -= 1;
      return;
    }
    const node = stack.pop();
    if (node && stack.length === 0) onElement(node);
  });

  const decoder = new TextDecoder();
  for await (const chunk of chunks) {
    bytes += chunk.length;
    if (bytes > XML_LIMITS.bytes) throw new Error('XML document is too large');
    parser.write(typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true }));
  }
  parser.write(decoder.decode());
  parser.close();
}

export function child(node: XmlNode | undefined, ...path: string[]): XmlNode | undefined {
  let current = node;
  for (const name of path) current = current?.children.find((c) => c.name === name);
  return current;
}

export function children(node: XmlNode | undefined, name: string): XmlNode[] {
  return node?.children.filter((c) => c.name === name) ?? [];
}

export function descendants(node: XmlNode, name: string): XmlNode[] {
  return node.children.flatMap((c) => (c.name === name ? [c] : descendants(c, name)));
}

export function textOf(node: XmlNode | undefined): string | null {
  return node?.text.trim().replace(/\s+/g, ' ') || null;
}

/** First value of a DATEX II multilingual string (`<values><value lang>…`). */
export function multilingual(node: XmlNode | undefined): string | null {
  return textOf(child(node, 'values', 'value'));
}
