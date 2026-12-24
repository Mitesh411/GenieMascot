import type { GenieAnimationState } from '@shared/types';

/**
 * N-15 (PERF-02): frame budget for the particle canvas.
 * - Bursts (hearts, stars, magic) and "thinking" orbs run at up to 60 fps.
 * - Idle / breathing / speaking ambience is capped at 30 fps.
 * - Sleeping drifts at ~15 fps.
 * The loop does not run at all while paused, hidden, or with reduced motion.
 */
export function frameIntervalMs(animation: GenieAnimationState, burstActive: boolean): number {
  if (burstActive || animation === 'thinking' || animation === 'celebrate' || animation === 'magic_wand' || animation === 'heart' || animation === 'welcome') {
    return 1000 / 60;
  }
  if (animation === 'sleeping') return 1000 / 15;
  return 1000 / 30;
}

export function shouldRunParticles(paused: boolean, hidden: boolean, reducedMotion: boolean): boolean {
  return !paused && !hidden && !reducedMotion;
}

/** Glow sprites keyed by kind, colour and rounded size, drawn once with shadowBlur. */
export function spriteKey(kind: string, color: string, size: number): string {
  return `${kind}|${color}|${Math.max(1, Math.round(size))}`;
}
