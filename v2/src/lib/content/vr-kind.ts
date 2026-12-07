/**
 * VR hub taxonomy derived from existing fields, per the Dec 2026 design review.
 * Precedence is fixed: type=site -> studio, then the player / hardware / games
 * tags. Unclassifiable entities fail loudly instead of defaulting to game.
 */
export type VrKind = 'studio' | 'game' | 'player' | 'headset';

type VrInput = {
  slug: string;
  type: string;
  tags: string[];
};

export const VR_KIND_LABEL: Record<VrKind, string> = {
  studio: 'Studio',
  game: 'Game',
  player: 'Player',
  headset: 'Headset',
};

export function vrKind(entity: VrInput): VrKind {
  if (entity.type === 'site') return 'studio';
  const tags = entity.tags.map((tag) => tag.toLowerCase());
  if (tags.includes('player')) return 'player';
  if (tags.includes('hardware')) return 'headset';
  if (tags.includes('games')) return 'game';
  throw new Error(
    `VR entity "${entity.slug}" cannot be classified: expected type=site or one of the tags player, hardware, games.`,
  );
}
