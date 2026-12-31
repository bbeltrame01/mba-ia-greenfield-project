import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { ReactionType } from '../../reactions/reactions.constants';
import { User } from '../../users/entities/user.entity';
import { Comment } from './comment.entity';

/** One per person and comment. */
@Entity('comment_reactions')
export class CommentReaction {
  @PrimaryColumn({ type: 'uuid' })
  comment_id: string;

  @Index()
  @PrimaryColumn({ type: 'uuid' })
  user_id: string;

  @Column({ type: 'enum', enum: ReactionType })
  type: ReactionType;

  @CreateDateColumn({ type: 'timestamptz' })
  created_at: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updated_at: Date;

  @ManyToOne(() => Comment, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'comment_id' })
  comment: Comment;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: User;
}
