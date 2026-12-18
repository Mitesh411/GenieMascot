import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type {
  AppSettings,
  DashboardTab,
  GenieAnimationState,
  MascotEventPayload,
} from '@shared/types';
import { GenieCharacter, type MicroExpression } from './GenieCharacter';
import { MagicParticlesCanvas } from './MagicParticlesCanvas';
import { QuickActionRing } from './QuickActionRing';
import { ClickClassifier } from './clickClassifier';
import { playGenieSound, type GenieSoundType } from '@renderer/shared/soundEffects';

const DEFAULT_LOCAL_SETTINGS: AppSettings = {
  genieSize: 'medium',
  geniePosition: null,
  genieAppearance: 'celestial_sapphire',
  animationSpeed: 1.0,
  animationsPaused: false,
  soundEffects: true,
  theme: 'dark',
  launchAtStartup: false,
  alwaysOnTop: true,
  transparency: 1.0,
  language: 'en',
  refreshIntervalMinutes: 15,
  notifications: {
    enabled: true,
    dailyThresholds: [50, 75, 90, 100],
    weeklyThresholds: [75, 90],
    notifyQuotaRenewal: true,
    notifyConnectionIssues: true,
    notifyWeeklyReport: true,
    showGenieBubble: true,
    showWindowsToast: true,
  },
  mascotMinimized: false,
  updateChannel: 'stable',
  autoCheckUpdates: true,
  lastSeenVersion: null,
};

export const MascotApp: React.FC = () => {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_LOCAL_SETTINGS);
  const [animation, setAnimation] = useState<GenieAnimationState>('welcome');
  const [bubbleText, setBubbleText] = useState<string | null>(null);
  const [gaze, setGaze] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [blinking, setBlinking] = useState(false);
  const [microExpression, setMicroExpression] = useState<MicroExpression>('normal');
  const [isHovered, setIsHovered] = useState(false);
  const [quickMenuOpen, setQuickMenuOpen] = useState(false);
  const [windowDims, setWindowDims] = useState({ width: window.innerWidth, height: window.innerHeight });

  const lastInteractionRef = useRef<number>(Date.now());
  const animResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bubbleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clickClassifierRef = useRef<ClickClassifier>(new ClickClassifier(240, 320));
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const draggingRef = useRef(false);
  const pointerDownRef = useRef(false);
  const startScreenRef = useRef({ x: 0, y: 0 });
  const lastScreenRef = useRef({ x: 0, y: 0 });
  const longPressFiredRef = useRef(false);
  const settingsRef = useRef(settings);
  const animationRef = useRef(animation);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    animationRef.current = animation;
  }, [animation]);

  const showBubble = useCallback((text: string, durationMs = 3500) => {
    setBubbleText(text);
    if (bubbleTimerRef.current) clearTimeout(bubbleTimerRef.current);
    bubbleTimerRef.current = setTimeout(() => setBubbleText(null), durationMs);
  }, []);

  const playTransientAnimation = useCallback(
    (
      nextAnim: GenieAnimationState,
      durationMs: number,
      bubble?: string,
      sound?: GenieSoundType
    ) => {
      if (animResetTimerRef.current) clearTimeout(animResetTimerRef.current);
      setAnimation(nextAnim);
      if (bubble) showBubble(bubble, Math.max(durationMs, 2600));
      if (sound) playGenieSound(sound, settingsRef.current.soundEffects);

      if (
        nextAnim !== 'sleeping' &&
        nextAnim !== 'breathing' &&
        nextAnim !== 'idle' &&
        nextAnim !== 'goodbye'
      ) {
        animResetTimerRef.current = setTimeout(() => {
          setAnimation((curr) => (curr === nextAnim ? 'idle' : curr));
        }, durationMs);
      }
    },
    [showBubble]
  );

  const registerActivity = useCallback(() => {
    lastInteractionRef.current = Date.now();
  }, []);

  // Load initial settings & subscribe to main-process events
  useEffect(() => {
    window.genieAPI?.getSettings().then(setSettings).catch(() => {});

    const unsubSettings = window.genieAPI?.onSettingsUpdated((updated) => {
      setSettings(updated);
    });

    const unsubMascot = window.genieAPI?.onMascotEvent((evt: MascotEventPayload) => {
      registerActivity();
      if (evt.animation) {
        const duration =
          evt.animation === 'thinking'
            ? 7000
            : evt.animation === 'goodbye'
              ? 1500
              : evt.animation === 'celebrate'
                ? 3600
                : 2800;
        playTransientAnimation(evt.animation, duration, evt.bubbleText, evt.sound);
      } else if (evt.bubbleText) {
        showBubble(evt.bubbleText, evt.bubbleDurationMs ?? 3800);
        if (evt.sound) playGenieSound(evt.sound, settingsRef.current.soundEffects);
      }
    });

    const onResize = () => {
      setWindowDims({ width: window.innerWidth, height: window.innerHeight });
    };
    window.addEventListener('resize', onResize);

    // Welcome transitions gently to idle
    const welcomeTimer = setTimeout(() => {
      setAnimation((curr) => (curr === 'welcome' ? 'idle' : curr));
    }, 2200);

    return () => {
      unsubSettings?.();
      unsubMascot?.();
      window.removeEventListener('resize', onResize);
      clearTimeout(welcomeTimer);
    };
  }, [playTransientAnimation, registerActivity, showBubble]);

  // Idle monitor: 30s -> breathing/floating; 5 min (300s) -> sleep animation
  useEffect(() => {
    const interval = setInterval(() => {
      if (settingsRef.current.animationsPaused) return;
      const elapsed = Date.now() - lastInteractionRef.current;
      const curr = animationRef.current;

      if (elapsed >= 5 * 60 * 1000 && curr !== 'sleeping' && curr !== 'goodbye') {
        setAnimation('sleeping');
        playGenieSound('sleep', settingsRef.current.soundEffects);
      } else if (elapsed >= 30 * 1000 && curr === 'idle') {
        setAnimation('breathing');
      }
    }, 5000);

    return () => clearInterval(interval);
  }, []);

  // Natural random blinking (every 2.5 - 6 seconds)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const scheduleBlink = () => {
      const nextMs = 2500 + Math.random() * 3500;
      timer = setTimeout(() => {
        if (!settingsRef.current.animationsPaused && animationRef.current !== 'sleeping') {
          setBlinking(true);
          setTimeout(() => setBlinking(false), 140);
        }
        scheduleBlink();
      }, nextMs);
    };
    scheduleBlink();
    return () => clearTimeout(timer);
  }, []);

  // Random subtle facial expressions while awake & idle
  useEffect(() => {
    const interval = setInterval(() => {
      if (
        settingsRef.current.animationsPaused ||
        animationRef.current === 'sleeping' ||
        animationRef.current === 'goodbye'
      ) {
        return;
      }
      const choices: MicroExpression[] = ['normal', 'curious', 'wink', 'grin'];
      const picked = choices[Math.floor(Math.random() * choices.length)];
      setMicroExpression(picked);
      if (picked !== 'normal') {
        setTimeout(() => setMicroExpression('normal'), 1600);
      }
    }, 8500);
    return () => clearInterval(interval);
  }, []);

  // Pointer & drag handlers
  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
    setGaze({
      x: Math.max(-1, Math.min(1, nx)),
      y: Math.max(-1, Math.min(1, ny)),
    });
  };

  const handleGenieMouseEnter = () => {
    window.genieAPI?.setMascotIgnoreMouse(false);
    setIsHovered(true);
    const wasResting = animationRef.current === 'sleeping' || animationRef.current === 'breathing';
    registerActivity();
    if (wasResting) {
      playTransientAnimation('waking', 1200, '🌟 Awake and ready!', 'wake');
    }
  };

  const handleGenieMouseLeave = () => {
    setIsHovered(false);
    setGaze({ x: 0, y: 0 });
    if (!quickMenuOpen && !draggingRef.current) {
      window.genieAPI?.setMascotIgnoreMouse(true);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return; // Left button only
    registerActivity();
    pointerDownRef.current = true;
    draggingRef.current = false;
    longPressFiredRef.current = false;
    startScreenRef.current = { x: e.screenX, y: e.screenY };
    lastScreenRef.current = { x: e.screenX, y: e.screenY };

    e.currentTarget.setPointerCapture(e.pointerId);

    // Long press (550ms) opens Quick Action Ring
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = setTimeout(() => {
      if (pointerDownRef.current && !draggingRef.current) {
        longPressFiredRef.current = true;
        setQuickMenuOpen(true);
        window.genieAPI?.setMascotIgnoreMouse(false);
        playGenieSound('chime', settingsRef.current.soundEffects);
      }
    }, 550);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointerDownRef.current) return;
    const totalDx = e.screenX - startScreenRef.current.x;
    const totalDy = e.screenY - startScreenRef.current.y;

    if (!draggingRef.current && Math.hypot(totalDx, totalDy) > 5) {
      draggingRef.current = true;
      if (longPressTimerRef.current) {
        clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
      setQuickMenuOpen(false);
    }

    if (draggingRef.current) {
      const stepDx = e.screenX - lastScreenRef.current.x;
      const stepDy = e.screenY - lastScreenRef.current.y;
      lastScreenRef.current = { x: e.screenX, y: e.screenY };
      if (stepDx !== 0 || stepDy !== 0) {
        window.genieAPI?.moveMascotBy(stepDx, stepDy);
      }
    }
  };

  const handlePointerUp = async (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointerDownRef.current) return;
    pointerDownRef.current = false;

    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }

    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    if (draggingRef.current) {
      draggingRef.current = false;
      await window.genieAPI?.finishMascotDrag();
    }
  };

  // Unified click handler using ClickClassifier to distinguish single, double, and duplicate rapid clicks
  const handleClick = () => {
    if (draggingRef.current || longPressFiredRef.current) {
      longPressFiredRef.current = false;
      return;
    }
    registerActivity();
    clickClassifierRef.current.handleClick(
      () => {
        playTransientAnimation('wave', 1800, '👋 Hello! Opening your AI Dashboard...', 'chime');
        void window.genieAPI?.openDashboard('overview');
      },
      () => {
        playTransientAnimation('heart', 2400, '❤️ Always happy to help!', 'heart');
      }
    );
  };

  // Prevent browser double-click selection while ClickClassifier handles the double-click cleanly
  const handleDoubleClick = (e: React.MouseEvent) => {
    e.preventDefault();
  };

  // Right click: Open Genie Context Menu
  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    registerActivity();
    setQuickMenuOpen(false);
    void window.genieAPI?.openContextMenu();
  };

  return (
    <div
      className="relative w-screen h-screen overflow-hidden bg-transparent select-none flex flex-col items-center justify-end"
      onMouseMove={handleMouseMove}
    >
      {/* Floating Magical Speech / Notification Bubble */}
      <AnimatePresence>
        {bubbleText && (
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.88 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.9 }}
            transition={{ type: 'spring', stiffness: 320, damping: 24 }}
            onMouseEnter={() => window.genieAPI?.setMascotIgnoreMouse(false)}
            onClick={() => void window.genieAPI?.openDashboard('overview')}
            className="absolute top-2 left-3 right-3 z-50 cursor-pointer rounded-2xl px-3.5 py-2 text-center text-xs font-medium text-sky-50 bg-slate-950/90 border border-cyan-400/45 shadow-[0_8px_28px_rgba(6,182,212,0.3)] backdrop-blur-md"
          >
            {bubbleText}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Lightweight Magical Particles Layer */}
      <MagicParticlesCanvas
        width={windowDims.width}
        height={windowDims.height}
        animation={animation}
        appearance={settings.genieAppearance}
        speed={settings.animationSpeed}
        paused={settings.animationsPaused}
      />

      {/* Interactive Genie Hitbox Container */}
      <div
        role="button"
        tabIndex={0}
        aria-label="AI Genie Desktop Mascot"
        onMouseEnter={handleGenieMouseEnter}
        onMouseLeave={handleGenieMouseLeave}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onClick={handleClick}
        onDoubleClick={handleDoubleClick}
        onContextMenu={handleContextMenu}
        className="relative w-[84%] h-[82%] cursor-grab active:cursor-grabbing flex items-center justify-center focus:outline-none"
      >
        <GenieCharacter
          animation={animation}
          appearance={settings.genieAppearance}
          gaze={gaze}
          blinking={blinking}
          microExpression={microExpression}
          speed={settings.animationSpeed}
          paused={settings.animationsPaused}
          isHovered={isHovered}
        />

        {/* Subtle Sleeping Indicator Pill */}
        {animation === 'sleeping' && (
          <div className="pointer-events-none absolute bottom-3 px-2.5 py-0.5 rounded-full bg-slate-900/80 border border-sky-400/30 text-[10px] font-medium text-sky-200 tracking-wide">
            💤 Sleeping
          </div>
        )}
      </div>

      {/* Long-Press Radial Quick Action Menu */}
      <QuickActionRing
        open={quickMenuOpen}
        isSleeping={animation === 'sleeping'}
        onClose={() => {
          setQuickMenuOpen(false);
          if (!isHovered) window.genieAPI?.setMascotIgnoreMouse(true);
        }}
        onOpenTab={(tab: DashboardTab) => void window.genieAPI?.openDashboard(tab)}
        onSync={() => void window.genieAPI?.syncAllProviders()}
        onTriggerAnim={(anim, bubble) =>
          playTransientAnimation(anim, 2600, bubble, 'chime')
        }
        onToggleSleep={() => {
          if (animation === 'sleeping') {
            registerActivity();
            playTransientAnimation('waking', 1300, '🌟 Ready for action!', 'wake');
          } else {
            setAnimation('sleeping');
            showBubble('💤 Taking a quick lamp nap...', 2200);
            playGenieSound('sleep', settings.soundEffects);
          }
        }}
      />
    </div>
  );
};
