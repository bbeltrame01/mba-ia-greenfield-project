import type { ObjectLiteral, Repository } from 'typeorm';
import type { ReactionType } from './reactions.constants';

export interface ReactionSummary {
  likes: number;
  dislikes: number;
  my_reaction: ReactionType | null;
}

export const NO_REACTIONS: ReactionSummary = {
  likes: 0,
  dislikes: 0,
  my_reaction: null,
};

/**
 * Totals of each target, and what `userId` chose. Targets without reactions are
 * not in the map.
 */
export async function summarizeReactions<T extends ObjectLiteral>(
  reactions: Repository<T>,
  targetColumn: 'video_id' | 'comment_id',
  targetIds: string[],
  userId?: string,
): Promise<Map<string, ReactionSummary>> {
  if (targetIds.length === 0) return new Map();
  const rows = await reactions
    .createQueryBuilder('reaction')
    .select(`reaction.${targetColumn}`, 'target_id')
    .addSelect(`COUNT(*) FILTER (WHERE reaction.type = 'like')::int`, 'likes')
    .addSelect(
      `COUNT(*) FILTER (WHERE reaction.type = 'dislike')::int`,
      'dislikes',
    )
    .addSelect(
      `MAX(reaction.type::text) FILTER (WHERE reaction.user_id = :userId)`,
      'my_reaction',
    )
    .where(`reaction.${targetColumn} IN (:...targetIds)`, { targetIds })
    .setParameter('userId', userId ?? null)
    .groupBy(`reaction.${targetColumn}`)
    .getRawMany<ReactionSummary & { target_id: string }>();
  return new Map(rows.map(({ target_id, ...summary }) => [target_id, summary]));
}
