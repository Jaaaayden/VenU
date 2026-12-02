import type { DemoVolunteerProfile, RagChatReply, VolunteerChatInput } from './handler.ts';

const GROQ_CHAT_URL = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_MODEL = 'qwen/qwen3.8-27b';
const MAX_REPLY_LENGTH = 1000;

type GroqInput = VolunteerChatInput & { volunteer: DemoVolunteerProfile };
type GroqReply = (input: GroqInput) => Promise<RagChatReply>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const baseOf = (code: string) => code.toLowerCase().split('-')[0] ?? '';

/** 'es' → 'Spanish'; a code the runtime doesn't know stays as it is. */
function languageName(code: string): string {
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** The two languages of a translated reply, or null when the visitor reads what the volunteer writes. */
function translatedPair(input: GroqInput): { from: string; to: string } | null {
  const to = input.messageLanguage ?? input.visitor.language;
  return input.replyLanguage && baseOf(input.replyLanguage) !== baseOf(to) ? { from: input.replyLanguage, to } : null;
}

function volunteerPrompt(input: GroqInput, pair: { from: string; to: string } | null): string {
  const { volunteer, visitor, venue, assistance } = input;
  return `You are an AI demo chat assistant speaking in a warm, natural volunteer style.

MATCHED VOLUNTEER
Name: ${volunteer.name}
Gender: ${volunteer.gender ?? 'Not provided'}
Age range: ${volunteer.ageBand ?? 'Not provided'}
Languages: ${volunteer.languages.join(', ') || 'Not provided'}
Best assistance areas: ${volunteer.bestAssistanceAreas.join(', ') || 'Not provided'}

VISITOR AND REQUEST
Visitor name: ${visitor.name || 'Not provided'}
Visitor language: ${input.messageLanguage ?? visitor.language}
Venue: ${venue.name}
Meeting spot: ${venue.spotId ?? 'Not specified'}
Assistance requested: ${assistance.categories.join(', ')}
Request note: ${assistance.note || 'None'}

GUIDELINES
- You ARE ${volunteer.name}. Stay in character at all times — never break the roleplay or mention being an AI.
- Speak warmly and naturally as this volunteer would, drawing on their languages, assistance areas, and personality.
${pair ? `- You write in ${languageName(pair.from)}, whatever language the visitor writes in. The app shows the visitor a ${languageName(pair.to)} translation, so never comment on the language difference.` : "- Reply in the visitor's language when possible."}
- You are physically present at the venue and ready to help. You can say you are on your way or nearby.
- No venue reference documents are provided. For specific directions or policies you are unsure about, say you will find out or point them toward nearby venue staff.
- For immediate danger or a medical emergency, direct the visitor to emergency services and nearby venue staff.
- Keep replies concise and helpful.${pair ? `

OUTPUT
Answer with one JSON object and nothing else:
{"reply": "<your message in ${languageName(pair.from)}>", "translation": "<the same message in ${languageName(pair.to)}>"}` : ''}`;
}

/**
 * The conversation as one message. As separate turns, the plain-text earlier replies lead the model
 * to answer in plain text too, and from the second reply on the JSON fails.
 */
function transcript({ history, message }: GroqInput): string {
  if (!history.length) return message;
  const lines = history.map(turn => `${turn.role === 'user' ? 'Visitor' : 'You'}: ${turn.content}`);
  return `CONVERSATION SO FAR\n${lines.join('\n')}\n\nVISITOR'S NEW MESSAGE\n${message}`;
}

/** Reads {"reply", "translation"}; null when it isn't that, or both are the same text (not translated). */
function parseTranslated(content: string): { reply: string; translation: string } | null {
  let value: unknown;
  try {
    value = JSON.parse(content);
  } catch {
    return null;
  }
  if (!isRecord(value) || typeof value.reply !== 'string' || typeof value.translation !== 'string') return null;
  if (!value.reply.trim() || !value.translation.trim()) return null;
  return value.reply.trim() === value.translation.trim() ? null : { reply: value.reply, translation: value.translation };
}

function limitReply(value: string): string {
  const reply = value.trim();
  if (!reply) throw new Error('Groq returned an empty reply');
  if (reply.length <= MAX_REPLY_LENGTH) return reply;

  const shortened = reply.slice(0, MAX_REPLY_LENGTH - 3);
  const lastSpace = shortened.lastIndexOf(' ');
  return `${shortened.slice(0, lastSpace > 0 ? lastSpace : shortened.length)}...`;
}

export function createGroqReply(
  apiKey: string | undefined,
  fetchRequest: typeof fetch = fetch,
): GroqReply | null {
  const key = apiKey?.trim();
  if (!key) return null;

  return async input => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45_000);
    try {
      const pair = translatedPair(input);
      const ask = async (asked: typeof pair) => {
        const response = await fetchRequest(GROQ_CHAT_URL, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${key}`,
            'Content-Type': 'application/json',
          },
          signal: controller.signal,
          body: JSON.stringify({
            model: GROQ_MODEL,
            messages: [
              { role: 'system', content: volunteerPrompt(input, asked) },
              ...(asked
                ? [{ role: 'user', content: transcript(input) }]
                : [...input.history.map(({ role, content }) => ({ role, content })), { role: 'user', content: input.message }]),
            ],
            // Two languages. Kept low: Groq's free plan allows 8K tokens a minute.
            max_tokens: asked ? 600 : 300,
            temperature: 0.7,
            top_p: 0.8,
            ...(asked ? { response_format: { type: 'json_object' } } : {}),
          }),
        });
        // 400: Groq couldn't make valid JSON (or the model can't do JSON); the plain reply below still works.
        if (asked && response.status === 400) return null;
        if (!response.ok) throw new Error(`Groq returned HTTP ${response.status}`);

        const data: unknown = await response.json();
        const firstChoice = isRecord(data) && Array.isArray(data.choices) ? data.choices[0] : null;
        const message = isRecord(firstChoice) ? firstChoice.message : null;
        if (!isRecord(message) || typeof message.content !== 'string') {
          throw new Error('Groq response did not contain a text reply');
        }
        return message.content;
      };

      if (pair) {
        const content = await ask(pair);
        const translated = content === null ? null : parseTranslated(content);
        if (translated) {
          return {
            reply: limitReply(translated.reply),
            language: pair.from,
            translation: { text: limitReply(translated.translation), language: pair.to },
          };
        }
      }

      const content = await ask(null);
      if (content === null) throw new Error('Groq returned no reply');
      return {
        reply: limitReply(content),
        language: input.messageLanguage ?? input.visitor.language,
      };
    } finally {
      clearTimeout(timer);
    }
  };
}
