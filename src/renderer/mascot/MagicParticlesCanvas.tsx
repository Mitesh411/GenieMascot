import React, { useEffect, useRef } from 'react';
import type { GenieAnimationState, GenieAppearance } from '@shared/types';
import { frameIntervalMs, shouldRunParticles, spriteKey } from './particleScheduler';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  maxAlpha: number;
  life: number;
  maxLife: number;
  kind: 'sparkle' | 'heart' | 'star' | 'zzz' | 'orb';
  color: string;
  rotation: number;
  vRot: number;
}

const PALETTE_COLORS: Record<GenieAppearance, string[]> = {
  celestial_sapphire: ['#38bdf8', '#22d3ee', '#a855f7', '#fbbf24', '#e0f2fe'],
  astral_amethyst: ['#c084fc', '#e879f9', '#818cf8', '#fbbf24', '#fae8ff'],
  aurora_emerald: ['#34d399', '#2dd4bf', '#38bdf8', '#fde047', '#d1fae5'],
  solaris_gold: ['#fbbf24', '#f59e0b', '#818cf8', '#38bdf8', '#fef3c7'],
};

interface Props {
  width: number;
  height: number;
  animation: GenieAnimationState;
  appearance: GenieAppearance;
  speed: number;
  paused: boolean;
  /** N-15: window hidden / minimised (document.visibilityState). */
  hidden?: boolean;
  /** N-13: no particle motion at all. */
  reducedMotion?: boolean;
}

const MAX_SPRITES = 160;

export const MagicParticlesCanvas: React.FC<Props> = ({
  width,
  height,
  animation,
  appearance,
  speed,
  paused,
  hidden = false,
  reducedMotion = false,
}) => {
  const spritesRef = useRef(new Map<string, HTMLCanvasElement>());
  const burstUntilRef = useRef(0);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const particlesRef = useRef<Particle[]>([]);
  const animRef = useRef(animation);
  const appearanceRef = useRef(appearance);
  const speedRef = useRef(speed);
  const pausedRef = useRef(paused);

  useEffect(() => {
    animRef.current = animation;
    if (animation === 'heart' || animation === 'celebrate' || animation === 'welcome' || animation === 'magic_wand') {
      burstUntilRef.current = performance.now() + 2500;
    }
    // Burst particles immediately on special reactions
    const colors = PALETTE_COLORS[appearanceRef.current];
    const cx = width * 0.5;
    const cy = height * 0.52;

    if (animation === 'heart') {
      for (let i = 0; i < 8; i++) {
        particlesRef.current.push({
          x: cx + (Math.random() - 0.5) * 70,
          y: cy - 10 + (Math.random() - 0.5) * 30,
          vx: (Math.random() - 0.5) * 0.8,
          vy: -(0.9 + Math.random() * 1.1),
          size: 13 + Math.random() * 9,
          alpha: 0,
          maxAlpha: 0.96,
          life: 0,
          maxLife: 85 + Math.random() * 45,
          kind: 'heart',
          color: i % 2 === 0 ? '#fb7185' : '#f43f5e',
          rotation: (Math.random() - 0.5) * 0.35,
          vRot: (Math.random() - 0.5) * 0.015,
        });
      }
    } else if (animation === 'celebrate' || animation === 'welcome') {
      for (let i = 0; i < 18; i++) {
        const angle = (Math.PI * 2 * i) / 18 + Math.random() * 0.3;
        const mag = 1.1 + Math.random() * 2.0;
        particlesRef.current.push({
          x: cx,
          y: cy - 10,
          vx: Math.cos(angle) * mag,
          vy: Math.sin(angle) * mag - 0.8,
          size: 5 + Math.random() * 5,
          alpha: 1,
          maxAlpha: 1,
          life: 0,
          maxLife: 70 + Math.random() * 40,
          kind: 'star',
          color: colors[i % colors.length],
          rotation: Math.random() * Math.PI,
          vRot: (Math.random() - 0.5) * 0.12,
        });
      }
    } else if (animation === 'magic_wand') {
      for (let i = 0; i < 14; i++) {
        particlesRef.current.push({
          x: cx + 32 + (Math.random() - 0.5) * 35,
          y: cy - 22 + (Math.random() - 0.5) * 35,
          vx: (Math.random() - 0.3) * 1.4,
          vy: -(0.6 + Math.random() * 1.2),
          size: 4 + Math.random() * 5,
          alpha: 0.95,
          maxAlpha: 1,
          life: 0,
          maxLife: 55 + Math.random() * 35,
          kind: 'star',
          color: i % 2 === 0 ? '#fbbf24' : '#22d3ee',
          rotation: 0,
          vRot: 0.08,
        });
      }
    }
  }, [animation, width, height]);

  useEffect(() => {
    appearanceRef.current = appearance;
  }, [appearance]);

  useEffect(() => {
    speedRef.current = speed;
  }, [speed]);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  const running = shouldRunParticles(paused, hidden, reducedMotion);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (!running) {
      // N-15: no RAF loop at all while paused, hidden or reduced-motion. Clear stale frames.
      ctx.clearRect(0, 0, width, height);
      particlesRef.current = [];
      return;
    }

    let rafId = 0;
    let frameCount = 0;
    let lastFrame = 0;

    const drawStarPath = (c: CanvasRenderingContext2D, cx: number, cy: number, r: number) => {
      c.beginPath();
      for (let i = 0; i < 4; i++) {
        const angle = (i * Math.PI) / 2;
        c.lineTo(cx + Math.cos(angle) * r, cy + Math.sin(angle) * r);
        c.lineTo(cx + Math.cos(angle + Math.PI / 4) * (r * 0.32), cy + Math.sin(angle + Math.PI / 4) * (r * 0.32));
      }
      c.closePath();
      c.fill();
    };

    /** N-15: render each glowing shape once into an offscreen canvas instead of shadowBlur per frame. */
    const getSprite = (kind: Particle['kind'] | 'orb', color: string, size: number): HTMLCanvasElement => {
      const key = spriteKey(kind, color, size);
      const cache = spritesRef.current;
      const hit = cache.get(key);
      if (hit) return hit;
      const r = Math.max(1, Math.round(size));
      const blur = kind === 'sparkle' ? 6 : kind === 'orb' ? 10 : 8;
      const dim = Math.ceil((r + blur) * 2 * dpr) + 2;
      const off = document.createElement('canvas');
      off.width = dim;
      off.height = dim;
      const o = off.getContext('2d');
      if (o) {
        o.scale(dpr, dpr);
        const c = dim / dpr / 2;
        o.shadowColor = kind === 'heart' ? '#fb7185' : kind === 'zzz' ? '#38bdf8' : kind === 'orb' ? '#22d3ee' : color;
        o.shadowBlur = blur;
        o.fillStyle = color;
        if (kind === 'heart') {
          o.font = `${r}px "Segoe UI Emoji", sans-serif`;
          o.textAlign = 'center';
          o.textBaseline = 'middle';
          o.fillText('❤️', c, c);
        } else if (kind === 'zzz') {
          o.font = `700 ${r}px "Segoe UI", sans-serif`;
          o.textAlign = 'center';
          o.textBaseline = 'middle';
          o.fillText('Z', c, c);
        } else if (kind === 'star') {
          drawStarPath(o, c, c, r);
        } else {
          o.beginPath();
          o.arc(c, c, kind === 'orb' ? r : r * 0.55, 0, Math.PI * 2);
          o.fill();
        }
      }
      if (cache.size >= MAX_SPRITES) cache.clear();
      cache.set(key, off);
      return off;
    };

    const drawSprite = (sprite: HTMLCanvasElement, x: number, y: number, rotation: number, alpha: number) => {
      const w = sprite.width / dpr;
      const h = sprite.height / dpr;
      ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
      if (rotation) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rotation);
        ctx.drawImage(sprite, -w / 2, -h / 2, w, h);
        ctx.restore();
      } else {
        ctx.drawImage(sprite, x - w / 2, y - h / 2, w, h);
      }
    };

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      const burst = now < burstUntilRef.current || particlesRef.current.some((p) => p.kind === 'heart');
      const interval = frameIntervalMs(animRef.current, burst);
      if (lastFrame && now - lastFrame < interval - 1) return;
      // Scale motion by elapsed time so the look is the same at 15, 30 or 60 fps.
      const step = lastFrame ? Math.min(4, (now - lastFrame) / (1000 / 60)) : 1;
      lastFrame = now;
      frameCount++;

      ctx.clearRect(0, 0, width, height);
      const colors = PALETTE_COLORS[appearanceRef.current];
      const sp = speedRef.current * step;
      const sleeping = animRef.current === 'sleeping';

      // Ambient spawning (spawn cadence measured in 60 fps-equivalent frames)
      const maxAmbient = sleeping ? 7 : 18;
      const spawnEvery = sleeping ? 28 : 9;
      if (particlesRef.current.length < maxAmbient && Math.random() < step / spawnEvery) {
        if (sleeping) {
          particlesRef.current.push({
            x: width * 0.56 + (Math.random() - 0.5) * 16,
            y: height * 0.34,
            vx: 0.25 + Math.random() * 0.2,
            vy: -(0.35 + Math.random() * 0.25),
            size: 11 + Math.random() * 5,
            alpha: 0,
            maxAlpha: 0.85,
            life: 0,
            maxLife: 110,
            kind: 'zzz',
            color: '#93c5fd',
            rotation: -0.1,
            vRot: 0.004,
          });
        } else {
          particlesRef.current.push({
            x: width * 0.5 + (Math.random() - 0.5) * (width * 0.58),
            y: height * 0.72 + (Math.random() - 0.5) * 40,
            vx: (Math.random() - 0.5) * 0.35,
            vy: -(0.35 + Math.random() * 0.65),
            size: 2.2 + Math.random() * 3.6,
            alpha: 0,
            maxAlpha: 0.75 + Math.random() * 0.2,
            life: 0,
            maxLife: 80 + Math.random() * 65,
            kind: Math.random() > 0.4 ? 'sparkle' : 'star',
            color: colors[Math.floor(Math.random() * colors.length)],
            rotation: Math.random() * Math.PI,
            vRot: (Math.random() - 0.5) * 0.04,
          });
        }
      }

      // Thinking orbiting glowing orbs
      if (animRef.current === 'thinking') {
        const t = (now / 1000) * 3 * speedRef.current;
        for (let i = 0; i < 3; i++) {
          const ang = t + (i * Math.PI * 2) / 3;
          const ox = width * 0.5 + Math.cos(ang) * 58;
          const oy = height * 0.3 + Math.sin(ang) * 18;
          drawSprite(getSprite('orb', i === 0 ? '#fbbf24' : '#38bdf8', 3.8), ox, oy, 0, 0.85);
        }
      }

      // Update & render particles
      const alive: Particle[] = [];
      for (const p of particlesRef.current) {
        p.life += sp;
        if (p.life >= p.maxLife) continue;
        p.x += p.vx * sp;
        p.y += p.vy * sp;
        p.rotation += p.vRot * sp;

        const progress = p.life / p.maxLife;
        p.alpha =
          progress < 0.2 ? (progress / 0.2) * p.maxAlpha : (1 - (progress - 0.2) / 0.8) * p.maxAlpha;

        drawSprite(getSprite(p.kind, p.color, p.size), p.x, p.y, p.kind === 'sparkle' ? 0 : p.rotation, p.alpha);
        alive.push(p);
      }
      ctx.globalAlpha = 1;
      particlesRef.current = alive;
      void frameCount;
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [width, height, running]);

  return (
    <canvas
      ref={canvasRef}
      style={{ width, height }}
      className="pointer-events-none absolute inset-0 z-20"
    />
  );
};
