import React from 'react';
import { motion } from 'framer-motion';
import type { GenieAnimationState, GenieAppearance } from '@shared/types';

export type MicroExpression = 'normal' | 'curious' | 'wink' | 'grin';

interface Palette {
  skinHighlight: string;
  skinMid: string;
  skinDeep: string;
  tailTop: string;
  tailMid: string;
  tailBottom: string;
  turbanLight: string;
  turbanDark: string;
  vestLight: string;
  vestDark: string;
  gemCore: string;
  gemGlow: string;
  auraColor: string;
  goldBright: string;
  goldMid: string;
  goldDeep: string;
}

const PALETTES: Record<GenieAppearance, Palette> = {
  celestial_sapphire: {
    skinHighlight: '#7dd3fc',
    skinMid: '#2563eb',
    skinDeep: '#1e1b4b',
    tailTop: '#38bdf8',
    tailMid: '#7c3aed',
    tailBottom: '#22d3ee',
    turbanLight: '#4f46e5',
    turbanDark: '#1e1b4b',
    vestLight: '#312e81',
    vestDark: '#0f172a',
    gemCore: '#22d3ee',
    gemGlow: '#38bdf8',
    auraColor: 'rgba(56, 189, 248, 0.42)',
    goldBright: '#fef08a',
    goldMid: '#fbbf24',
    goldDeep: '#b45309',
  },
  astral_amethyst: {
    skinHighlight: '#f0abfc',
    skinMid: '#9333ea',
    skinDeep: '#3b0764',
    tailTop: '#e879f9',
    tailMid: '#6366f1',
    tailBottom: '#38bdf8',
    turbanLight: '#7e22ce',
    turbanDark: '#2e1065',
    vestLight: '#4c1d95',
    vestDark: '#1e1b4b',
    gemCore: '#f472b6',
    gemGlow: '#e879f9',
    auraColor: 'rgba(192, 132, 252, 0.45)',
    goldBright: '#fef08a',
    goldMid: '#fbbf24',
    goldDeep: '#b45309',
  },
  aurora_emerald: {
    skinHighlight: '#99f6e4',
    skinMid: '#0d9488',
    skinDeep: '#134e4a',
    tailTop: '#2dd4bf',
    tailMid: '#0284c7',
    tailBottom: '#34d399',
    turbanLight: '#0f766e',
    turbanDark: '#042f2e',
    vestLight: '#115e59',
    vestDark: '#064e3b',
    gemCore: '#6ee7b7',
    gemGlow: '#2dd4bf',
    auraColor: 'rgba(45, 212, 191, 0.42)',
    goldBright: '#fef08a',
    goldMid: '#fbbf24',
    goldDeep: '#b45309',
  },
  solaris_gold: {
    skinHighlight: '#93c5fd',
    skinMid: '#3730a3',
    skinDeep: '#1e1b4b',
    tailTop: '#fbbf24',
    tailMid: '#6366f1',
    tailBottom: '#38bdf8',
    turbanLight: '#d97706',
    turbanDark: '#78350f',
    vestLight: '#312e81',
    vestDark: '#1e1b4b',
    gemCore: '#fde047',
    gemGlow: '#fbbf24',
    auraColor: 'rgba(251, 191, 36, 0.42)',
    goldBright: '#fef9c3',
    goldMid: '#f59e0b',
    goldDeep: '#92400e',
  },
};

interface GenieCharacterProps {
  animation: GenieAnimationState;
  appearance: GenieAppearance;
  gaze: { x: number; y: number }; // -1 to 1
  blinking: boolean;
  microExpression: MicroExpression;
  speed: number;
  paused: boolean;
  isHovered: boolean;
  /** N-06: 0–1 mouth opening while a streamed reply arrives ('speaking'). */
  speechLevel?: number;
  /** N-13: keep poses but drop looping motion. */
  reducedMotion?: boolean;
}

export const GenieCharacter: React.FC<GenieCharacterProps> = ({
  animation,
  appearance,
  gaze,
  blinking,
  microExpression,
  speed,
  paused: pausedProp,
  isHovered,
  speechLevel = 0,
  reducedMotion = false,
}) => {
  const p = PALETTES[appearance];
  // N-13 / N-15: looping motion stops when paused or when the user prefers reduced motion.
  const paused = pausedProp || reducedMotion;
  const dur = (base: number) => (paused ? 0 : Math.max(0.15, base / speed));
  const isSpeaking = animation === 'speaking';

  const isSleeping = animation === 'sleeping';
  const isLaughing = animation === 'laugh';
  const isThinking = animation === 'thinking';
  const isWaving = animation === 'wave' || animation === 'welcome' || animation === 'goodbye';
  const isMagicWand = animation === 'magic_wand';
  const isCelebrating = animation === 'celebrate';
  const isHeart = animation === 'heart';
  const isNotifying = animation === 'notify';

  const pupilX = isSleeping ? 0 : gaze.x * 4.5;
  const pupilY = isSleeping ? 2 : isThinking ? -3.2 : gaze.y * 3.5;

  // Body floating motion variants
  const getBodyAnimate = () => {
    if (paused) return { y: 0, rotate: 0, scale: 1, opacity: 1 };
    switch (animation) {
      case 'welcome':
        return { y: [24, -10, 0], scale: [0.35, 1.08, 1], opacity: [0, 1, 1], rotate: [0, -4, 0] };
      case 'goodbye':
        return { y: [0, -14, 24], scale: [1, 1.04, 0.35], opacity: [1, 0.9, 0], rotate: [0, 6, -8] };
      case 'sleeping':
        return { y: [2, 8, 2], rotate: [-1.5, 1.5, -1.5], scale: [0.98, 1.0, 0.98], opacity: 0.94 };
      case 'waking':
        return { y: [6, -12, 0], scale: [0.96, 1.08, 1], rotate: [-4, 4, 0], opacity: 1 };
      case 'breathing':
        return { y: [0, -11, 0], scale: [1, 1.035, 1], rotate: [-1.2, 1.2, -1.2], opacity: 1 };
      case 'laugh':
        return { y: [0, -9, -2, -10, 0], rotate: [-3, 3, -3, 3, 0], scale: [1, 1.05, 0.99, 1.05, 1], opacity: 1 };
      case 'celebrate':
        return { y: [0, -18, -3, -15, 0], rotate: [0, -8, 8, -5, 0], scale: [1, 1.08, 1, 1.06, 1], opacity: 1 };
      case 'notify':
        return { y: [0, -12, -4, -10, 0], rotate: [0, -4, 4, 0], scale: [1, 1.05, 1], opacity: 1 };
      case 'heart':
        return { y: [0, -10, 0], scale: [1, 1.06, 1], rotate: [-2, 2, 0], opacity: 1 };
      default:
        return { y: [0, -8, 0], rotate: [gaze.x * 2.5], scale: isHovered ? 1.03 : 1, opacity: 1 };
    }
  };

  const getBodyTransition = () => {
    if (paused) return { duration: 0.2 };
    if (animation === 'welcome' || animation === 'goodbye' || animation === 'waking') {
      return { duration: dur(0.95), ease: 'easeOut' as const };
    }
    if (animation === 'laugh' || animation === 'celebrate' || animation === 'notify') {
      return { duration: dur(0.85), repeat: Infinity, ease: 'easeInOut' as const };
    }
    if (animation === 'sleeping') {
      return { duration: dur(4.2), repeat: Infinity, ease: 'easeInOut' as const };
    }
    if (animation === 'breathing') {
      return { duration: dur(3.6), repeat: Infinity, ease: 'easeInOut' as const };
    }
    return { duration: dur(2.8), repeat: Infinity, ease: 'easeInOut' as const };
  };

  // Mouth path based on emotion
  const renderMouth = () => {
    if (isSpeaking) {
      // Mouth opens with the streamed-token pulse; a closed smile between bursts.
      const open = Math.max(0, Math.min(1, speechLevel));
      const ry = 1.2 + open * 6.5;
      return (
        <ellipse
          cx="110"
          cy={111 + open * 1.5}
          rx={6 + open * 2.5}
          ry={ry}
          fill="#1e1b4b"
          stroke="#e0f2fe"
          strokeWidth="1.6"
          style={{ transition: 'ry 90ms linear, rx 90ms linear, cy 90ms linear' }}
        />
      );
    }
    if (isSleeping) {
      return (
        <path
          d="M 103 112 Q 110 116 117 112"
          fill="none"
          stroke="#e0f2fe"
          strokeWidth="2.4"
          strokeLinecap="round"
          opacity="0.85"
        />
      );
    }
    if (isLaughing || isCelebrating) {
      return (
        <g>
          <path
            d="M 96 108 Q 110 125 124 108 Q 110 112 96 108 Z"
            fill="#1e1b4b"
            stroke="#fef08a"
            strokeWidth="1.5"
          />
          <path d="M 101 111 Q 110 115 119 111" fill="none" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" />
        </g>
      );
    }
    if (isThinking) {
      return (
        <path
          d="M 102 113 Q 110 110 118 113"
          fill="none"
          stroke="#e0f2fe"
          strokeWidth="2.6"
          strokeLinecap="round"
        />
      );
    }
    if (isNotifying) {
      return (
        <ellipse
          cx="110"
          cy="112"
          rx="5.5"
          ry="6.5"
          fill="#1e1b4b"
          stroke="#fbbf24"
          strokeWidth="1.8"
        />
      );
    }
    if (isHeart || isWaving || microExpression === 'grin') {
      return (
        <path
          d="M 97 109 Q 110 121 123 109"
          fill="none"
          stroke="#ffffff"
          strokeWidth="3"
          strokeLinecap="round"
        />
      );
    }
    return (
      <path
        d="M 100 110 Q 110 118 120 110"
        fill="none"
        stroke="#f0f9ff"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
    );
  };

  // Eyes rendering (normal, blinking, happy crescent, sleeping, wink)
  const renderEye = (cx: number, isRight: boolean) => {
    const isWinking = !isSleeping && microExpression === 'wink' && isRight;
    if (isSleeping) {
      return (
        <path
          d={`M ${cx - 10} 94 Q ${cx} 100 ${cx + 10} 94`}
          fill="none"
          stroke="#e0f2fe"
          strokeWidth="2.8"
          strokeLinecap="round"
        />
      );
    }
    if (isLaughing || isHeart || isCelebrating || isWinking) {
      return (
        <path
          d={`M ${cx - 10} 95 Q ${cx} 85 ${cx + 10} 95`}
          fill="none"
          stroke="#ffffff"
          strokeWidth="3.2"
          strokeLinecap="round"
        />
      );
    }
    if (blinking) {
      return (
        <line
          x1={cx - 10}
          y1="93"
          x2={cx + 10}
          y2="93"
          stroke="#e0f2fe"
          strokeWidth="2.8"
          strokeLinecap="round"
        />
      );
    }

    return (
      <g>
        {/* Sclera with soft 3D shadow */}
        <ellipse cx={cx} cy="92" rx="10.5" ry="11.5" fill="#ffffff" />
        <ellipse cx={cx} cy="92" rx="10.5" ry="11.5" fill="url(#eyeShadow)" />
        {/* Tracking Iris + Pupil */}
        <g transform={`translate(${pupilX}, ${pupilY})`}>
          <circle cx={cx} cy="92" r="6.4" fill="url(#irisGrad)" />
          <circle cx={cx} cy="92" r="3.4" fill="#090d24" />
          {/* Glossy catchlights */}
          <circle cx={cx - 2.4} cy="89" r="2.2" fill="#ffffff" />
          <circle cx={cx + 2.2} cy="94.5" r="1.1" fill="#bae6fd" opacity="0.9" />
        </g>
        {/* Upper glossy eyelid rim */}
        <path
          d={`M ${cx - 11} 88 Q ${cx} 79 ${cx + 11} 88`}
          fill="none"
          stroke="#1e1b4b"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
      </g>
    );
  };

  return (
    <div className="relative flex items-center justify-center w-full h-full select-none">
      {/* Ambient Radial Magical Aura */}
      <motion.div
        animate={
          paused
            ? {}
            : {
                scale: isHovered ? [1.05, 1.14, 1.05] : [0.95, 1.06, 0.95],
                opacity: isSleeping ? 0.35 : isHovered ? 0.85 : 0.62,
              }
        }
        transition={{ duration: dur(3.2), repeat: Infinity, ease: 'easeInOut' }}
        className="pointer-events-none absolute w-[68%] h-[68%] rounded-full blur-2xl"
        style={{
          background: `radial-gradient(circle, ${p.auraColor} 0%, rgba(168,85,247,0.18) 50%, rgba(0,0,0,0) 75%)`,
        }}
      />

      <motion.svg
        viewBox="0 0 220 260"
        className="relative z-10 w-[86%] h-[86%] drop-shadow-[0_14px_22px_rgba(12,18,48,0.55)] overflow-visible"
        animate={getBodyAnimate()}
        transition={getBodyTransition()}
      >
        <defs>
          {/* 3D Volumetric Genie Skin Gradient */}
          <radialGradient id="genieSkin3D" cx="38%" cy="30%" r="70%">
            <stop offset="0%" stopColor={p.skinHighlight} />
            <stop offset="52%" stopColor={p.skinMid} />
            <stop offset="100%" stopColor={p.skinDeep} />
          </radialGradient>

          {/* Specular Rim Light */}
          <linearGradient id="rimHighlight" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.65" />
            <stop offset="40%" stopColor="#bae6fd" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#a855f7" stopOpacity="0" />
          </linearGradient>

          {/* Ethereal Genie Mist Tail */}
          <linearGradient id="tailMist" x1="50%" y1="0%" x2="50%" y2="100%">
            <stop offset="0%" stopColor={p.tailTop} stopOpacity="0.96" />
            <stop offset="55%" stopColor={p.tailMid} stopOpacity="0.78" />
            <stop offset="100%" stopColor={p.tailBottom} stopOpacity="0.12" />
          </linearGradient>

          {/* Metallic Gold Gradient */}
          <linearGradient id="metallicGold" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={p.goldBright} />
            <stop offset="48%" stopColor={p.goldMid} />
            <stop offset="100%" stopColor={p.goldDeep} />
          </linearGradient>

          {/* Royal Turban Gradient */}
          <radialGradient id="turban3D" cx="35%" cy="25%" r="75%">
            <stop offset="0%" stopColor={p.turbanLight} />
            <stop offset="100%" stopColor={p.turbanDark} />
          </radialGradient>

          {/* Vest Gradient */}
          <linearGradient id="vestGrad" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor={p.vestLight} />
            <stop offset="100%" stopColor={p.vestDark} />
          </linearGradient>

          {/* Glowing Sapphire/Gem Gradient */}
          <radialGradient id="gem3D" cx="35%" cy="30%" r="70%">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="35%" stopColor={p.gemCore} />
            <stop offset="100%" stopColor={p.turbanDark} />
          </radialGradient>

          {/* Eye Iris */}
          <radialGradient id="irisGrad" cx="40%" cy="35%" r="65%">
            <stop offset="0%" stopColor={p.gemCore} />
            <stop offset="65%" stopColor="#2563eb" />
            <stop offset="100%" stopColor="#1e1b4b" />
          </radialGradient>

          <radialGradient id="eyeShadow" cx="50%" cy="85%" r="65%">
            <stop offset="0%" stopColor="#cbd5e1" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
          </radialGradient>

          <filter id="softGlow" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="3.5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Levitating Golden Energy Vortex Ring at Base */}
        <motion.g
          animate={paused ? {} : { scale: [0.95, 1.06, 0.95], opacity: [0.65, 0.95, 0.65] }}
          transition={{ duration: dur(2.4), repeat: Infinity, ease: 'easeInOut' }}
          style={{ transformOrigin: '110px 236px' }}
        >
          <ellipse cx="110" cy="238" rx="44" ry="9" fill="none" stroke="url(#metallicGold)" strokeWidth="2.4" opacity="0.85" />
          <ellipse cx="110" cy="238" rx="30" ry="5.5" fill={p.gemCore} opacity="0.24" filter="url(#softGlow)" />
        </motion.g>

        {/* Swirling Ethereal Genie Tail */}
        <motion.path
          d="M 80 176 C 72 204, 134 205, 126 226 C 122 235, 102 238, 110 242 C 94 238, 86 228, 96 218 C 110 205, 146 204, 140 176 Z"
          fill="url(#tailMist)"
          animate={
            paused
              ? {}
              : {
                  d: [
                    'M 80 176 C 72 204, 134 205, 126 226 C 122 235, 102 238, 110 242 C 94 238, 86 228, 96 218 C 110 205, 146 204, 140 176 Z',
                    'M 80 176 C 68 202, 124 208, 120 227 C 117 236, 104 238, 110 242 C 97 237, 94 226, 104 217 C 118 204, 150 202, 140 176 Z',
                    'M 80 176 C 72 204, 134 205, 126 226 C 122 235, 102 238, 110 242 C 94 238, 86 228, 96 218 C 110 205, 146 204, 140 176 Z',
                  ],
                }
          }
          transition={{ duration: dur(3.0), repeat: Infinity, ease: 'easeInOut' }}
        />

        {/* Golden Waist Sash */}
        <path
          d="M 76 170 Q 110 186 144 170 L 140 181 Q 110 196 80 181 Z"
          fill="url(#metallicGold)"
        />
        <circle cx="110" cy="182" r="5" fill="url(#gem3D)" filter="url(#softGlow)" />

        {/* 3D Torso & Celestial Vest */}
        <path
          d="M 73 136 C 68 156, 74 170, 80 175 Q 110 188 140 175 C 146 170, 152 156, 147 136 C 140 128, 125 125, 110 125 C 95 125, 80 128, 73 136 Z"
          fill="url(#genieSkin3D)"
        />
        {/* Royal Open Vest Panels */}
        <path
          d="M 74 134 C 68 152, 74 168, 82 174 L 98 176 C 95 158, 96 142, 99 128 Z"
          fill="url(#vestGrad)"
          stroke="url(#metallicGold)"
          strokeWidth="2"
        />
        <path
          d="M 146 134 C 152 152, 146 168, 138 174 L 122 176 C 125 158, 124 142, 121 128 Z"
          fill="url(#vestGrad)"
          stroke="url(#metallicGold)"
          strokeWidth="2"
        />
        {/* Glowing Core Emblem on Chest */}
        <polygon
          points="110,141 116,151 110,161 104,151"
          fill="url(#gem3D)"
          filter="url(#softGlow)"
          opacity="0.92"
        />

        {/* Left Floating Arm & Golden Bracer */}
        <motion.g
          style={{ transformOrigin: '72px 146px' }}
          animate={
            paused
              ? {}
              : isCelebrating
                ? { rotate: [0, -35, -18, -35, 0], y: [0, -10, 0] }
                : isThinking
                  ? { rotate: 28, x: 18, y: -18 }
                  : { rotate: [-4, 5, -4], y: [0, -3, 0] }
          }
          transition={{ duration: dur(1.4), repeat: isThinking ? 0 : Infinity, ease: 'easeInOut' }}
        >
          <path
            d="M 73 139 C 56 146, 51 160, 58 170 C 64 176, 73 171, 74 162"
            fill="url(#genieSkin3D)"
            stroke="rgba(255,255,255,0.22)"
            strokeWidth="1.2"
          />
          <rect
            x="52"
            y="160"
            width="16"
            height="7"
            rx="3.5"
            transform="rotate(-22 60 163)"
            fill="url(#metallicGold)"
          />
          <circle cx="57" cy="171" r="7.5" fill="url(#genieSkin3D)" />
        </motion.g>

        {/* Right Floating Arm (Waves / Holds Magic Wand / Celebrates) */}
        <motion.g
          style={{ transformOrigin: '148px 146px' }}
          animate={
            paused
              ? {}
              : isWaving
                ? { rotate: [-28, -56, -24, -52, -28], y: -8 }
                : isMagicWand
                  ? { rotate: [-38, -18, -42], y: -6 }
                  : isCelebrating
                    ? { rotate: [-35, -15, -35], y: [-6, -12, -6] }
                    : { rotate: [4, -5, 4], y: [0, -3, 0] }
          }
          transition={{ duration: dur(isWaving ? 0.65 : 1.5), repeat: Infinity, ease: 'easeInOut' }}
        >
          <path
            d="M 147 139 C 164 146, 169 160, 162 170 C 156 176, 147 171, 146 162"
            fill="url(#genieSkin3D)"
            stroke="rgba(255,255,255,0.22)"
            strokeWidth="1.2"
          />
          <rect
            x="152"
            y="160"
            width="16"
            height="7"
            rx="3.5"
            transform="rotate(22 160 163)"
            fill="url(#metallicGold)"
          />
          <circle cx="163" cy="171" r="7.5" fill="url(#genieSkin3D)" />

          {/* Golden Star-Tipped Magic Wand (visible during magic_wand or celebrate) */}
          {(isMagicWand || isCelebrating) && (
            <g transform="translate(166, 168) rotate(-32)">
              <rect x="-2" y="-44" width="4.2" height="46" rx="2" fill="url(#metallicGold)" />
              <polygon
                points="0,-57 3.8,-47 14,-47 5.8,-40.5 9,-31 0,-36.8 -9,-31 -5.8,-40.5 -14,-47 -3.8,-47"
                fill="#fef08a"
                stroke="#f59e0b"
                strokeWidth="1"
                filter="url(#softGlow)"
              />
            </g>
          )}
        </motion.g>

        {/* Sculpted 3D Head Group (subtly tilts toward cursor) */}
        <motion.g
          style={{ transformOrigin: '110px 102px' }}
          animate={{
            rotate: isSleeping ? 6 : gaze.x * 4.5 + (microExpression === 'curious' ? 5 : 0),
            x: isSleeping ? 0 : gaze.x * 2,
            y: isSleeping ? 2 : gaze.y * 1.5,
          }}
          transition={{ type: 'spring', stiffness: 180, damping: 18 }}
        >
          {/* Pointed Genie Ears + Golden Earrings */}
          <path d="M 65 94 C 54 88, 53 102, 65 106 Z" fill="url(#genieSkin3D)" />
          <path d="M 155 94 C 166 88, 167 102, 155 106 Z" fill="url(#genieSkin3D)" />
          <circle cx="62" cy="107" r="4" fill="none" stroke="url(#metallicGold)" strokeWidth="2.2" />
          <circle cx="158" cy="107" r="4" fill="none" stroke="url(#metallicGold)" strokeWidth="2.2" />

          {/* Head Sphere */}
          <ellipse cx="110" cy="95" rx="45" ry="41" fill="url(#genieSkin3D)" />
          {/* 3D Top-Left Gloss Highlight */}
          <ellipse cx="95" cy="76" rx="22" ry="13" fill="url(#rimHighlight)" transform="rotate(-18 95 76)" />

          {/* Rosy Holographic Cheeks */}
          <ellipse
            cx="82"
            cy="106"
            rx="8"
            ry="4.5"
            fill={isHeart ? '#fb7185' : '#38bdf8'}
            opacity={isHeart ? 0.55 : 0.25}
          />
          <ellipse
            cx="138"
            cy="106"
            rx="8"
            ry="4.5"
            fill={isHeart ? '#fb7185' : '#38bdf8'}
            opacity={isHeart ? 0.55 : 0.25}
          />

          {/* Expressive Eyebrows */}
          <path
            d={
              isThinking
                ? 'M 82 77 Q 92 72 101 76'
                : isNotifying
                  ? 'M 82 73 Q 92 68 101 74'
                  : 'M 82 77 Q 92 73 101 77'
            }
            fill="none"
            stroke="#e0f2fe"
            strokeWidth="2.8"
            strokeLinecap="round"
          />
          <path
            d={
              isThinking
                ? 'M 119 74 Q 128 68 138 74'
                : isNotifying
                  ? 'M 119 74 Q 128 68 138 73'
                  : 'M 119 77 Q 128 73 138 77'
            }
            fill="none"
            stroke="#e0f2fe"
            strokeWidth="2.8"
            strokeLinecap="round"
          />

          {/* Eyes */}
          {renderEye(92, false)}
          {renderEye(128, true)}

          {/* Subtle Sculpted Nose */}
          <path
            d="M 108 98 Q 110 103 113 100"
            fill="none"
            stroke="rgba(224,242,254,0.55)"
            strokeWidth="2"
            strokeLinecap="round"
          />

          {/* Expressive Mouth */}
          {renderMouth()}

          {/* Royal Golden & Sapphire Genie Turban */}
          <g>
            {/* Sweeping Celestial Plume Feather */}
            <motion.path
              d="M 112 36 C 122 14, 144 12, 140 32 C 136 44, 120 46, 112 44 Z"
              fill={p.gemCore}
              opacity="0.88"
              filter="url(#softGlow)"
              animate={paused ? {} : { rotate: [-3, 4, -3] }}
              transition={{ duration: dur(2.6), repeat: Infinity, ease: 'easeInOut' }}
              style={{ transformOrigin: '112px 42px' }}
            />
            {/* Main Turban Folds */}
            <path
              d="M 62 72 C 58 44, 84 30, 110 32 C 136 30, 162 44, 158 72 C 142 62, 78 62, 62 72 Z"
              fill="url(#turban3D)"
              stroke="url(#metallicGold)"
              strokeWidth="2"
            />
            {/* Turban Diagonal Silk Wrap */}
            <path
              d="M 68 66 Q 110 42 152 66"
              fill="none"
              stroke="rgba(254,240,138,0.45)"
              strokeWidth="2.2"
            />
            <path
              d="M 74 52 Q 110 34 146 52"
              fill="none"
              stroke="rgba(56,189,248,0.35)"
              strokeWidth="1.8"
            />
            {/* Golden Brooch + Luminous Sapphire Cabochon */}
            <ellipse
              cx="110"
              cy="52"
              rx="10.5"
              ry="13"
              fill="url(#metallicGold)"
            />
            <ellipse
              cx="110"
              cy="52"
              rx="7"
              ry="9.5"
              fill="url(#gem3D)"
              filter="url(#softGlow)"
            />
          </g>

          {/* Notification Halo Badge */}
          {isNotifying && (
            <motion.g
              initial={{ scale: 0, opacity: 0 }}
              animate={{ scale: [0.9, 1.15, 1], opacity: 1 }}
              transition={{ duration: 0.45 }}
            >
              <circle cx="154" cy="48" r="13" fill="#fbbf24" filter="url(#softGlow)" />
              <text
                x="154"
                y="54"
                textAnchor="middle"
                fontSize="16"
                fontWeight="900"
                fill="#0f172a"
              >
                !
              </text>
            </motion.g>
          )}
        </motion.g>
      </motion.svg>
    </div>
  );
};
