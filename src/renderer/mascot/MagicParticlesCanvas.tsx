import React, { useEffect, useRef } from 'react';
import type { GenieAnimationState, GenieAppearance } from '@shared/types';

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
}

export const MagicParticlesCanvas: React.FC<Props> = ({
  width,
  height,
  animation,
  appearance,
  speed,
  paused,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const particlesRef = useRef<Particle[]>([]);
  const animRef = useRef(animation);
  const appearanceRef = useRef(appearance);
  const speedRef = useRef(speed);
  const pausedRef = useRef(paused);

  useEffect(() => {
    animRef.current = animation;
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

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.scale(dpr, dpr);

    let rafId = 0;
    let frameCount = 0;

    const drawStar = (c: CanvasRenderingContext2D, r: number) => {
      c.beginPath();
      for (let i = 0; i < 4; i++) {
        const angle = (i * Math.PI) / 2;
        c.lineTo(Math.cos(angle) * r, Math.sin(angle) * r);
        c.lineTo(Math.cos(angle + Math.PI / 4) * (r * 0.32), Math.sin(angle + Math.PI / 4) * (r * 0.32));
      }
      c.closePath();
      c.fill();
    };

    const tick = () => {
      rafId = requestAnimationFrame(tick);
      if (pausedRef.current) return;

      frameCount++;
      // Keep CPU ultra-light when sleeping (render every 3rd frame)
      if (animRef.current === 'sleeping' && frameCount % 3 !== 0) return;

      ctx.clearRect(0, 0, width, height);
      const colors = PALETTE_COLORS[appearanceRef.current];
      const sp = speedRef.current;

      // Ambient spawning
      const maxAmbient = animRef.current === 'sleeping' ? 7 : 18;
      if (particlesRef.current.length < maxAmbient && frameCount % (animRef.current === 'sleeping' ? 28 : 9) === 0) {
        if (animRef.current === 'sleeping') {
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
        const t = frameCount * 0.05 * sp;
        for (let i = 0; i < 3; i++) {
          const ang = t + (i * Math.PI * 2) / 3;
          const ox = width * 0.5 + Math.cos(ang) * 58;
          const oy = height * 0.3 + Math.sin(ang) * 18;
          ctx.save();
          ctx.globalAlpha = 0.85;
          ctx.shadowColor = '#22d3ee';
          ctx.shadowBlur = 10;
          ctx.fillStyle = i === 0 ? '#fbbf24' : '#38bdf8';
          ctx.beginPath();
          ctx.arc(ox, oy, 3.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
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
          progress < 0.2
            ? (progress / 0.2) * p.maxAlpha
            : (1 - (progress - 0.2) / 0.8) * p.maxAlpha;

        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.globalAlpha = Math.max(0, Math.min(1, p.alpha));

        if (p.kind === 'heart') {
          ctx.font = `${Math.round(p.size)}px "Segoe UI Emoji", sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.shadowColor = '#fb7185';
          ctx.shadowBlur = 10;
          ctx.fillText('❤️', 0, 0);
        } else if (p.kind === 'zzz') {
          ctx.font = `700 ${Math.round(p.size)}px "Segoe UI", sans-serif`;
          ctx.fillStyle = p.color;
          ctx.shadowColor = '#38bdf8';
          ctx.shadowBlur = 8;
          ctx.fillText('Z', 0, 0);
        } else if (p.kind === 'star') {
          ctx.fillStyle = p.color;
          ctx.shadowColor = p.color;
          ctx.shadowBlur = 8;
          drawStar(ctx, p.size);
        } else {
          ctx.fillStyle = p.color;
          ctx.shadowColor = p.color;
          ctx.shadowBlur = 6;
          ctx.beginPath();
          ctx.arc(0, 0, p.size * 0.55, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.restore();
        alive.push(p);
      }
      particlesRef.current = alive;
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [width, height]);

  return (
    <canvas
      ref={canvasRef}
      style={{ width, height }}
      className="pointer-events-none absolute inset-0 z-20"
    />
  );
};
