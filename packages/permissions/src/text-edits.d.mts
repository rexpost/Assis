export interface TextEdit { start: number; end: number; text: string }
export interface TextHunk { id: number; start: number; end: number; before: string; after: string }
export function checkedEditText(value: string, maxBytes?: number): string;
export function planTextEdits(before: string, edits: TextEdit[], maxBytes?: number): TextHunk[];
export function applyTextHunks(before: string, hunks: TextHunk[], approved: number[], maxBytes?: number): string;
export function textRange(text: string, start: number, count: number): { start: number; totalLines: number; startOffset: number; endOffset: number; text: string };
