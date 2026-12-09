export const PROTOCOL_VERSION = 1;

export type ClientMessage =
  | { type: 'hello'; protocolVersion: number; clientId: string }
  | { type: 'chat.start'; sessionId: string; message: string }
  | { type: 'chat.cancel'; sessionId: string }
  | { type: 'approval.respond'; requestId: string; approved: boolean };

export type ServerMessage =
  | { type: 'hello.ack'; protocolVersion: number; serverId: string }
  | { type: 'chat.delta'; sessionId: string; text: string }
  | { type: 'chat.done'; sessionId: string }
  | { type: 'approval.request'; requestId: string; summary: string }
  | { type: 'task.status'; sessionId: string; status: 'running' | 'waiting' | 'complete' | 'failed' };
