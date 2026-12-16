import ignore from 'ignore';
import { parseExpressionAt } from 'acorn';
import { script } from './script.js';
import { use } from './optional.js';

export const libraries = {
  script,
  readMedia: (data) => use('media').readMedia(data),
  supportsPrefix: (range) => use('media').supportsPrefix(range),
  schema: (data, source) => use('schema').schema(data, source),
  ignore(rules) {
    // ignore accepts inverted ranges as literals. Preserve AIX's glob validation.
    for (const line of rules.split(/\r?\n/)) {
      if (line.startsWith('#')) continue;
      for (const [range] of line.matchAll(/(?<!\\)\[[^\]\n]+\]/g)) {
        try {
          new RegExp(range);
        } catch {
          throw new Error('Invalid .aixignore range ' + range);
        }
      }
    }
    return ignore({ ignorecase: false }).add(rules);
  },
  detect(data) {
    const sample = new TextDecoder('latin1').decode(data.subarray(0, 65536));
    return use('charset').default.detect(sample).encoding;
  },
  // JSON.parse supplies values but discards spans. Only locate nodes when
  // reporting an error, including escaped keys and array indexes.
  jsonOffset(text, pointer) {
    let offset = 0;
    try {
      let node = parseExpressionAt(text, 0, { ecmaVersion: 'latest' });
      for (const part of pointer.slice(1).split('/')) {
        const key = part.replaceAll('~1', '/').replaceAll('~0', '~');
        const prop = node.properties?.find((p) => p.key.value === key);
        node = prop?.value ?? node.elements?.[Number(key)];
        if (!node) break;
        offset = prop?.key.start ?? node.start;
      }
    } catch {}
    return offset;
  },
  jsonError(text) {
    try {
      JSON.parse(text);
    } catch (error) {
      // Newer V8 versions append a location relative to this JSON fragment.
      // The checker reports line and column relative to the full source file.
      const message = error.message.replace(/ \(line \d+ column \d+\)$/, '');
      return {
        message,
        offset: Number(/position (\d+)/.exec(message)?.[1] || 0),
      };
    }
  },
};
