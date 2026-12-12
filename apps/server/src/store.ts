import { Pool } from 'pg';

export const FEEDBACK_SENTIMENTS = ['love', 'like', 'meh', 'hate'] as const;
export type FeedbackSentiment = (typeof FEEDBACK_SENTIMENTS)[number];

export const FEEDBACK_CATEGORIES = ['upgrade', 'gameplay', 'bug', 'general'] as const;
export type FeedbackCategory = (typeof FEEDBACK_CATEGORIES)[number];

export const CONTEXT_MODES = ['lobby', 'online', 'local'] as const;
export type ContextMode = (typeof CONTEXT_MODES)[number];

export interface PublicStats {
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

export interface AdminDashboardData {
  storageMode: 'postgres' | 'memory';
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

export interface MatchEventInput {
  eventType: 'match_started' | 'match_finished';
  mode: 'online' | 'local';
  clientId?: string;
  moveCount?: number;
  reason?: string;
}

export interface AddFeedbackInput {
  sentiment: FeedbackSentiment;
  category: FeedbackCategory;
  comment: string;
  nickname: string;
  contextMode: ContextMode;
  clientId?: string;
}

export interface TelemetryStore {
  readonly storageMode: 'postgres' | 'memory';
  init(): Promise<void>;
  close(): Promise<void>;
  recordVisit(clientId: string): Promise<void>;
  recordMatchEvent(input: MatchEventInput): Promise<void>;
  addFeedback(input: AddFeedbackInput): Promise<FeedbackItem>;
  deleteFeedback(id: number): Promise<boolean>;
  getPublicStats(): Promise<PublicStats>;
  getAdminDashboard(opts?: { sentiment?: FeedbackSentiment; limit?: number }): Promise<AdminDashboardData>;
}

const SENTIMENT_SET = new Set<string>(FEEDBACK_SENTIMENTS);
const CATEGORY_SET = new Set<string>(FEEDBACK_CATEGORIES);
const CONTEXT_MODE_SET = new Set<string>(CONTEXT_MODES);
const CLIENT_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

export function isFeedbackSentiment(value: unknown): value is FeedbackSentiment {
  return typeof value === 'string' && SENTIMENT_SET.has(value);
}

export function isFeedbackCategory(value: unknown): value is FeedbackCategory {
  return typeof value === 'string' && CATEGORY_SET.has(value);
}

export function isContextMode(value: unknown): value is ContextMode {
  return typeof value === 'string' && CONTEXT_MODE_SET.has(value);
}

export function sanitizeClientId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return CLIENT_ID_RE.test(trimmed) ? trimmed : null;
}

export function sanitizeFeedbackComment(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/\r\n/g, '\n')
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, '')
    .trim()
    .slice(0, 1000);
}

export function sanitizeFeedbackNickname(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 30);
}

function utcDayKey(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function last14UtcDays(nowMs = Date.now()): string[] {
  const todayUtcMidnight = Date.parse(`${utcDayKey(nowMs)}T00:00:00.000Z`);
  const days: string[] = [];
  for (let i = 13; i >= 0; i--) {
    days.push(utcDayKey(todayUtcMidnight - i * DAY_MS));
  }
  return days;
}

function clampFeedbackLimit(limit?: number): number {
  if (typeof limit !== 'number' || !Number.isFinite(limit)) return 100;
  return Math.max(1, Math.min(250, Math.floor(limit)));
}

function shouldUseSsl(connectionString: string): boolean {
  return !/localhost|127\.0\.0\.1|sslmode=disable/i.test(connectionString);
}

interface MemoryVisitor {
  firstSeen: number;
  lastSeen: number;
  visits: number;
}

interface MemoryGameEvent {
  eventType: 'match_started' | 'match_finished';
  mode: 'online' | 'local';
  clientId?: string;
  moveCount?: number;
  reason?: string;
  createdAt: number;
}

export class MemoryTelemetryStore implements TelemetryStore {
  public readonly storageMode = 'memory' as const;
  private readonly visitors = new Map<string, MemoryVisitor>();
  private readonly events: MemoryGameEvent[] = [];
  private readonly feedbackItems: FeedbackItem[] = [];
  private nextFeedbackId = 1;

  public async init(): Promise<void> {
    // No external setup needed for in-memory mode.
  }

  public async close(): Promise<void> {
    // Nothing to close.
  }

  public async recordVisit(clientId: string): Promise<void> {
    const now = Date.now();
    const existing = this.visitors.get(clientId);
    if (existing) {
      existing.lastSeen = now;
      existing.visits += 1;
    } else {
      this.visitors.set(clientId, { firstSeen: now, lastSeen: now, visits: 1 });
    }
  }

  public async recordMatchEvent(input: MatchEventInput): Promise<void> {
    this.events.push({
      eventType: input.eventType,
      mode: input.mode,
      clientId: input.clientId,
      moveCount: input.moveCount,
      reason: input.reason,
      createdAt: Date.now(),
    });
  }

  public async addFeedback(input: AddFeedbackInput): Promise<FeedbackItem> {
    const item: FeedbackItem = {
      id: this.nextFeedbackId++,
      sentiment: input.sentiment,
      category: input.category,
      comment: input.comment,
      nickname: input.nickname,
      contextMode: input.contextMode,
      createdAt: new Date().toISOString(),
    };
    this.feedbackItems.push(item);
    return item;
  }

  public async deleteFeedback(id: number): Promise<boolean> {
    const idx = this.feedbackItems.findIndex((item) => item.id === id);
    if (idx === -1) return false;
    this.feedbackItems.splice(idx, 1);
    return true;
  }

  public async getPublicStats(): Promise<PublicStats> {
    const cutoff24h = Date.now() - DAY_MS;
    let activeToday = 0;
    for (const visitor of this.visitors.values()) {
      if (visitor.lastSeen >= cutoff24h) activeToday += 1;
    }

    let onlineMatches = 0;
    let localMatches = 0;
    for (const ev of this.events) {
      if (ev.eventType !== 'match_started') continue;
      if (ev.mode === 'online') onlineMatches += 1;
      else localMatches += 1;
    }

    return {
      uniquePlayers: this.visitors.size,
      totalMatches: onlineMatches + localMatches,
      onlineMatches,
      localMatches,
      activeToday,
    };
  }

  public async getAdminDashboard(
    opts: { sentiment?: FeedbackSentiment; limit?: number } = {},
  ): Promise<AdminDashboardData> {
    const now = Date.now();
    const cutoff24h = now - DAY_MS;
    const cutoff7d = now - 7 * DAY_MS;
    const todayKey = utcDayKey(now);

    let totalVisits = 0;
    let activeToday = 0;
    let activeThisWeek = 0;
    for (const visitor of this.visitors.values()) {
      totalVisits += visitor.visits;
      if (visitor.lastSeen >= cutoff24h) activeToday += 1;
      if (visitor.lastSeen >= cutoff7d) activeThisWeek += 1;
    }

    let onlineMatchesStarted = 0;
    let onlineMatchesFinished = 0;
    let localMatchesStarted = 0;
    let localMatchesFinished = 0;
    let matchesToday = 0;

    const days = last14UtcDays(now);
    const dailyMap = new Map<string, DailyMatchPoint>(
      days.map((day) => [day, { day, online: 0, local: 0 }]),
    );

    for (const ev of this.events) {
      if (ev.eventType === 'match_started') {
        if (ev.mode === 'online') onlineMatchesStarted += 1;
        else localMatchesStarted += 1;

        const key = utcDayKey(ev.createdAt);
        if (key === todayKey) matchesToday += 1;
        const point = dailyMap.get(key);
        if (point) {
          if (ev.mode === 'online') point.online += 1;
          else point.local += 1;
        }
      } else if (ev.eventType === 'match_finished') {
        if (ev.mode === 'online') onlineMatchesFinished += 1;
        else localMatchesFinished += 1;
      }
    }

    const sentimentCounts: SentimentCounts = {
      love: 0,
      like: 0,
      meh: 0,
      hate: 0,
      total: this.feedbackItems.length,
    };
    for (const item of this.feedbackItems) {
      sentimentCounts[item.sentiment] += 1;
    }

    const limit = clampFeedbackLimit(opts.limit);
    const filtered = opts.sentiment
      ? this.feedbackItems.filter((item) => item.sentiment === opts.sentiment)
      : this.feedbackItems;
    const feedback = filtered.slice(-limit).reverse();

    return {
      storageMode: 'memory',
      stats: {
        uniquePlayers: this.visitors.size,
        totalVisits,
        activeToday,
        activeThisWeek,
        matchesStarted: onlineMatchesStarted + localMatchesStarted,
        matchesFinished: onlineMatchesFinished + localMatchesFinished,
        onlineMatchesStarted,
        onlineMatchesFinished,
        localMatchesStarted,
        localMatchesFinished,
        matchesToday,
      },
      dailyMatches: days.map((day) => dailyMap.get(day)!),
      sentimentCounts,
      feedback,
    };
  }
}

export class PostgresTelemetryStore implements TelemetryStore {
  public readonly storageMode = 'postgres' as const;
  private readonly pool: Pool;
  private initialized = false;
  private initPromise: Promise<void> | null = null;

  constructor(connectionString: string) {
    this.pool = new Pool({
      connectionString,
      max: 5,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
      ssl: shouldUseSsl(connectionString) ? { rejectUnauthorized: false } : false,
    });
    this.pool.on('error', (err) => {
      console.error('[store] Unexpected PostgreSQL pool error:', err);
    });
  }

  public async init(): Promise<void> {
    if (this.initialized) return;
    if (!this.initPromise) {
      this.initPromise = this.runSchemaMigration()
        .then(() => {
          this.initialized = true;
        })
        .catch((err) => {
          this.initPromise = null;
          throw err;
        });
    }
    return this.initPromise;
  }

  private async runSchemaMigration(): Promise<void> {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS visitors (
        client_id TEXT PRIMARY KEY,
        first_seen TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        last_seen TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        visits INTEGER NOT NULL DEFAULT 1
      );

      CREATE TABLE IF NOT EXISTS game_events (
        id BIGSERIAL PRIMARY KEY,
        event_type TEXT NOT NULL,
        mode TEXT NOT NULL,
        client_id TEXT,
        move_count INTEGER,
        reason TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_game_events_created_at ON game_events (created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_game_events_event_type ON game_events (event_type);

      CREATE TABLE IF NOT EXISTS feedback (
        id BIGSERIAL PRIMARY KEY,
        sentiment TEXT NOT NULL,
        category TEXT NOT NULL,
        comment TEXT NOT NULL DEFAULT '',
        nickname TEXT NOT NULL DEFAULT '',
        client_id TEXT,
        context_mode TEXT NOT NULL DEFAULT 'lobby',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_feedback_created_at ON feedback (created_at DESC);
    `);
  }

  private async ensureReady(): Promise<void> {
    if (!this.initialized) {
      await this.init();
    }
  }

  public async close(): Promise<void> {
    await this.pool.end();
  }

  public async recordVisit(clientId: string): Promise<void> {
    await this.ensureReady();
    await this.pool.query(
      `
      INSERT INTO visitors (client_id, first_seen, last_seen, visits)
      VALUES ($1, NOW(), NOW(), 1)
      ON CONFLICT (client_id)
      DO UPDATE SET
        last_seen = NOW(),
        visits = visitors.visits + 1
      `,
      [clientId],
    );
  }

  public async recordMatchEvent(input: MatchEventInput): Promise<void> {
    await this.ensureReady();
    await this.pool.query(
      `
      INSERT INTO game_events (event_type, mode, client_id, move_count, reason)
      VALUES ($1, $2, $3, $4, $5)
      `,
      [
        input.eventType,
        input.mode,
        input.clientId ?? null,
        typeof input.moveCount === 'number' ? input.moveCount : null,
        input.reason ?? null,
      ],
    );
  }

  public async addFeedback(input: AddFeedbackInput): Promise<FeedbackItem> {
    await this.ensureReady();
    const res = await this.pool.query<{
      id: number;
      sentiment: FeedbackSentiment;
      category: FeedbackCategory;
      comment: string;
      nickname: string;
      context_mode: ContextMode;
      created_at: Date | string;
    }>(
      `
      INSERT INTO feedback (sentiment, category, comment, nickname, client_id, context_mode)
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING id::int AS id, sentiment, category, comment, nickname, context_mode, created_at
      `,
      [
        input.sentiment,
        input.category,
        input.comment,
        input.nickname,
        input.clientId ?? null,
        input.contextMode,
      ],
    );
    const row = res.rows[0];
    return {
      id: Number(row.id),
      sentiment: row.sentiment,
      category: row.category,
      comment: row.comment,
      nickname: row.nickname,
      contextMode: row.context_mode,
      createdAt:
        row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    };
  }

  public async deleteFeedback(id: number): Promise<boolean> {
    await this.ensureReady();
    const res = await this.pool.query('DELETE FROM feedback WHERE id = $1', [id]);
    return (res.rowCount ?? 0) > 0;
  }

  public async getPublicStats(): Promise<PublicStats> {
    await this.ensureReady();
    const [visitorsRes, matchesRes] = await Promise.all([
      this.pool.query<{ unique_players: number; active_today: number }>(`
        SELECT
          COUNT(*)::int AS unique_players,
          COUNT(*) FILTER (WHERE last_seen >= NOW() - INTERVAL '24 hours')::int AS active_today
        FROM visitors
      `),
      this.pool.query<{ online_matches: number; local_matches: number }>(`
        SELECT
          COUNT(*) FILTER (WHERE event_type = 'match_started' AND mode = 'online')::int AS online_matches,
          COUNT(*) FILTER (WHERE event_type = 'match_started' AND mode = 'local')::int AS local_matches
        FROM game_events
      `),
    ]);

    const v = visitorsRes.rows[0];
    const m = matchesRes.rows[0];
    const onlineMatches = Number(m?.online_matches ?? 0);
    const localMatches = Number(m?.local_matches ?? 0);

    return {
      uniquePlayers: Number(v?.unique_players ?? 0),
      totalMatches: onlineMatches + localMatches,
      onlineMatches,
      localMatches,
      activeToday: Number(v?.active_today ?? 0),
    };
  }

  public async getAdminDashboard(
    opts: { sentiment?: FeedbackSentiment; limit?: number } = {},
  ): Promise<AdminDashboardData> {
    await this.ensureReady();
    const limit = clampFeedbackLimit(opts.limit);

    const feedbackQuery = opts.sentiment
      ? this.pool.query<{
          id: number;
          sentiment: FeedbackSentiment;
          category: FeedbackCategory;
          comment: string;
          nickname: string;
          context_mode: ContextMode;
          created_at: Date | string;
        }>(
          `
          SELECT id::int AS id, sentiment, category, comment, nickname, context_mode, created_at
          FROM feedback
          WHERE sentiment = $1
          ORDER BY created_at DESC, id DESC
          LIMIT $2
          `,
          [opts.sentiment, limit],
        )
      : this.pool.query<{
          id: number;
          sentiment: FeedbackSentiment;
          category: FeedbackCategory;
          comment: string;
          nickname: string;
          context_mode: ContextMode;
          created_at: Date | string;
        }>(
          `
          SELECT id::int AS id, sentiment, category, comment, nickname, context_mode, created_at
          FROM feedback
          ORDER BY created_at DESC, id DESC
          LIMIT $1
          `,
          [limit],
        );

    const [visitorRes, matchSummaryRes, dailyRes, sentimentRes, feedbackRes] = await Promise.all([
      this.pool.query<{
        unique_players: number;
        total_visits: number;
        active_today: number;
        active_week: number;
      }>(`
        SELECT
          COUNT(*)::int AS unique_players,
          COALESCE(SUM(visits), 0)::int AS total_visits,
          COUNT(*) FILTER (WHERE last_seen >= NOW() - INTERVAL '24 hours')::int AS active_today,
          COUNT(*) FILTER (WHERE last_seen >= NOW() - INTERVAL '7 days')::int AS active_week
        FROM visitors
      `),
      this.pool.query<{
        online_started: number;
        online_finished: number;
        local_started: number;
        local_finished: number;
        matches_today: number;
      }>(`
        SELECT
          COUNT(*) FILTER (WHERE event_type = 'match_started' AND mode = 'online')::int AS online_started,
          COUNT(*) FILTER (WHERE event_type = 'match_finished' AND mode = 'online')::int AS online_finished,
          COUNT(*) FILTER (WHERE event_type = 'match_started' AND mode = 'local')::int AS local_started,
          COUNT(*) FILTER (WHERE event_type = 'match_finished' AND mode = 'local')::int AS local_finished,
          COUNT(*) FILTER (
            WHERE event_type = 'match_started'
              AND (created_at AT TIME ZONE 'UTC')::date = (NOW() AT TIME ZONE 'UTC')::date
          )::int AS matches_today
        FROM game_events
      `),
      this.pool.query<{ day: string; online: number; local: number }>(`
        SELECT
          TO_CHAR(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
          COUNT(*) FILTER (WHERE mode = 'online')::int AS online,
          COUNT(*) FILTER (WHERE mode = 'local')::int AS local
        FROM game_events
        WHERE event_type = 'match_started'
          AND created_at >= DATE_TRUNC('day', NOW() AT TIME ZONE 'UTC') - INTERVAL '13 days'
        GROUP BY 1
        ORDER BY 1 ASC
      `),
      this.pool.query<{ sentiment: string; count: number }>(`
        SELECT sentiment, COUNT(*)::int AS count
        FROM feedback
        GROUP BY sentiment
      `),
      feedbackQuery,
    ]);

    const vr = visitorRes.rows[0];
    const mr = matchSummaryRes.rows[0];
    const onlineMatchesStarted = Number(mr?.online_started ?? 0);
    const onlineMatchesFinished = Number(mr?.online_finished ?? 0);
    const localMatchesStarted = Number(mr?.local_started ?? 0);
    const localMatchesFinished = Number(mr?.local_finished ?? 0);

    const days = last14UtcDays();
    const dailyMap = new Map<string, DailyMatchPoint>(
      days.map((day) => [day, { day, online: 0, local: 0 }]),
    );
    for (const row of dailyRes.rows) {
      const point = dailyMap.get(row.day);
      if (point) {
        point.online = Number(row.online ?? 0);
        point.local = Number(row.local ?? 0);
      }
    }

    const sentimentCounts: SentimentCounts = { love: 0, like: 0, meh: 0, hate: 0, total: 0 };
    for (const row of sentimentRes.rows) {
      if (isFeedbackSentiment(row.sentiment)) {
        const cnt = Number(row.count ?? 0);
        sentimentCounts[row.sentiment] = cnt;
        sentimentCounts.total += cnt;
      }
    }

    const feedback: FeedbackItem[] = feedbackRes.rows.map((row) => ({
      id: Number(row.id),
      sentiment: isFeedbackSentiment(row.sentiment) ? row.sentiment : 'like',
      category: isFeedbackCategory(row.category) ? row.category : 'general',
      comment: row.comment,
      nickname: row.nickname,
      contextMode: isContextMode(row.context_mode) ? row.context_mode : 'lobby',
      createdAt:
        row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    }));

    return {
      storageMode: 'postgres',
      stats: {
        uniquePlayers: Number(vr?.unique_players ?? 0),
        totalVisits: Number(vr?.total_visits ?? 0),
        activeToday: Number(vr?.active_today ?? 0),
        activeThisWeek: Number(vr?.active_week ?? 0),
        matchesStarted: onlineMatchesStarted + localMatchesStarted,
        matchesFinished: onlineMatchesFinished + localMatchesFinished,
        onlineMatchesStarted,
        onlineMatchesFinished,
        localMatchesStarted,
        localMatchesFinished,
        matchesToday: Number(mr?.matches_today ?? 0),
      },
      dailyMatches: days.map((day) => dailyMap.get(day)!),
      sentimentCounts,
      feedback,
    };
  }
}

export function createTelemetryStore(databaseUrl?: string): TelemetryStore {
  const trimmed = databaseUrl?.trim();
  if (trimmed) {
    return new PostgresTelemetryStore(trimmed);
  }
  return new MemoryTelemetryStore();
}
