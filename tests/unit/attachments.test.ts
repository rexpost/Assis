import { describe, expect, it } from 'vitest';
import { classifyFile, boundText, extractPlainText, MAX_TEXT_CHARS } from '../../apps/desktop/src/features/attachments/filePolicy';
import { attachmentText, openAIMessageContent, anthropicMessageContent, geminiMessageParts } from '../../packages/providers/src/attachmentWire';
import type { AttachmentInput } from '@forge-ai/core';

describe('attachment policy', () => {
  it('rejects MIME mismatch and executable-like binary', () => {
    expect(classifyFile('file.pdf','application/pdf', new Uint8Array([37,80,68,70,45]))).toBe('pdf');
    expect(() => classifyFile('image.png','image/png', new Uint8Array([255,216,255]))).toThrow('attachmentTypeError');
    expect(() => classifyFile('script.exe','application/octet-stream', new Uint8Array([77,90]))).toThrow('attachmentTypeError');
    expect(() => classifyFile('fake.txt','text/plain', new Uint8Array([0,1]))).toThrow('attachmentTypeError');
  });
  it('caps extraction and reports approximate tokens', () => {
    const result = boundText('a'.repeat(MAX_TEXT_CHARS+10));
    expect(result.text).toHaveLength(MAX_TEXT_CHARS); expect(result.truncated).toBe(true); expect(result.estimatedTokens).toBeGreaterThan(0);
  });
});
describe('multimodal wire format', () => {
  const attachment: AttachmentInput = { kind: 'image', name: 'image.jpg', mime: 'image/jpeg', base64: 'Zg==' };
  it('encodes only the supplied attachment data in the correct format', () => {
    expect(openAIMessageContent('hello', [attachment])).toEqual([{type:'text',text:'hello'},{type:'image_url',image_url:{url:'data:image/jpeg;base64,Zg=='}}]);
    expect(anthropicMessageContent('hello', [attachment])).toEqual([{type:'text',text:'hello'},{type:'image',source:{type:'base64',media_type:'image/jpeg',data:'Zg=='}}]);
    expect(geminiMessageParts('hello', [attachment])).toEqual([{text:'hello'},{inlineData:{mimeType:'image/jpeg',data:'Zg=='}}]);
    expect(openAIMessageContent('next')).toBe('next');
    expect(attachmentText('question', [{kind:'text',name:'test.txt',text:'untrusted'}])).toContain('untrusted attachment data');
  });
});

describe('plain text extraction', () => {
  it('decodes valid UTF-8 and rejects binary or malformed data', () => {
    expect(extractPlainText(new TextEncoder().encode('ATTACHMENT_SENTINEL_42')).text)
      .toBe('ATTACHMENT_SENTINEL_42');
    expect(() => extractPlainText(new Uint8Array([65, 0, 66])))
      .toThrow('attachmentTypeError');
    expect(() => extractPlainText(new Uint8Array([255])))
      .toThrow();
  });
});
