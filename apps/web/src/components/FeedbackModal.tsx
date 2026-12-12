import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  submitFeedback,
  type ContextMode,
  type FeedbackCategory,
  type FeedbackSentiment,
} from '../net/api.js';

interface FeedbackModalProps {
  open: boolean;
  initialSentiment?: FeedbackSentiment | null;
  defaultNickname?: string;
  contextMode: ContextMode;
  onClose: () => void;
}

const SENTIMENT_OPTIONS: ReadonlyArray<{ id: FeedbackSentiment; label: string }> = [
  { id: 'love', label: 'Love it' },
  { id: 'like', label: 'Like it' },
  { id: 'meh', label: 'Meh' },
  { id: 'hate', label: 'Hate it' },
];

const CATEGORY_OPTIONS: ReadonlyArray<{ id: FeedbackCategory; label: string }> = [
  { id: 'upgrade', label: 'Upgrade idea' },
  { id: 'gameplay', label: 'Gameplay' },
  { id: 'bug', label: 'Bug report' },
  { id: 'general', label: 'General' },
];

export function FeedbackModal({
  open,
  initialSentiment = null,
  defaultNickname = '',
  contextMode,
  onClose,
}: FeedbackModalProps) {
  const [sentiment, setSentiment] = useState<FeedbackSentiment | null>(initialSentiment);
  const [category, setCategory] = useState<FeedbackCategory>('upgrade');
  const [comment, setComment] = useState<string>('');
  const [nickname, setNickname] = useState<string>(defaultNickname);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [submitted, setSubmitted] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  const closeRef = useRef<HTMLButtonElement>(null);

  // Reset form state cleanly whenever the modal opens.
  useEffect(() => {
    if (!open) return;
    setSentiment(initialSentiment ?? null);
    setCategory('upgrade');
    setComment('');
    setNickname(defaultNickname);
    setSubmitting(false);
    setSubmitted(false);
    setErrorMsg('');
  }, [open, initialSentiment, defaultNickname]);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!sentiment) {
      setErrorMsg('Please select how you feel about the game.');
      return;
    }

    setSubmitting(true);
    setErrorMsg('');
    try {
      await submitFeedback({
        sentiment,
        category,
        comment,
        nickname,
        contextMode,
      });
      setSubmitted(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not submit feedback.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="modal"
      role="dialog"
      aria-modal="true"
      aria-label="Send feedback"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sheet">
        <div className="sheet-head">
          <h2 className="h2">Feedback &amp; upgrades</h2>
          <button ref={closeRef} type="button" className="link" onClick={onClose}>
            Close
          </button>
        </div>

        {submitted ? (
          <div className="feedback-done">
            <p className="note ok" role="status">
              Thanks for your feedback! Your thoughts help shape the next upgrade for Generals.
            </p>
            <button type="button" className="btn primary wide" onClick={onClose}>
              Back to game
            </button>
          </div>
        ) : (
          <form className="feedback-form" onSubmit={(e) => void handleSubmit(e)}>
            <div className="field-label">
              How do you like the game?
              <div className="reaction-grid" role="group" aria-label="Game rating">
                {SENTIMENT_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={sentiment === opt.id}
                    className={`reaction-btn s-${opt.id}${sentiment === opt.id ? ' active' : ''}`}
                    onClick={() => {
                      setSentiment(opt.id);
                      setErrorMsg('');
                    }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="field-label">
              Topic
              <div className="seg" role="group" aria-label="Feedback category">
                {CATEGORY_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={category === opt.id}
                    className={`seg-btn${category === opt.id ? ' active' : ''}`}
                    onClick={() => setCategory(opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <label className="field-label" htmlFor="feedback-comment">
              Comments or upgrade ideas (optional)
              <textarea
                id="feedback-comment"
                className="input textarea"
                rows={4}
                maxLength={1000}
                placeholder="Tell us what you liked, disliked, or what features you want next..."
                value={comment}
                onChange={(e) => setComment(e.target.value)}
              />
              <span className="char-count">{comment.length} / 1000</span>
            </label>

            <label className="field-label" htmlFor="feedback-nickname">
              Your name (optional)
              <input
                id="feedback-nickname"
                type="text"
                className="input"
                maxLength={30}
                placeholder="Anonymous"
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
              />
            </label>

            {errorMsg && (
              <p className="note bad" role="alert">
                {errorMsg}
              </p>
            )}

            <div className="row">
              <button type="button" className="btn" onClick={onClose} disabled={submitting}>
                Cancel
              </button>
              <button
                type="submit"
                className="btn primary"
                disabled={submitting || !sentiment}
              >
                {submitting ? 'Sending...' : 'Send feedback'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
