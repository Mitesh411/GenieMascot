/**
 * N-08: validation for the global hotkey (Electron accelerator syntax).
 *
 * Only combinations with at least one of Ctrl / Alt / Super are accepted, so the app can never
 * grab a plain key or a Shift-only combination that would break normal typing.
 */

export const DEFAULT_GLOBAL_HOTKEY = 'Control+Alt+G';

const MODIFIER_ALIASES: Record<string, string> = {
  control: 'Control',
  ctrl: 'Control',
  commandorcontrol: 'CommandOrControl',
  cmdorctrl: 'CommandOrControl',
  alt: 'Alt',
  option: 'Alt',
  altgr: 'AltGr',
  shift: 'Shift',
  super: 'Super',
  meta: 'Super',
};

const STRONG_MODIFIERS = new Set(['Control', 'CommandOrControl', 'Alt', 'AltGr', 'Super']);

const NAMED_KEYS = new Set([
  'Space',
  'Tab',
  'Backspace',
  'Delete',
  'Insert',
  'Enter',
  'Home',
  'End',
  'PageUp',
  'PageDown',
  'Up',
  'Down',
  'Left',
  'Right',
  'Escape',
  'Plus',
]);

/** Returns the normalised accelerator (e.g. "Control+Alt+G"), or null if it is not allowed. */
export function normalizeAccelerator(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const parts = raw
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length < 2 || parts.length > 4) return null;

  const keyPart = parts[parts.length - 1];
  const modifiers: string[] = [];
  for (const part of parts.slice(0, -1)) {
    const mod = MODIFIER_ALIASES[part.toLowerCase()];
    if (!mod || modifiers.includes(mod)) return null;
    modifiers.push(mod);
  }
  if (!modifiers.some((m) => STRONG_MODIFIERS.has(m))) return null;

  let key: string | null = null;
  if (/^[a-z0-9]$/i.test(keyPart)) key = keyPart.toUpperCase();
  else if (/^f([1-9]|1[0-9]|2[0-4])$/i.test(keyPart)) key = keyPart.toUpperCase();
  else {
    const named = Array.from(NAMED_KEYS).find((k) => k.toLowerCase() === keyPart.toLowerCase());
    if (named) key = named;
  }
  if (!key) return null;

  const order = ['CommandOrControl', 'Control', 'Alt', 'AltGr', 'Shift', 'Super'];
  modifiers.sort((a, b) => order.indexOf(a) - order.indexOf(b));
  return [...modifiers, key].join('+');
}

export function isValidAccelerator(raw: string): boolean {
  return normalizeAccelerator(raw) !== null;
}

/** Human-friendly label, e.g. "Ctrl + Alt + G". */
export function formatAccelerator(accelerator: string): string {
  return accelerator
    .split('+')
    .map((p) => (p === 'Control' || p === 'CommandOrControl' ? 'Ctrl' : p === 'Super' ? 'Win' : p))
    .join(' + ');
}

/** Builds an accelerator from a browser KeyboardEvent (for the "press a shortcut" field). */
export function acceleratorFromKeyboardEvent(e: {
  key: string;
  code?: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
}): string | null {
  const mods: string[] = [];
  if (e.ctrlKey) mods.push('Control');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey) mods.push('Shift');
  if (e.metaKey) mods.push('Super');
  let key = e.key;
  if (e.code && /^Key[A-Z]$/.test(e.code)) key = e.code.slice(3);
  else if (e.code && /^Digit[0-9]$/.test(e.code)) key = e.code.slice(5);
  else if (key === ' ') key = 'Space';
  else if (key === 'ArrowUp') key = 'Up';
  else if (key === 'ArrowDown') key = 'Down';
  else if (key === 'ArrowLeft') key = 'Left';
  else if (key === 'ArrowRight') key = 'Right';
  if (['Control', 'Alt', 'Shift', 'Meta', 'OS'].includes(key)) return null;
  return normalizeAccelerator([...mods, key].join('+'));
}
