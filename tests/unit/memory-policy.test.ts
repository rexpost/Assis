import { describe, expect, it } from 'vitest';
import { isSensitiveMemory, relevantMemoryContext } from '../../apps/desktop/src/features/memory/memoryPolicy';
import type { MemoryEntry } from '../../apps/desktop/src/features/memory/memoryStore';

const entry = (id: string, content: string, updatedAt = 1): MemoryEntry => ({ id, content, createdAt: 1, updatedAt });

describe('user-controlled memory policy', () => {
  it('blocks secrets, identifiers, financial and personal health details', () => {
    expect(isSensitiveMemory('My API key: sk-example-secret')).toBe(true);
    expect(isSensitiveMemory('national ID: 123456789')).toBe(true);
    expect(isSensitiveMemory('My diagnosis is ...')).toBe(true);
    expect(isSensitiveMemory('My salary is ...')).toBe(true);
    expect(isSensitiveMemory('Prefer TypeScript and concise comments.')).toBe(false);
  });

  it('retrieves only lexically relevant approved entries and caps the injected context', () => {
    const entries = [
      entry('a', 'Prefer TypeScript, explicit types, and concise comments.'),
      entry('b', 'Use short headings in project reports.'),
    ];
    const context = relevantMemoryContext(entries, 'Please help with TypeScript types.', 300);
    expect(context).toContain('TypeScript');
    expect(context).not.toContain('short headings');
    expect(context.length / 3).toBeLessThanOrEqual(300);
    expect(relevantMemoryContext(entries, 'What is the weather?', 300)).toBe('');
  });
});
