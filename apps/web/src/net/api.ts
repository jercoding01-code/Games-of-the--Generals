export type FeedbackSentiment = 'love' | 'like' | 'meh' | 'hate';
export type FeedbackCategory = 'upgrade' | 'gameplay' | 'bug' | 'general';
export type ContextMode = 'lobby' | 'online' | 'local';

export interface PublicStatsResponse {
  onlineNow: number;
  activeRooms: number;
  uniquePlayers: number;
  totalMatches: number;
  onlineMatches: number;
  localMatches: number;
  activeToday: number;
}

export interface FeedbackItem {
  id: number;
  sentiment: FeedbackSentiment;
  category: FeedbackCategory;
  comment: string;
  nickname: string;
  contextMode: ContextMode;
  createdAt: string;
}

export interface DailyMatchPoint {
  day: string;
  online: number;
  local: number;
}

export interface SentimentCounts {
  love: number;
  like: number;
  meh: number;
  hate: number;
  total: number;
}

export interface AdminOverviewResponse {
  storageMode: 'postgres' | 'memory';
  live: {
    onlineNow: number;
    activeRooms: number;
  };
  stats: {
    uniquePlayers: number;
    totalVisits: number;
    activeToday: number;
    activeThisWeek: number;
    matchesStarted: number;
    matchesFinished: number;
    onlineMatchesStarted: number;
    onlineMatchesFinished: number;
    localMatchesStarted: number;
    localMatchesFinished: number;
    matchesToday: number;
  };
  dailyMatches: DailyMatchPoint[];
  sentimentCounts: SentimentCounts;
  feedback: FeedbackItem[];
}

export class ApiError extends Error {
  public readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const CLIENT_ID_KEY = 'generals.clientId.v1';
const VISIT_TRACKED_KEY = 'generals.visitTracked.v1';

let fallbackClientId: string | null = null;

function buildApiUrl(route: string): string {
  const base = import.meta.env.VITE_SERVER_URL?.trim().replace(/\/+$/, '');
  return base ? `${base}${route}` : route;
}

function generateClientId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const rand = Math.random().toString(36).slice(2, 12);
  const time = Date.now().toString(36);
  return `gen-${time}-${rand}`;
}

export function getClientId(): string {
  try {
    const existing = localStorage.getItem(CLIENT_ID_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,64}$/.test(existing)) {
      return existing;
    }
    const fresh = generateClientId();
    localStorage.setItem(CLIENT_ID_KEY, fresh);
    return fresh;
  } catch {
    if (!fallbackClientId) {
      fallbackClientId = generateClientId();
    }
    return fallbackClientId;
  }
}

async function postTrack(payload: Record<string, unknown>): Promise<boolean> {
  try {
    const res = await fetch(buildApiUrl('/api/track'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, clientId: getClientId() }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export function trackVisitOncePerSession(): void {
  try {
    if (sessionStorage.getItem(VISIT_TRACKED_KEY) === '1') return;
  } catch {
    // Ignore storage issues.
  }

  void postTrack({ type: 'visit' }).then((ok) => {
    if (!ok) return;
    try {
      sessionStorage.setItem(VISIT_TRACKED_KEY, '1');
    } catch {
      // Ignore storage issues.
    }
  });
}

export function trackLocalMatchStart(): void {
  void postTrack({ type: 'local_start' });
}

export function trackLocalMatchFinish(moveCount: number, reason?: string): void {
  void postTrack({ type: 'local_finish', moveCount, reason });
}

export async function fetchPublicStats(): Promise<PublicStatsResponse | null> {
  try {
    const res = await fetch(buildApiUrl('/api/stats'));
    if (!res.ok) return null;
    return (await res.json()) as PublicStatsResponse;
  } catch {
    return null;
  }
}

async function readErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as { error?: string };
    if (typeof data?.error === 'string' && data.error.trim()) {
      return data.error;
    }
  } catch {
    // Ignore JSON parse errors on error payloads.
  }
  return fallback;
}

export async function submitFeedback(input: {
  sentiment: FeedbackSentiment;
  category: FeedbackCategory;
  comment: string;
  nickname: string;
  contextMode: ContextMode;
}): Promise<{ id: number }> {
  const res = await fetch(buildApiUrl('/api/feedback'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...input,
      clientId: getClientId(),
    }),
  });

  if (!res.ok) {
    throw new ApiError(res.status, await readErrorMessage(res, 'Could not send feedback.'));
  }

  return (await res.json()) as { id: number };
}

export async function fetchAdminOverview(
  adminKey: string,
  sentiment?: FeedbackSentiment,
): Promise<AdminOverviewResponse> {
  const qs = sentiment ? `?sentiment=${encodeURIComponent(sentiment)}` : '';
  const res = await fetch(buildApiUrl(`/api/admin/overview${qs}`), {
    headers: { 'X-Admin-Key': adminKey },
  });

  if (!res.ok) {
    throw new ApiError(res.status, await readErrorMessage(res, 'Failed to load admin overview.'));
  }

  return (await res.json()) as AdminOverviewResponse;
}

export async function deleteAdminFeedback(adminKey: string, id: number): Promise<void> {
  const res = await fetch(buildApiUrl(`/api/admin/feedback/${id}`), {
    method: 'DELETE',
    headers: { 'X-Admin-Key': adminKey },
  });

  if (!res.ok) {
    throw new ApiError(res.status, await readErrorMessage(res, 'Failed to delete feedback.'));
  }
}
