export interface RagChatTurn {
  role: 'user' | 'assistant';
  content: string;
  language?: string;
}

export interface VolunteerChatInput {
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

export interface DemoVolunteerProfile {
  name: string;
  gender: string | null;
  ageBand: string | null;
  languages: string[];
  bestAssistanceAreas: string[];
}

export interface RagChatReply {
  reply: string;
  language?: string;
  /** `reply` in the visitor's language, when the volunteer writes in another one. */
  translation?: { text: string; language: string };
}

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

export function isGuestChatEnabled(setting: string | undefined): boolean {
  return setting?.trim().toLowerCase() !== 'false';
}

function json(status: number, body: unknown): Response {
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

export function parseVolunteerChatInput(value: unknown): VolunteerChatInput | null {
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

export interface VolunteerChatHandlerDependencies {
  verifyUser(token: string): Promise<boolean>;
  allowGuestDemo: boolean;
  loadVolunteer(volunteerId: string): Promise<DemoVolunteerProfile | null>;
  generateReply: ((input: VolunteerChatInput & { volunteer: DemoVolunteerProfile }) => Promise<RagChatReply>) | null;
  log?: (message: string) => void;
}

export function createVolunteerChatHandler({
  verifyUser,
  allowGuestDemo,
  loadVolunteer,
  generateReply,
  log = console.error,
}: VolunteerChatHandlerDependencies) {
  return async function handle(request: Request): Promise<Response> {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    if (request.method !== 'POST') return json(405, { error: 'Use POST.' });

    const token = /^Bearer\s+(.+)$/i.exec(request.headers.get('Authorization') ?? '')?.[1];
    let authenticated = false;
    if (token) {
      try {
        authenticated = await verifyUser(token);
      } catch {
        log('volunteer-chat authorization check failed');
      }
    }
    if (!authenticated && !allowGuestDemo) return json(401, { error: 'Guest demo chat is not enabled.' });

    const contentLength = Number(request.headers.get('Content-Length') ?? 0);
    if (contentLength > MAX_BODY_CHARS) return json(413, { error: 'The chat request is too large.' });
    let body: unknown;
    try {
      const raw = await request.text();
      if (raw.length > MAX_BODY_CHARS) return json(413, { error: 'The chat request is too large.' });
      body = JSON.parse(raw);
    } catch {
      return json(400, { error: 'Send a valid JSON chat request.' });
    }
    const input = parseVolunteerChatInput(body);
    if (!input) return json(400, { error: 'The chat request is invalid.' });
    if (!generateReply) return json(503, { error: 'The volunteer chat service is not configured.' });

    let volunteer: DemoVolunteerProfile | null;
    try {
      volunteer = await loadVolunteer(input.volunteerId);
    } catch {
      log('volunteer-chat profile lookup failed');
      return json(503, { error: 'Volunteer context is unavailable.' });
    }
    if (!volunteer) return json(404, { error: 'The selected demo volunteer was not found.' });

    try {
      const result = await generateReply({ ...input, volunteer });
      const reply = result.reply.trim();
      if (!reply || reply.length > 1000 || (result.language !== undefined && !language(result.language))) {
        log('volunteer-chat provider returned an invalid reply');
        return json(502, { error: 'The volunteer chat service returned an invalid reply.' });
      }
      return json(200, {
        reply,
        ...(result.language ? { language: result.language } : {}),
        ...(result.translation ? { translation: result.translation } : {}),
      });
    } catch {
      log('volunteer-chat provider request failed');
      return json(502, { error: 'The volunteer chat service failed. Try again.' });
    }
  };
}
