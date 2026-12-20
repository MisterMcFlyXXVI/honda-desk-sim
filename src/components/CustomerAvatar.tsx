import { AVATAR_PALETTE, AVATAR_COUNT, MOOD_FACE, avatarIndexFor, initialsFor } from '../game/mood';
import type { Mood } from '../game/types';

interface Props {
  name: string;
  avatar: number;
  mood: Mood;
}

/** Colored initials badge with a mood face; changes face/pulse with the customer's mood. */
export function CustomerAvatar({ name, avatar, mood }: Props) {
  const idx = ((Math.round(avatar) % AVATAR_COUNT) + AVATAR_COUNT) % AVATAR_COUNT;
  const color = AVATAR_PALETTE[Number.isFinite(idx) ? idx : avatarIndexFor(name)] ?? AVATAR_PALETTE[0];
  return (
    <div
      className={`avatar mood-${mood.toLowerCase()}`}
      style={{ background: color }}
      data-testid="customer-avatar"
      data-mood={mood}
      data-avatar={idx}
      role="img"
      aria-label={`${name}: ${mood}`}
    >
      <span className="avatar-initials" aria-hidden="true">
        {initialsFor(name)}
      </span>
      <span className="avatar-face" aria-hidden="true">
        {MOOD_FACE[mood]}
      </span>
    </div>
  );
}
