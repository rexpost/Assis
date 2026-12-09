import { useCallback } from 'react';
import { getProvider } from '@forge-ai/providers';
import { ProviderError, type AttachmentRef, type ChatMessage, type ProviderErrorCode } from '@forge-ai/core';
import { secretStore } from '../services';
import { useAppStore } from '../store';
import { createTokenBatch } from './tokenBatch';
import { flushSessionPersistence } from '../sessionPersistence';
import { modelCache } from '../features/models/modelCache';
import { loadAttachmentInputs } from '../features/attachments/attachmentStore';

const controllers = new Map<string, AbortController>();

function makeMessage(role: ChatMessage['role'], content: string): ChatMessage {
  return { id: crypto.randomUUID(), role, content, createdAt: Date.now(), status: role === 'assistant' ? 'streaming' : 'complete' };
}

export function useChat() {
  const send = useCallback(async (content: string, existingUserMessage = false, attachments: AttachmentRef[] = [], expectedSessionId?: string) => {
    const state = useAppStore.getState();
    const session = state.sessions.find((item) => item.id === state.activeSessionId);
    if (!session || (expectedSessionId && expectedSessionId !== session.id) || controllers.has(session.id) || (!content.trim() && !attachments.length)) return false;
    const savedProfile = state.settings.profiles.find((item) => item.id === session.profileId)
      ?? state.settings.profiles.find((item) => item.id === state.settings.activeProfileId);
    if (!savedProfile) return false;
    const profile = session.modelOverride ? { ...savedProfile, model: session.modelOverride } : savedProfile;

    const normalized = content.trim();
    if (existingUserMessage) {
      const lastUser = [...session.messages].reverse().find(message => message.role === 'user');
      attachments = lastUser?.attachments ?? [];
    }
    if (!existingUserMessage) {
      const userMessage = { ...makeMessage('user', normalized), attachments: attachments.length ? attachments : undefined };
      state.appendMessage(session.id, userMessage);
      if (session.messages.length === 0) {
        state.updateSession(session.id, (current) => ({
          ...current,
          title: normalized.length > 48 ? `${normalized.slice(0, 45).trimEnd()}…` : normalized || attachments[0]?.name || current.title,
        }));
      }
    }

    if (existingUserMessage && session.messages.at(-1)?.status === 'error') state.updateSession(session.id, current => ({ ...current, messages: current.messages.slice(0, -1) }));
    const currentSession = useAppStore.getState().sessions.find((item) => item.id === session.id)!;
    const assistantMessage = makeMessage('assistant', '');
    useAppStore.getState().appendMessage(session.id, assistantMessage);
    const controller = new AbortController();
    controllers.set(session.id, controller);

    const batch = createTokenBatch(text => {
      useAppStore.getState().updateMessage(session.id, assistantMessage.id, message => ({ ...message, content: message.content + text }));
    });
    try {
      if (attachments.some(item => item.kind === 'image') && modelCache.get(savedProfile)?.find(model => model.id === profile.model)?.supportsVision !== true) throw new ProviderError('vision_unsupported', 'Image capability unknown or unsupported');
      const attachmentInputs = await loadAttachmentInputs(attachments).catch(() => { throw new ProviderError('attachment_unavailable', 'Attachment data unavailable'); });
      const apiKey = profile.secretRef ? await secretStore.get(profile.secretRef) : null;
      const endpoint = new URL(profile.baseUrl);
      if (apiKey && endpoint.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname)) throw new ProviderError('invalid_request', 'insecure endpoint');
      const language = useAppStore.getState().settings.language;
      const replyLanguage = useAppStore.getState().settings.replyInUiLanguage
        ? `Respond in ${language === 'fa' ? 'Persian' : 'English'} unless the user explicitly requests another language.`
        : '';
      const provider = getProvider(profile.kind);
      const messages = currentSession.messages
        .filter((message) => message.role !== 'system' && message.status !== 'error')
        .map(({ role, content: messageContent }) => ({ role, content: messageContent }));
      let usage: ChatMessage['usage'] = undefined;
      for await (const chunk of provider.streamChat({
        profile,
        apiKey: apiKey ?? undefined,
        messages,
        attachments: attachmentInputs,
        signal: controller.signal,
        systemPrompt: [
          'You are ForgeAI, a helpful software engineering assistant.',
          'Do not claim to have inspected, edited, or executed files unless a tool result confirms it.',
          replyLanguage,
        ].filter(Boolean).join(' '),
      })) {
        if (chunk.type === 'text' && chunk.text) batch.push(chunk.text);
        if (chunk.type === 'usage' && chunk.usage) {
          usage = { ...(usage ?? {}), ...chunk.usage };
          if (usage.inputTokens !== undefined && usage.outputTokens !== undefined) {
            usage.totalTokens = usage.totalTokens ?? usage.inputTokens + usage.outputTokens;
          }
          useAppStore.getState().updateMessage(session.id, assistantMessage.id, (message) => ({ ...message, usage }));
        }
        if (chunk.type === 'done') {
          batch.flush();
          useAppStore.getState().updateMessage(session.id, assistantMessage.id, (message) => ({
            ...message, status: 'complete', usage,
          }));
        }
      }
      batch.flush();
      const finalMessage = useAppStore.getState().sessions.find((item) => item.id === session.id)?.messages
        .find((message) => message.id === assistantMessage.id);
      if (finalMessage?.status === 'streaming') {
        useAppStore.getState().updateMessage(session.id, assistantMessage.id, (message) => ({ ...message, status: 'complete', usage }));
      }
    } catch (error) {
      batch.flush();
      if (controller.signal.aborted) {
        useAppStore.getState().updateMessage(session.id, assistantMessage.id, (message) => ({ ...message, status: 'complete' }));
      } else {
        const code: ProviderErrorCode = error instanceof ProviderError ? error.code : 'network';
        const statusDetail = error instanceof ProviderError && error.status ? `HTTP ${error.status}: ` : '';
        const errorMessage = statusDetail.trim().replace(/:$/, ''); // Do not persist arbitrary provider error text.
        useAppStore.getState().updateMessage(session.id, assistantMessage.id, (message) => ({
          ...message, status: 'error', errorCode: code, errorMessage,
        }));
      }
    } finally {
      controllers.delete(session.id);
      void flushSessionPersistence();
    }
    return true;
  }, []);

  const stop = useCallback(() => {
    const sessionId = useAppStore.getState().activeSessionId;
    controllers.get(sessionId)?.abort();
  }, []);

  const retry = useCallback(() => {
    const state = useAppStore.getState();
    const session = state.sessions.find((item) => item.id === state.activeSessionId);
    if (!session) return;
    const lastUser = [...session.messages].reverse().find((message) => message.role === 'user');
    if (lastUser && session.messages.at(-1)?.status === 'error') void send(lastUser.content, true, lastUser.attachments ?? [], session.id);
  }, [send]);

  return { send, stop, retry };
}
