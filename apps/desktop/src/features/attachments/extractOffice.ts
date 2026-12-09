import { unzipSync } from 'fflate';
import { SaxesParser } from 'saxes';
import { MAX_TEXT_CHARS, boundText } from './filePolicy';

const decoder = new TextDecoder('utf-8', { fatal: true });
const local = (name: string) => name.split(':').at(-1) ?? name;
function parse(bytes: Uint8Array, handlers: { open?: (name: string, attrs: Record<string, string>) => void; close?: (name: string) => void; text?: (value: string) => void }) {
  const parser = new SaxesParser({ xmlns: false });
  parser.on('doctype', () => { throw new Error('attachmentTypeError'); });
  parser.on('error', error => { throw error; });
  parser.on('opentag', tag => handlers.open?.(local(tag.name), tag.attributes));
  parser.on('closetag', tag => handlers.close?.(local(tag.name)));
  parser.on('text', value => handlers.text?.(value));
  parser.write(decoder.decode(bytes)).close();
}
export function extractOffice(bytes: Uint8Array, kind: 'docx' | 'xlsx') {
  let total = 0, entries = 0;
  const zip = unzipSync(bytes, { filter: file => {
    if (++entries > 2000) throw new Error('attachmentTooLarge');
    const wanted = file.name === '[Content_Types].xml' || (kind === 'docx' ? file.name === 'word/document.xml' : file.name === 'xl/sharedStrings.xml' || /^xl\/worksheets\/sheet\d+\.xml$/.test(file.name));
    if (!wanted) return false;
    total += file.originalSize;
    if (total > 20 * 1024 * 1024 || file.originalSize > 8 * 1024 * 1024) throw new Error('attachmentTooLarge');
    return true;
  }});
  if (!zip['[Content_Types].xml']) throw new Error('attachmentTypeError');
  let output = '', truncated = false;
  const append = (value: string) => {
    const room = MAX_TEXT_CHARS - output.length;
    if (value.length > room) truncated = true;
    if (room > 0) output += value.slice(0, room);
  };
  if (kind === 'docx') {
    const doc = zip['word/document.xml']; if (!doc) throw new Error('attachmentTypeError');
    let inText = false;
    parse(doc, { open(name) { if (name === 't') inText = true; if (name === 'tab') append('\t'); if (name === 'br') append('\n'); }, close(name) { if (name === 't') inText = false; if (name === 'p' || name === 'tr') append('\n'); if (name === 'tc') append('\t'); }, text(value) { if (inText) append(value); } });
  } else {
    const shared: string[] = [];
    if (zip['xl/sharedStrings.xml']) {
      let value = '', inText = false, inItem = false, sharedChars = 0;
      parse(zip['xl/sharedStrings.xml'], { open(name) { if (name === 'si') { inItem = true; value = ''; } if (name === 't') inText = true; }, text(text) { if (inItem && inText) { if (value.length + text.length > 200000) throw new Error('attachmentTooLarge'); value += text; } }, close(name) { if (name === 't') inText = false; if (name === 'si') { sharedChars += value.length; if (shared.length >= 100000 || sharedChars > 4000000) throw new Error('attachmentTooLarge'); shared.push(value); inItem = false; } } });
    }
    const sheets = Object.keys(zip).filter(name => /^xl\/worksheets\/sheet\d+\.xml$/.test(name)).sort((a,b) => a.localeCompare(b, undefined, { numeric: true }));
    if (!sheets.length) throw new Error('attachmentTypeError');
    if (sheets.length > 20) truncated = true;
    for (const sheet of sheets.slice(0, 20)) {
      if (output.length >= MAX_TEXT_CHARS) { truncated = true; break; }
      append(`\n[${sheet}]\n`);
      let cell = '', type = '', value = '', inValue = false, inCell = false;
      parse(zip[sheet]!, { open(name, attrs) { if (name === 'c') { cell = attrs.r ?? ''; type = attrs.t ?? ''; value = ''; inCell = true; } if (name === 'v' || name === 't') inValue = true; }, text(text) { if (inCell && inValue) { if (value.length + text.length > 200000) throw new Error('attachmentTooLarge'); value += text; } }, close(name) { if (name === 'v' || name === 't') inValue = false; if (name === 'c') { append(`${cell}: ${type === 's' ? shared[Number(value)] ?? '' : value}\t`); inCell = false; } if (name === 'row') append('\n'); } });
    }
  }
  return boundText(output.trim(), truncated);
}
