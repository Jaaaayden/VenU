import { chatLanguage } from '@/features/translate/languages';

import { abortError, createMockBackend, type VolunteerBackend } from './backend';
import type { HelpRequest, Match } from './types';

export interface DemoBackendOptions {
  random?: () => number;
  delayMs?: () => number;
}

/**
 * Routes selected guest-demo requests through local simulation instead of the real request/chat
 * tables. Non-demo requests continue through the configured backend unchanged.
 */
export function createDemoBackend(base: VolunteerBackend, options: DemoBackendOptions = {}): VolunteerBackend {
  const random = options.random ?? Math.random;
  const delayMs = options.delayMs ?? (() => Math.floor(5_000 + random() * 10_001));
  const chat = createMockBackend();
  const demoRequests = new Set<string>();
  const isDemoRequest = (id: string) => demoRequests.has(id);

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
    resume(requestId, match) {
      if (match.demo) {
        demoRequests.add(requestId);
        chat.resume?.(requestId, match);
      } else {
        base.resume?.(requestId, match);
      }
    },
    endHelp(requestId) {
      return isDemoRequest(requestId) ? chat.endHelp(requestId) : base.endHelp(requestId);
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
