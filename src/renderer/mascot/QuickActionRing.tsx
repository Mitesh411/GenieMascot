import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  LayoutDashboard,
  MessageSquare,
  RefreshCw,
  Wand2,
  Sparkles,
  Moon,
  Settings,
  X,
  ClipboardList,
  FileText,
  Lightbulb,
  Languages,
  SpellCheck,
  ArrowLeft,
} from 'lucide-react';
import type { DashboardTab, GenieAnimationState, QuickActionId } from '@shared/types';
import { useI18n } from '@renderer/shared/i18n';

interface Props {
  open: boolean;
  isSleeping: boolean;
  reducedMotion?: boolean;
  onClose: () => void;
  onOpenTab: (tab: DashboardTab) => void;
  onOpenChat: () => void;
  onSync: () => void;
  onTriggerAnim: (anim: GenieAnimationState, bubble?: string) => void;
  onToggleSleep: () => void;
  /** N-09: runs only on an explicit click; main reads the clipboard at that moment. */
  onQuickAction: (action: QuickActionId) => void;
}

interface RingItem {
  key: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  color: string;
  action: () => void;
  keepOpen?: boolean;
}

/** Evenly spaced angles starting at the top (-90°). */
export function ringAngles(count: number): number[] {
  return Array.from({ length: count }, (_, i) => -90 + (360 / count) * i);
}

export const QuickActionRing: React.FC<Props> = ({
  open,
  isSleeping,
  reducedMotion,
  onClose,
  onOpenTab,
  onOpenChat,
  onSync,
  onTriggerAnim,
  onToggleSleep,
  onQuickAction,
}) => {
  const { t } = useI18n();
  const [submenu, setSubmenu] = useState<'main' | 'clipboard'>('main');
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    if (!open) setSubmenu('main');
  }, [open]);

  const mainItems: RingItem[] = [
    { key: 'dashboard', label: t('ring.dashboard'), icon: LayoutDashboard, color: 'from-cyan-400 to-blue-500', action: () => onOpenTab('overview') },
    { key: 'chat', label: t('ring.chat'), icon: MessageSquare, color: 'from-purple-400 to-indigo-500', action: onOpenChat },
    {
      key: 'clipboard',
      label: t('quickAction.clipboard'),
      icon: ClipboardList,
      color: 'from-fuchsia-400 to-purple-600',
      action: () => setSubmenu('clipboard'),
      keepOpen: true,
    },
    { key: 'sync', label: t('ring.sync'), icon: RefreshCw, color: 'from-emerald-400 to-cyan-500', action: onSync },
    { key: 'magic', label: t('ring.magic'), icon: Wand2, color: 'from-amber-400 to-orange-500', action: () => onTriggerAnim('magic_wand', t('ring.magicBubble')) },
    {
      key: 'sleep',
      label: isSleeping ? t('ring.wake') : t('ring.nap'),
      icon: isSleeping ? Sparkles : Moon,
      color: 'from-sky-400 to-indigo-500',
      action: onToggleSleep,
    },
    { key: 'settings', label: t('nav.settings'), icon: Settings, color: 'from-slate-500 to-slate-700', action: () => onOpenTab('settings') },
  ];

  const clipboardItems: RingItem[] = [
    { key: 'summarize', label: t('quickAction.summarize'), icon: FileText, color: 'from-cyan-400 to-blue-500', action: () => onQuickAction('summarize') },
    { key: 'explain', label: t('quickAction.explain'), icon: Lightbulb, color: 'from-amber-400 to-orange-500', action: () => onQuickAction('explain') },
    { key: 'translate', label: t('quickAction.translate'), icon: Languages, color: 'from-emerald-400 to-teal-500', action: () => onQuickAction('translate') },
    { key: 'fix_grammar', label: t('quickAction.fix_grammar'), icon: SpellCheck, color: 'from-purple-400 to-indigo-500', action: () => onQuickAction('fix_grammar') },
    { key: 'back', label: t('common.back'), icon: ArrowLeft, color: 'from-slate-500 to-slate-700', action: () => setSubmenu('main'), keepOpen: true },
  ];

  const items = submenu === 'main' ? mainItems : clipboardItems;
  const angles = ringAngles(items.length);
  const radius = 92;

  // Focus the first item when the ring opens or the submenu changes (keyboard users).
  useEffect(() => {
    if (open) setTimeout(() => itemRefs.current[0]?.focus(), 60);
  }, [open, submenu]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      if (submenu === 'clipboard') setSubmenu('main');
      else onClose();
      return;
    }
    const idx = itemRefs.current.findIndex((el) => el === document.activeElement);
    if (['ArrowRight', 'ArrowDown'].includes(e.key)) {
      e.preventDefault();
      itemRefs.current[(idx + 1 + items.length) % items.length]?.focus();
    } else if (['ArrowLeft', 'ArrowUp'].includes(e.key)) {
      e.preventDefault();
      itemRefs.current[(idx - 1 + items.length) % items.length]?.focus();
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key={submenu}
          role="menu"
          aria-label={submenu === 'main' ? t('ring.label') : t('ring.clipboardLabel')}
          initial={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.7 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.7 }}
          transition={reducedMotion ? { duration: 0.01 } : { type: 'spring', stiffness: 320, damping: 24 }}
          className="absolute inset-0 z-40 flex items-center justify-center pointer-events-auto"
          onMouseDown={(e) => e.stopPropagation()}
          onKeyDown={onKeyDown}
        >
          {/* Close center pill */}
          <button
            type="button"
            onClick={onClose}
            title={t('ring.close')}
            aria-label={t('ring.close')}
            className="absolute w-8 h-8 rounded-full bg-slate-900/90 border border-cyan-400/50 text-cyan-200 flex items-center justify-center shadow-lg hover:scale-110 transition-transform"
          >
            <X className="w-4 h-4" />
          </button>

          {items.map((item, index) => {
            const rad = (angles[index] * Math.PI) / 180;
            const x = Math.cos(rad) * radius;
            const y = Math.sin(rad) * radius;
            const Icon = item.icon;

            return (
              <motion.button
                key={item.key}
                ref={(el) => {
                  itemRefs.current[index] = el;
                }}
                type="button"
                role="menuitem"
                initial={reducedMotion ? { x, y, opacity: 0 } : { x: 0, y: 0, opacity: 0 }}
                animate={{ x, y, opacity: 1 }}
                exit={reducedMotion ? { opacity: 0 } : { x: 0, y: 0, opacity: 0 }}
                whileHover={reducedMotion ? undefined : { scale: 1.14 }}
                whileTap={reducedMotion ? undefined : { scale: 0.94 }}
                onClick={() => {
                  item.action();
                  if (!item.keepOpen) onClose();
                }}
                title={item.label}
                className={`absolute flex flex-col items-center justify-center w-12 h-12 rounded-2xl bg-gradient-to-br ${item.color} text-white shadow-[0_6px_18px_rgba(0,0,0,0.45)] border border-white/25`}
              >
                <Icon aria-hidden="true" className="w-4 h-4" />
                <span className="text-[9px] font-semibold mt-0.5 leading-none tracking-tight max-w-[46px] truncate">
                  {item.label}
                </span>
              </motion.button>
            );
          })}
        </motion.div>
      )}
    </AnimatePresence>
  );
};
