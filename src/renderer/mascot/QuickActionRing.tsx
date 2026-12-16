import React from 'react';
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
} from 'lucide-react';
import type { DashboardTab, GenieAnimationState } from '@shared/types';

interface Props {
  open: boolean;
  isSleeping: boolean;
  onClose: () => void;
  onOpenTab: (tab: DashboardTab) => void;
  onSync: () => void;
  onTriggerAnim: (anim: GenieAnimationState, bubble?: string) => void;
  onToggleSleep: () => void;
}

export const QuickActionRing: React.FC<Props> = ({
  open,
  isSleeping,
  onClose,
  onOpenTab,
  onSync,
  onTriggerAnim,
  onToggleSleep,
}) => {
  const items = [
    {
      label: 'Dashboard',
      icon: LayoutDashboard,
      angle: -90,
      color: 'from-cyan-400 to-blue-500',
      action: () => onOpenTab('overview'),
    },
    {
      label: 'Quick Chat',
      icon: MessageSquare,
      angle: -30,
      color: 'from-purple-400 to-indigo-500',
      action: () => onOpenTab('chat'),
    },
    {
      label: 'Sync Usage',
      icon: RefreshCw,
      angle: 30,
      color: 'from-emerald-400 to-cyan-500',
      action: onSync,
    },
    {
      label: 'Magic',
      icon: Wand2,
      angle: 90,
      color: 'from-amber-400 to-orange-500',
      action: () => onTriggerAnim('magic_wand', '✨ Casting productivity magic!'),
    },
    {
      label: isSleeping ? 'Wake Up' : 'Nap',
      icon: isSleeping ? Sparkles : Moon,
      angle: 150,
      color: 'from-sky-400 to-indigo-500',
      action: onToggleSleep,
    },
    {
      label: 'Settings',
      icon: Settings,
      angle: 210,
      color: 'from-slate-500 to-slate-700',
      action: () => onOpenTab('settings'),
    },
  ];

  const radius = 92;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0, scale: 0.7 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.7 }}
          transition={{ type: 'spring', stiffness: 320, damping: 24 }}
          className="absolute inset-0 z-40 flex items-center justify-center pointer-events-auto"
          onMouseDown={(e) => e.stopPropagation()}
        >
          {/* Close center pill */}
          <button
            type="button"
            onClick={onClose}
            title="Close Quick Menu"
            className="absolute w-8 h-8 rounded-full bg-slate-900/90 border border-cyan-400/50 text-cyan-200 flex items-center justify-center shadow-lg hover:scale-110 transition-transform"
          >
            <X className="w-4 h-4" />
          </button>

          {items.map((item) => {
            const rad = (item.angle * Math.PI) / 180;
            const x = Math.cos(rad) * radius;
            const y = Math.sin(rad) * radius;
            const Icon = item.icon;

            return (
              <motion.button
                key={item.label}
                type="button"
                initial={{ x: 0, y: 0, opacity: 0 }}
                animate={{ x, y, opacity: 1 }}
                exit={{ x: 0, y: 0, opacity: 0 }}
                whileHover={{ scale: 1.14 }}
                whileTap={{ scale: 0.94 }}
                onClick={() => {
                  item.action();
                  onClose();
                }}
                title={item.label}
                className={`absolute flex flex-col items-center justify-center w-12 h-12 rounded-2xl bg-gradient-to-br ${item.color} text-white shadow-[0_6px_18px_rgba(0,0,0,0.45)] border border-white/25 backdrop-blur-md`}
              >
                <Icon className="w-4 h-4" />
                <span className="text-[9px] font-semibold mt-0.5 leading-none tracking-tight">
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
