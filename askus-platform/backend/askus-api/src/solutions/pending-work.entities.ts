import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/** A renewal customer someone has followed up today. It is off their pending work for that day only, and back the next day until the customer renews. */
@Entity({ schema: 'solutions', name: 'follow_up_done' })
@Index('UQ_follow_up_done_user_ref_day', ['userId', 'refId', 'day'], { unique: true })
export class FollowUpDone {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  /** The insurance work item (or lead) whose policy is running out. */
  @Column({ type: 'uuid' })
  refId: string;

  /** India date, YYYY-MM-DD. */
  @Column({ type: 'varchar', length: 10 })
  day: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
