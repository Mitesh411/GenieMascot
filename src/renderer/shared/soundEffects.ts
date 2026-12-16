export type GenieSoundType =
  | 'chime'
  | 'heart'
  | 'notify'
  | 'celebrate'
  | 'sleep'
  | 'wake'
  | 'goodbye';

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  try {
    if (!audioCtx) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;
      audioCtx = new Ctx();
    }
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume();
    }
    return audioCtx;
  } catch {
    return null;
  }
}

function playTone(
  ctx: AudioContext,
  freq: number,
  startOffset: number,
  duration: number,
  volume = 0.06,
  type: OscillatorType = 'sine'
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, ctx.currentTime + startOffset);

  gain.gain.setValueAtTime(0.0001, ctx.currentTime + startOffset);
  gain.gain.exponentialRampToValueAtTime(volume, ctx.currentTime + startOffset + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + startOffset + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(ctx.currentTime + startOffset);
  osc.stop(ctx.currentTime + startOffset + duration + 0.02);
}

export function playGenieSound(sound: GenieSoundType, enabled: boolean): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  switch (sound) {
    case 'chime':
      playTone(ctx, 587.33, 0, 0.24, 0.05, 'sine');
      playTone(ctx, 880.0, 0.08, 0.3, 0.045, 'triangle');
      playTone(ctx, 1174.66, 0.16, 0.38, 0.04, 'sine');
      break;
    case 'heart':
      playTone(ctx, 523.25, 0, 0.2, 0.05, 'sine');
      playTone(ctx, 659.25, 0.08, 0.22, 0.05, 'sine');
      playTone(ctx, 783.99, 0.16, 0.32, 0.05, 'triangle');
      break;
    case 'notify':
      playTone(ctx, 698.46, 0, 0.18, 0.055, 'triangle');
      playTone(ctx, 932.33, 0.12, 0.28, 0.05, 'sine');
      break;
    case 'celebrate':
      [523.25, 659.25, 783.99, 1046.5, 1318.51].forEach((f, idx) =>
        playTone(ctx, f, idx * 0.07, 0.3, 0.045, 'triangle')
      );
      break;
    case 'sleep':
      playTone(ctx, 440, 0, 0.32, 0.03, 'sine');
      playTone(ctx, 349.23, 0.18, 0.42, 0.025, 'sine');
      break;
    case 'wake':
      playTone(ctx, 440, 0, 0.18, 0.04, 'sine');
      playTone(ctx, 587.33, 0.09, 0.22, 0.045, 'sine');
      playTone(ctx, 880, 0.18, 0.28, 0.045, 'triangle');
      break;
    case 'goodbye':
      playTone(ctx, 880, 0, 0.22, 0.045, 'sine');
      playTone(ctx, 659.25, 0.12, 0.25, 0.04, 'sine');
      playTone(ctx, 523.25, 0.24, 0.38, 0.035, 'triangle');
      break;
  }
}
