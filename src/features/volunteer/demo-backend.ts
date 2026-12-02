import { chatLanguage } from '@/features/translate/languages';
import { supabase } from '@/lib/supabase';

import { abortError, createMockBackend, type GeneratedMessage, type VolunteerBackend } from './backend';
import { generateDemoVolunteerReply, type RagChatInput, type RagChatTurn } from './rag-chat';
import type { ChatMessage, HelpRequest, Match } from './types';

export interface DemoBackendOptions {
  random?: () => number;
  delayMs?: () => number;
  generateReply?: (input: RagChatInput) => Promise<GeneratedMessage>;
}

interface DemoConversation {
  request: HelpRequest;
  match: Match;
  history: RagChatTurn[];
  replyQueue: Promise<void>;
}

function historyFromMessages(messages: ChatMessage[] = []): RagChatTurn[] {
  return messages
    .filter(message => message.text.trim())
    .map((message): RagChatTurn => {
      const turn: RagChatTurn = {
        role: message.from === 'me' ? 'user' : 'assistant',
        content: message.text,
      };
      if (message.lang) turn.language = message.lang;
      return turn;
    })
    .slice(-16);
}

/**
 * Keeps selected guest-demo requests and chat state local, while optionally sourcing replies from
 * the Vercel chat API. Non-demo requests continue through the configured backend unchanged.
 */
export function createDemoBackend(base: VolunteerBackend, options: DemoBackendOptions = {}): VolunteerBackend {
  const random = options.random ?? Math.random;
  const delayMs = options.delayMs ?? (() => Math.floor(5_000 + random() * 10_001));
  const conversations = new Map<string, DemoConversation>();
  const demoRequests = new Set<string>();
  const isDemoRequest = (id: string) => demoRequests.has(id);
  const supabaseClient = supabase;
  const generateReply = options.generateReply ?? (supabaseClient
    ? (input: RagChatInput) => generateDemoVolunteerReply(supabaseClient, input)
    : undefined);
  const chat = createMockBackend(undefined, generateReply
    ? async (requestId, message, messageLanguage) => {
        const conversation = conversations.get(requestId);
        if (!conversation) throw new Error('The demo conversation is no longer available');

        const task = conversation.replyQueue.then(async () => {
          const previousHistory = conversation.history;
          const reply = await generateReply({
            request: conversation.request,
            match: conversation.match,
            history: previousHistory.slice(-16),
            message,
            messageLanguage,
          });
          if (!reply.text.trim()) throw new Error('The volunteer reply was empty');
          const assistantLanguage = reply.language ?? conversation.match.language;
          conversation.history = [
            ...previousHistory,
            { role: 'user', content: message, ...(messageLanguage ? { language: messageLanguage } : {}) },
            { role: 'assistant', content: reply.text, ...(assistantLanguage ? { language: assistantLanguage } : {}) },
          ];
          return { text: reply.text, language: assistantLanguage, ...(reply.translation ? { translation: reply.translation } : {}) };
        });
        conversation.replyQueue = task.then(() => undefined, () => undefined);
        return task;
      }
    : undefined);

  function findDemoMatch(request: HelpRequest, signal: AbortSignal): Promise<Match> {
    const candidates = request.demoCandidates ?? [];
    if (candidates.length === 0 || candidates.length > 3) {
      return Promise.reject(new Error('A demo request must select one to three volunteers'));
    }

    return new Promise((resolve, reject) => {
      if (signal.aborted) {
        reject(abortError());
        return;
      }

      demoRequests.add(request.id);
      let settled = false;
      let timer: ReturnType<typeof setTimeout>;
      const finish = (action: () => void) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal.removeEventListener('abort', onAbort);
        action();
      };
      const onAbort = () => finish(() => {
        demoRequests.delete(request.id);
        conversations.delete(request.id);
        reject(abortError());
      });
      timer = setTimeout(() => finish(() => {
        const volunteer = candidates[Math.min(candidates.length - 1, Math.floor(random() * candidates.length))]!;
        const match: Match = {
          volunteer,
          language: chatLanguage(volunteer.languages),
          etaMinutes: null,
          distanceFeet: Math.round(volunteer.distanceMeters * 3.28084),
          demo: true,
        };
        conversations.set(request.id, { request, match, history: [], replyQueue: Promise.resolve() });
        chat.resume?.(request.id, match);
        resolve(match);
      }), Math.max(0, delayMs()));

      signal.addEventListener('abort', onAbort, { once: true });
      if (signal.aborted) onAbort();
    });
  }

  return {
    ...base,
    findVolunteer(request, signal) {
      return request.demoCandidates
        ? findDemoMatch(request, signal)
        : base.findVolunteer(request, signal);
    },
    cancelRequest(requestId) {
      if (!isDemoRequest(requestId)) return base.cancelRequest(requestId);
      demoRequests.delete(requestId);
      conversations.delete(requestId);
      return chat.cancelRequest(requestId);
    },
    // A demo search that runs out of time: nobody else can have taken it, so it's always withdrawn.
    async withdrawRequest(requestId) {
      if (!isDemoRequest(requestId)) {
        if (base.withdrawRequest) return base.withdrawRequest(requestId);
        await base.cancelRequest(requestId);
        return null;
      }
      demoRequests.delete(requestId);
      conversations.delete(requestId);
      await chat.cancelRequest(requestId);
      return null;
    },
    sendMessage(requestId, text, lang) {
      return isDemoRequest(requestId)
        ? chat.sendMessage(requestId, text, lang)
        : base.sendMessage(requestId, text, lang);
    },
    onMessage(requestId, listener, since) {
      return isDemoRequest(requestId)
        ? chat.onMessage(requestId, listener, since)
        : base.onMessage(requestId, listener, since);
    },
    onTyping(requestId, listener) {
      return isDemoRequest(requestId)
        ? chat.onTyping?.(requestId, listener) ?? (() => {})
        : base.onTyping?.(requestId, listener) ?? (() => {});
    },
    onClosed(requestId, listener) {
      return isDemoRequest(requestId)
        ? () => {}
        : base.onClosed?.(requestId, listener) ?? (() => {});
    },
    onReleased(requestId, volunteerId, listener) {
      return isDemoRequest(requestId)
        ? () => {}
        : base.onReleased?.(requestId, volunteerId, listener) ?? (() => {});
    },
    resume(requestId, match, request, messages) {
      if (match.demo) {
        demoRequests.add(requestId);
        if (request) {
          conversations.set(requestId, {
            request,
            match,
            history: historyFromMessages(messages),
            replyQueue: Promise.resolve(),
          });
        }
        chat.resume?.(requestId, match);
      } else {
        base.resume?.(requestId, match, request, messages);
      }
    },
    endHelp(requestId) {
      if (!isDemoRequest(requestId)) return base.endHelp(requestId);
      conversations.delete(requestId);
      return chat.endHelp(requestId);
    },
    submitFeedback(feedback) {
      return demoRequests.has(feedback.requestId)
        ? chat.submitFeedback(feedback)
        : base.submitFeedback(feedback);
    },
    reportProblem(report) {
      return demoRequests.has(report.requestId)
        ? chat.reportProblem(report)
        : base.reportProblem(report);
    },
  };
}
