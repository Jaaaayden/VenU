import type { DemoVolunteerProfile, RagChatReply, VolunteerChatInput } from './handler.ts';

const GROQ_CHAT_URL = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_MODEL = 'qwen/qwen3.8-27b';
const MAX_REPLY_LENGTH = 1000;

type GroqInput = VolunteerChatInput & { volunteer: DemoVolunteerProfile };
type GroqReply = (input: GroqInput) => Promise<RagChatReply>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function volunteerPrompt(input: GroqInput): string {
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
- Respond like a kind, patient volunteer, using the profile only as conversational context.
- Reply in the visitor's language when possible.
- Do not infer personality, abilities, or personal experiences from the volunteer's demographic details.
- Never claim to be the actual human volunteer. If asked, clearly say this is an AI demo.
- Do not claim a human volunteer accepted the request or is on the way.
- No venue reference documents are provided. Do not invent venue-specific directions, policies, or accessibility facts; say you cannot verify them and direct the visitor to venue staff or signage.
- For immediate danger or a medical emergency, direct the visitor to emergency services and nearby venue staff.
- Keep replies concise and helpful.`;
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
            { role: 'system', content: volunteerPrompt(input) },
            ...input.history.map(({ role, content }) => ({ role, content })),
            { role: 'user', content: input.message },
          ],
          max_tokens: 300,
          temperature: 0.7,
          top_p: 0.8,
        }),
      });
      if (!response.ok) throw new Error(`Groq returned HTTP ${response.status}`);

      const data: unknown = await response.json();
      const firstChoice = isRecord(data) && Array.isArray(data.choices) ? data.choices[0] : null;
      const message = isRecord(firstChoice) ? firstChoice.message : null;
      if (!isRecord(message) || typeof message.content !== 'string') {
        throw new Error('Groq response did not contain a text reply');
      }

      return {
        reply: limitReply(message.content),
        language: input.messageLanguage ?? input.visitor.language,
      };
    } finally {
      clearTimeout(timer);
    }
  };
}
