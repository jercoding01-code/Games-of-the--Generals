export type SoundEffect =
  | 'step'
  | 'win'
  | 'defend'
  | 'loss'
  | 'tie'
  | 'victory'
  | 'defeat';

let audioCtx: AudioContext | null = null;

function getContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!audioCtx) {
    audioCtx = new Ctor();
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function tone(
  ctx: AudioContext,
  freq: number,
  startOffset: number,
  duration: number,
  type: OscillatorType,
  peakGain: number,
  endFreq?: number,
): void {
  const start = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  if (endFreq !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), start + duration);
  }
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.linearRampToValueAtTime(peakGain, start + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(start);
  osc.stop(start + duration + 0.02);
}

/** Synthesize short, crisp board & clash sound effects using Web Audio API. */
export function playSound(effect: SoundEffect, enabled: boolean): void {
  if (!enabled) return;
  try {
    const ctx = getContext();
    if (!ctx) return;

    switch (effect) {
      case 'step':
        tone(ctx, 260, 0, 0.06, 'triangle', 0.09, 170);
        break;
      case 'win':
        tone(ctx, 320, 0, 0.08, 'triangle', 0.11, 210);
        tone(ctx, 523.25, 0.06, 0.12, 'triangle', 0.13);
        tone(ctx, 659.25, 0.14, 0.16, 'triangle', 0.14);
        break;
      case 'defend':
        tone(ctx, 290, 0, 0.07, 'square', 0.05, 190);
        tone(ctx, 440, 0.05, 0.14, 'triangle', 0.12);
        tone(ctx, 587.33, 0.12, 0.15, 'triangle', 0.11);
        break;
      case 'loss':
        tone(ctx, 260, 0, 0.09, 'sawtooth', 0.08, 120);
        tone(ctx, 165, 0.08, 0.2, 'triangle', 0.14, 92);
        break;
      case 'tie':
        tone(ctx, 415, 0, 0.1, 'triangle', 0.11, 310);
        tone(ctx, 392, 0.08, 0.16, 'triangle', 0.1, 240);
        break;
      case 'victory':
        tone(ctx, 523.25, 0, 0.11, 'triangle', 0.14);
        tone(ctx, 659.25, 0.1, 0.11, 'triangle', 0.14);
        tone(ctx, 783.99, 0.2, 0.12, 'triangle', 0.15);
        tone(ctx, 1046.5, 0.31, 0.26, 'triangle', 0.16);
        break;
      case 'defeat':
        tone(ctx, 349.23, 0, 0.13, 'triangle', 0.12);
        tone(ctx, 293.66, 0.13, 0.14, 'triangle', 0.12);
        tone(ctx, 220, 0.27, 0.24, 'triangle', 0.13, 180);
        break;
    }
  } catch {
    // Never break gameplay if audio is blocked by browser policies.
  }
}
