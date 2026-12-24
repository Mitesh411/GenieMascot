import { useEffect, useState, type RefObject } from 'react';
import type { DashboardTheme, ReduceMotionPreference } from '@shared/types';

const REDUCE_QUERY = '(prefers-reduced-motion: reduce)';

/**
 * N-13: Chromium maps the Windows "Show animations in Windows" setting to
 * prefers-reduced-motion. 'system' follows it; 'on' / 'off' override it.
 */
export function resolveReducedMotion(pref: ReduceMotionPreference | undefined, systemReduced: boolean): boolean {
  if (pref === 'on') return true;
  if (pref === 'off') return false;
  return systemReduced;
}

export function useSystemReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(REDUCE_QUERY).matches
      : false
  );
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia(REDUCE_QUERY);
    const onChange = () => setReduced(mql.matches);
    mql.addEventListener?.('change', onChange);
    return () => mql.removeEventListener?.('change', onChange);
  }, []);
  return reduced;
}

export function useReducedMotion(pref: ReduceMotionPreference | undefined): boolean {
  return resolveReducedMotion(pref, useSystemReducedMotion());
}

/** Applies theme classes on <html>: `dark` for dark + high contrast, `hc` for high contrast. */
export function applyThemeClasses(theme: DashboardTheme, reducedMotion: boolean): void {
  const root = document.documentElement;
  root.classList.toggle('dark', theme !== 'light');
  root.classList.toggle('hc', theme === 'high_contrast');
  root.classList.toggle('reduce-motion', reducedMotion);
}

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * N-13: modal dialog behaviour — focus moves into the dialog, Tab stays inside it, Escape closes it,
 * and focus returns to the element that opened it.
 */
export function useDialogFocus(ref: RefObject<HTMLElement | null>, onClose?: () => void, active = true): void {
  useEffect(() => {
    if (!active) return;
    const node = ref.current;
    if (!node) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const focusables = () => Array.from(node.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => !el.hasAttribute('data-focus-skip'));
    const first = focusables()[0];
    (first ?? node).focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && onClose) {
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== 'Tab') return;
      const items = focusables();
      if (items.length === 0) {
        e.preventDefault();
        return;
      }
      const firstEl = items[0];
      const lastEl = items[items.length - 1];
      if (e.shiftKey && document.activeElement === firstEl) {
        e.preventDefault();
        lastEl.focus();
      } else if (!e.shiftKey && document.activeElement === lastEl) {
        e.preventDefault();
        firstEl.focus();
      }
    };
    node.addEventListener('keydown', onKeyDown);
    return () => {
      node.removeEventListener('keydown', onKeyDown);
      if (previouslyFocused && typeof previouslyFocused.focus === 'function') previouslyFocused.focus();
    };
  }, [ref, onClose, active]);
}

/** Roving-focus keyboard handler for a vertical tablist (Up/Down/Home/End). */
export function nextTabIndex(key: string, current: number, count: number): number | null {
  if (count <= 0) return null;
  switch (key) {
    case 'ArrowDown':
    case 'ArrowRight':
      return (current + 1) % count;
    case 'ArrowUp':
    case 'ArrowLeft':
      return (current - 1 + count) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}
