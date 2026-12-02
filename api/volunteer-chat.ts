import { createClient } from '@supabase/supabase-js';

// ---------------------------------------------------------------------------
// Types (inlined from supabase/functions/volunteer-chat/handler.ts)
// ---------------------------------------------------------------------------

interface RagChatTurn {
  role: 'user' | 'assistant';
  content: string;
  language?: string;
}

interface VolunteerChatInput {
  volunteerId: string;
  visitor: { name: string; language: string };
  venue: { id: string; name: string; spotId: string | null };
  assistance: { categories: string[]; note: string };
  history: RagChatTurn[];
  message: string;
  messageLanguage: string | null;
  /** The language the volunteer writes in. Set: the reply comes with a translation for a visitor who reads another one. */
  replyLanguage: string | null;
}

interface DemoVolunteerProfile {
  name: string;
  gender: string | null;
  ageBand: string | null;
  languages: string[];
  bestAssistanceAreas: string[];
}

interface RagChatReply {
  reply: string;
  language?: string;
  /** `reply` in the visitor's language, when the volunteer writes in another one. */
  translation?: { text: string; language: string };
}

// ---------------------------------------------------------------------------
// Handler (inlined from supabase/functions/volunteer-chat/handler.ts)
// ---------------------------------------------------------------------------

const HELP_TYPES = new Set(['physical', 'directions', 'language', 'quiet', 'lost', 'other']);
const VENUES = new Set(['sofi', 'crypto-arena', 'intuit-dome', 'ucla-village', 'ucla-campus']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BODY_CHARS = 40_000;
const MAX_HISTORY = 16;
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function isGuestChatEnabled(setting: string | undefined): boolean {
  return setting?.trim().toLowerCase() !== 'false';
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Cache-Control': 'no-store', 'Content-Type': 'application/json' },
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown, maximum: number, required = false): value is string {
  return typeof value === 'string' && value.length <= maximum && (!required || !!value.trim());
}

function language(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9-]{2,12}$/.test(value);
}

function parseHistory(value: unknown): RagChatTurn[] | null {
  if (!Array.isArray(value) || value.length > MAX_HISTORY) return null;
  const turns: RagChatTurn[] = [];
  for (const turn of value) {
    if (!isRecord(turn) || (turn.role !== 'user' && turn.role !== 'assistant') || !text(turn.content, 1000, true)) return null;
    if (turn.language !== undefined && !language(turn.language)) return null;
    turns.push({
      role: turn.role,
      content: turn.content,
      ...(typeof turn.language === 'string' ? { language: turn.language } : {}),
    });
  }
  return turns;
}

function parseVolunteerChatInput(value: unknown): VolunteerChatInput | null {
  if (!isRecord(value) || typeof value.volunteer_id !== 'string' || !UUID.test(value.volunteer_id)) return null;
  const visitor = value.visitor;
  const venue = value.venue;
  const assistance = value.assistance;
  const message = value.message;
  const messageLanguage = value.message_language;
  const replyLanguage = value.reply_language;
  const history = parseHistory(value.history);
  if (!isRecord(visitor) || !isRecord(venue) || !isRecord(assistance) || !history) return null;
  if (!text(visitor.name, 40) || !language(visitor.language)) return null;
  if (!text(venue.id, 40, true) || !VENUES.has(venue.id) || !text(venue.name, 120, true)) return null;
  if (venue.spot_id !== null && !text(venue.spot_id, 80)) return null;
  if (!Array.isArray(assistance.categories) || assistance.categories.length < 1 || assistance.categories.length > 6) return null;
  const categories = assistance.categories.filter((category): category is string => typeof category === 'string');
  if (categories.length !== assistance.categories.length || !categories.every(category => HELP_TYPES.has(category))) return null;
  if (!text(assistance.note, 500)) return null;
  if (!text(message, 1000, true)) return null;
  if (messageLanguage !== null && messageLanguage !== undefined && !language(messageLanguage)) return null;
  if (replyLanguage !== null && replyLanguage !== undefined && !language(replyLanguage)) return null;

  return {
    volunteerId: value.volunteer_id,
    visitor: { name: visitor.name, language: visitor.language },
    venue: { id: venue.id, name: venue.name, spotId: typeof venue.spot_id === 'string' ? venue.spot_id : null },
    assistance: { categories, note: assistance.note },
    history,
    message,
    messageLanguage: typeof messageLanguage === 'string' ? messageLanguage : null,
    replyLanguage: typeof replyLanguage === 'string' ? replyLanguage : null,
  };
}

// ---------------------------------------------------------------------------
// Groq client (inlined from supabase/functions/volunteer-chat/groq.ts)
// ---------------------------------------------------------------------------

const GROQ_CHAT_URL = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_MODEL = 'qwen/qwen3.8-27b';
const MAX_REPLY_LENGTH = 1000;

type GroqInput = VolunteerChatInput & { volunteer: DemoVolunteerProfile };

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

function createGroqReply(apiKey: string | undefined): ((input: GroqInput) => Promise<RagChatReply>) | null {
  const key = apiKey?.trim();
  if (!key) return null;

  return async input => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45_000);
    try {
      const pair = translatedPair(input);
      const ask = async (asked: typeof pair) => {
        const response = await fetch(GROQ_CHAT_URL, {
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

// ---------------------------------------------------------------------------
// Vercel function: wires up Supabase clients and the handler
// ---------------------------------------------------------------------------

const supabaseUrl = process.env.SUPABASE_URL ?? process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const anonKey = process.env.SUPABASE_ANON_KEY ?? process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';

const authClient = supabaseUrl && anonKey
  ? createClient(supabaseUrl, anonKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })
  : null;
const adminClient = supabaseUrl && serviceRoleKey
  ? createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })
  : null;

async function verifyUser(token: string): Promise<boolean> {
  if (!authClient) return false;
  const { data, error } = await authClient.auth.getClaims(token);
  const claims = data?.claims;
  return !error && claims?.role === 'authenticated' && claims.is_anonymous !== true;
}

async function loadVolunteer(volunteerId: string): Promise<DemoVolunteerProfile | null> {
  if (!adminClient) throw new Error('SUPABASE_SERVICE_ROLE_KEY is not configured in Vercel');
  const [profile, demoLocation] = await Promise.all([
    adminClient
      .from('profiles')
      .select('first_name, gender, age_band, languages, trainings')
      .eq('id', volunteerId)
      .eq('role', 'volunteer')
      .maybeSingle(),
    adminClient
      .from('demo_volunteer_locations')
      .select('user_id')
      .eq('user_id', volunteerId)
      .maybeSingle(),
  ]);
  if (profile.error) throw profile.error;
  if (demoLocation.error) throw demoLocation.error;
  if (!profile.data || !demoLocation.data || typeof profile.data.first_name !== 'string') return null;

  const strings = (value: unknown) =>
    Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
  return {
    name: profile.data.first_name,
    gender: typeof profile.data.gender === 'string' ? profile.data.gender : null,
    ageBand: typeof profile.data.age_band === 'string' ? profile.data.age_band : null,
    languages: strings(profile.data.languages),
    bestAssistanceAreas: strings(profile.data.trainings),
  };
}

const generateReply = createGroqReply(process.env.GROQ_API_KEY);
const allowGuestDemo = isGuestChatEnabled(process.env.VOLUNTEER_CHAT_ALLOW_GUESTS);

async function handleVolunteerChat(request: Request): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (request.method !== 'POST') return jsonResponse(405, { error: 'Use POST.' });

  const token = /^Bearer\s+(.+)$/i.exec(request.headers.get('Authorization') ?? '')?.[1];
  let authenticated = false;
  if (token) {
    try {
      authenticated = await verifyUser(token);
    } catch {
      console.error('volunteer-chat authorization check failed');
    }
  }
  if (!authenticated && !allowGuestDemo) return jsonResponse(401, { error: 'Guest demo chat is not enabled.' });

  const contentLength = Number(request.headers.get('Content-Length') ?? 0);
  if (contentLength > MAX_BODY_CHARS) return jsonResponse(413, { error: 'The chat request is too large.' });
  let body: unknown;
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY_CHARS) return jsonResponse(413, { error: 'The chat request is too large.' });
    body = JSON.parse(raw);
  } catch {
    return jsonResponse(400, { error: 'Send a valid JSON chat request.' });
  }

  const input = parseVolunteerChatInput(body);
  if (!input) return jsonResponse(400, { error: 'The chat request is invalid.' });
  if (!generateReply) return jsonResponse(503, { error: 'The volunteer chat service is not configured.' });

  let volunteer: DemoVolunteerProfile | null;
  try {
    volunteer = await loadVolunteer(input.volunteerId);
  } catch {
    console.error('volunteer-chat profile lookup failed');
    return jsonResponse(503, { error: 'Volunteer context is unavailable.' });
  }
  if (!volunteer) return jsonResponse(404, { error: 'The selected demo volunteer was not found.' });

  try {
    const result = await generateReply({ ...input, volunteer });
    const reply = result.reply.trim();
    if (!reply || reply.length > 1000 || (result.language !== undefined && !language(result.language))) {
      console.error('volunteer-chat provider returned an invalid reply');
      return jsonResponse(502, { error: 'The volunteer chat service returned an invalid reply.' });
    }
    return jsonResponse(200, {
      reply,
      ...(result.language ? { language: result.language } : {}),
      ...(result.translation ? { translation: result.translation } : {}),
    });
  } catch {
    console.error('volunteer-chat provider request failed');
    return jsonResponse(502, { error: 'The volunteer chat service failed. Try again.' });
  }
}

export const config = { maxDuration: 60 };

export default { fetch: handleVolunteerChat };
