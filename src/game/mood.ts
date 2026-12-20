import type { Mood } from './types';

export const MOODS: readonly Mood[] = ['Calm', 'Impatient', 'Impressed', 'Walking'];

/** Face shown on the customer avatar badge for each mood. */
export const MOOD_FACE: Record<Mood, string> = {
  Calm: '☺',
  Impatient: '!',
  Impressed: '★',
  Walking: '→',
};

/** Short, snappy mood micro-copy for the customer strip. */
export const MOOD_LINE: Record<Mood, string> = {
  Calm: 'Just browsing. Show me what you got.',
  Impatient: 'Tick tock. I have a tee time at six.',
  Impressed: 'Now we are talking. Keep it coming.',
  Walking: 'I am out. Enjoy the paperwork.',
};

/** Calm -> Impatient as patience drops; Impressed sticks after a good answer; Walking once they leave. */
export function moodFor(c: { walked: boolean; mood: Mood }, patience: number): Mood {
  if (c.walked) return 'Walking';
  if (patience <= 40) return 'Impatient';
  return c.mood === 'Impatient' ? 'Calm' : c.mood;
}

export const AVATAR_PALETTE = [
  '#c0392b',
  '#2f6fb3',
  '#2e8b57',
  '#8e5bb5',
  '#c77b1f',
  '#1e8a8a',
] as const;

export const AVATAR_COUNT = AVATAR_PALETTE.length;

/** Deterministic avatar index from a name (used when a customer has no rolled avatar). */
export function avatarIndexFor(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return h % AVATAR_COUNT;
}

export const initialsFor = (name: string): string =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => (p[0] as string).toUpperCase())
    .join('');
