import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ApiError,
  deleteAdminFeedback,
  fetchAdminOverview,
  type AdminOverviewResponse,
  type FeedbackCategory,
  type FeedbackItem,
  type FeedbackSentiment,
} from '../net/api.js';

interface AdminViewProps {
  onBack: () => void;
}

const ADMIN_KEY_STORAGE = 'generals.adminKey.v1';

const SENTIMENT_LABELS: Record<FeedbackSentiment, string> = {
  love: 'Love it',
  like: 'Like it',
  meh: 'Meh',
  hate: 'Hate it',
};

const CATEGORY_LABELS: Record<FeedbackCategory, string> = {
  upgrade: 'Upgrade idea',
  gameplay: 'Gameplay',
  bug: 'Bug report',
  general: 'General',
};

function readStoredAdminKey(): string {
  try {
    return sessionStorage.getItem(ADMIN_KEY_STORAGE) ?? '';
  } catch {
    return '';
  }
}

function saveStoredAdminKey(key: string): void {
  try {
    sessionStorage.setItem(ADMIN_KEY_STORAGE, key);
  } catch {
    // Ignore storage failures.
  }
}

function clearStoredAdminKey(): void {
  try {
    sessionStorage.removeItem(ADMIN_KEY_STORAGE);
  } catch {
    // Ignore storage failures.
  }
}

function csvCell(raw: string): string {
  // Prefix spreadsheet formula triggers so exported comments open safely in Excel/Sheets.
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

function downloadFeedbackCsv(items: FeedbackItem[]): void {
  const headers = ['id', 'created_at', 'sentiment', 'category', 'nickname', 'context_mode', 'comment'];
  const rows = items.map((item) =>
    [
      String(item.id),
      item.createdAt,
      item.sentiment,
      item.category,
      item.nickname || 'Anonymous',
      item.contextMode,
      item.comment,
    ]
      .map(csvCell)
      .join(','),
  );
  const csv = [headers.join(','), ...rows].join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'generals-feedback.csv';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function formatShortDay(isoDay: string): string {
  const parts = isoDay.split('-');
  if (parts.length !== 3) return isoDay;
  return `${parts[1]}/${parts[2]}`;
}

export function AdminView({ onBack }: AdminViewProps) {
  const [adminKey, setAdminKey] = useState<string>(readStoredAdminKey);
  const [keyInput, setKeyInput] = useState<string>(readStoredAdminKey);
  const [sentimentFilter, setSentimentFilter] = useState<FeedbackSentiment | 'all'>('all');
  const [data, setData] = useState<AdminOverviewResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(Boolean(readStoredAdminKey()));
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const loadDashboard = useCallback(
    async (key: string, filter: FeedbackSentiment | 'all') => {
      if (!key) return;
      setLoading(true);
      setErrorMsg('');
      try {
        const res = await fetchAdminOverview(key, filter === 'all' ? undefined : filter);
        setData(res);
        setAdminKey(key);
        saveStoredAdminKey(key);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          clearStoredAdminKey();
          setAdminKey('');
          setData(null);
        }
        setErrorMsg(err instanceof Error ? err.message : 'Failed to load dashboard.');
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (adminKey) {
      void loadDashboard(adminKey, sentimentFilter);
    }
  }, [adminKey, sentimentFilter, loadDashboard]);

  function handleSignIn(e: FormEvent) {
    e.preventDefault();
    const trimmed = keyInput.trim();
    if (!trimmed) {
      setErrorMsg('Enter your ADMIN_KEY to continue.');
      return;
    }
    void loadDashboard(trimmed, sentimentFilter);
  }

  function handleSignOut() {
    clearStoredAdminKey();
    setAdminKey('');
    setKeyInput('');
    setData(null);
    setErrorMsg('');
  }

  async function handleDelete(id: number) {
    if (confirmDeleteId !== id) {
      setConfirmDeleteId(id);
      return;
    }
    setDeletingId(id);
    setErrorMsg('');
    try {
      await deleteAdminFeedback(adminKey, id);
      setConfirmDeleteId(null);
      await loadDashboard(adminKey, sentimentFilter);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not delete feedback.');
    } finally {
      setDeletingId(null);
    }
  }

  const maxDailyTotal = useMemo(() => {
    if (!data) return 1;
    let max = 1;
    for (const point of data.dailyMatches) {
      const total = point.online + point.local;
      if (total > max) max = total;
    }
    return max;
  }, [data]);

  if (!data) {
    return (
      <div className="wrap admin-wrap">
        <div className="top-row">
          <p className="kicker">Private dashboard</p>
          <button type="button" className="link" onClick={onBack}>
            Back to game
          </button>
        </div>

        <section className="card admin-signin">
          <h1 className="h2">Generals Admin</h1>
          <p className="muted">
            Sign in with your server <code>ADMIN_KEY</code> to view player stats and feedback.
          </p>

          <form className="feedback-form" onSubmit={handleSignIn}>
            <label className="field-label" htmlFor="admin-key-input">
              Admin key
              <input
                id="admin-key-input"
                type="password"
                className="input"
                autoComplete="current-password"
                placeholder="Enter ADMIN_KEY"
                value={keyInput}
                onChange={(e) => setKeyInput(e.target.value)}
              />
            </label>

            {errorMsg && (
              <p className="note bad" role="alert">
                {errorMsg}
              </p>
            )}

            <button type="submit" className="btn primary wide" disabled={loading}>
              {loading ? 'Checking key...' : 'Unlock dashboard'}
            </button>
          </form>
        </section>
      </div>
    );
  }

  const { stats, sentimentCounts, dailyMatches, feedback, live, storageMode } = data;

  return (
    <div className="wrap admin-wrap">
      <div className="top-row admin-header">
        <div>
          <p className="kicker">Private analytics &amp; inbox</p>
          <h1 className="h2">Generals Admin</h1>
        </div>
        <div className="top-actions">
          <span className={`storage-pill ${storageMode === 'postgres' ? 'ok' : 'warn'}`}>
            {storageMode === 'postgres'
              ? 'PostgreSQL connected'
              : 'In-memory mode (resets on restart)'}
          </span>
        </div>
      </div>

      <div className="row admin-actions">
        <button
          type="button"
          className="btn"
          disabled={loading}
          onClick={() => void loadDashboard(adminKey, sentimentFilter)}
        >
          {loading ? 'Refreshing...' : 'Refresh'}
        </button>
        <button
          type="button"
          className="btn"
          disabled={feedback.length === 0}
          onClick={() => downloadFeedbackCsv(feedback)}
        >
          Export CSV
        </button>
        <button type="button" className="btn" onClick={handleSignOut}>
          Sign out
        </button>
        <button type="button" className="btn primary" onClick={onBack}>
          Back to game
        </button>
      </div>

      {errorMsg && (
        <p className="note bad" role="alert">
          {errorMsg}
        </p>
      )}

      <section className="kpi-grid" aria-label="Key metrics">
        <div className="card kpi-card">
          <span className="kpi-label">Online now</span>
          <strong className="kpi-val">{live.onlineNow}</strong>
          <span className="kpi-sub">
            {live.activeRooms} active {live.activeRooms === 1 ? 'room' : 'rooms'}
          </span>
        </div>
        <div className="card kpi-card">
          <span className="kpi-label">Unique players</span>
          <strong className="kpi-val">{stats.uniquePlayers}</strong>
          <span className="kpi-sub">
            {stats.activeToday} in 24h &middot; {stats.activeThisWeek} in 7d
          </span>
        </div>
        <div className="card kpi-card">
          <span className="kpi-label">Games played</span>
          <strong className="kpi-val">{stats.matchesStarted}</strong>
          <span className="kpi-sub">
            {stats.matchesFinished} finished &middot; {stats.matchesToday} today
          </span>
        </div>
        <div className="card kpi-card">
          <span className="kpi-label">Mode split</span>
          <strong className="kpi-val">{stats.onlineMatchesStarted} online</strong>
          <span className="kpi-sub">
            {stats.localMatchesStarted} pass-and-play &middot; {stats.totalVisits} visits
          </span>
        </div>
      </section>

      <section className="card" aria-label="Last 14 days activity">
        <div className="top-row">
          <h2 className="h3">Last 14 days (UTC)</h2>
          <span className="muted">Online + pass-and-play games started</span>
        </div>
        <div className="trend-chart">
          {dailyMatches.map((pt) => {
            const total = pt.online + pt.local;
            const heightPct = total === 0 ? 4 : Math.max(10, Math.round((total / maxDailyTotal) * 100));
            return (
              <div
                key={pt.day}
                className="trend-col"
                title={`${pt.day}: ${total} games (${pt.online} online, ${pt.local} local)`}
              >
                <span className="trend-val">{total > 0 ? total : ''}</span>
                <div className="trend-track">
                  <div
                    className={`trend-bar${total === 0 ? ' empty' : ''}`}
                    style={{ height: `${heightPct}%` }}
                  />
                </div>
                <span className="trend-day">{formatShortDay(pt.day)}</span>
              </div>
            );
          })}
        </div>
      </section>

      <section className="card" aria-label="Feedback inbox">
        <div className="top-row">
          <h2 className="h3">Player feedback ({sentimentCounts.total})</h2>
        </div>

        <div className="sentiment-pills" role="group" aria-label="Filter feedback by rating">
          <button
            type="button"
            className={`emote-btn${sentimentFilter === 'all' ? ' active' : ''}`}
            onClick={() => setSentimentFilter('all')}
          >
            All ({sentimentCounts.total})
          </button>
          {(['love', 'like', 'meh', 'hate'] as const).map((s) => {
            const count = sentimentCounts[s];
            const pct =
              sentimentCounts.total > 0 ? Math.round((count / sentimentCounts.total) * 100) : 0;
            return (
              <button
                key={s}
                type="button"
                className={`emote-btn${sentimentFilter === s ? ' active' : ''}`}
                onClick={() => setSentimentFilter(s)}
              >
                {SENTIMENT_LABELS[s]} ({count}
                {sentimentCounts.total > 0 ? ` · ${pct}%` : ''})
              </button>
            );
          })}
        </div>

        {feedback.length === 0 ? (
          <p className="muted">No feedback matches this filter yet.</p>
        ) : (
          <ul className="feedback-list">
            {feedback.map((item) => (
              <li key={item.id} className="feedback-item">
                <div className="feedback-meta">
                  <span className={`sentiment-badge s-${item.sentiment}`}>
                    {SENTIMENT_LABELS[item.sentiment]}
                  </span>
                  <span className="cat-badge">{CATEGORY_LABELS[item.category]}</span>
                  <span className="feedback-author">{item.nickname || 'Anonymous'}</span>
                  <span className="muted">
                    {item.contextMode} &middot; {new Date(item.createdAt).toLocaleString()}
                  </span>
                </div>
                <p className={`feedback-body${item.comment ? '' : ' muted'}`}>
                  {item.comment || 'No written comment'}
                </p>
                <div className="feedback-item-actions">
                  {confirmDeleteId === item.id ? (
                    <>
                      <button
                        type="button"
                        className="link bad-link"
                        disabled={deletingId === item.id}
                        onClick={() => void handleDelete(item.id)}
                      >
                        {deletingId === item.id ? 'Deleting...' : 'Confirm delete'}
                      </button>
                      <button
                        type="button"
                        className="link"
                        disabled={deletingId === item.id}
                        onClick={() => setConfirmDeleteId(null)}
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="link"
                      onClick={() => setConfirmDeleteId(item.id)}
                    >
                      Delete
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
