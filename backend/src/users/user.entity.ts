import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, ValueTransformer } from 'typeorm';

export type FarmLocation = {
  id: string;
  name: string;
  acres?: number | null;
  crop?: string | null;
  landmark?: string | null;
  areaName?: string | null;
  address: string;
  mapLink: string | null;
  latitude?: number | null;
  longitude?: number | null;
};

const dateArrayTransformer: ValueTransformer = {
  to: (value: string[] | null) => value,
  from: (value: Array<string | Date> | null): string[] => (value ?? []).map((date) => {
    if (typeof date === 'string') return date.slice(0, 10);
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }),
};

@Index('IDX_users_labour_search', ['labourAvailable', 'labourLatitude', 'labourLongitude'], {
  where: '"labourAvailable" = true AND "labourLatitude" IS NOT NULL AND "labourLongitude" IS NOT NULL',
})
@Index('IDX_users_tractor_live_search', ['tractorOnline', 'tractorInRepair', 'tractorLocationUpdatedAt', 'tractorCurrentLatitude', 'tractorCurrentLongitude'], {
  where: '"tractorOnline" = true AND "tractorInRepair" = false AND "tractorCurrentLatitude" IS NOT NULL AND "tractorCurrentLongitude" IS NOT NULL',
})
@Index('IDX_users_tractor_scheduled_search', ['tractorServiceMode', 'tractorInRepair', 'labourLatitude', 'labourLongitude'], {
  where: '"tractorServiceMode" IS NOT NULL AND "tractorInRepair" = false AND ("labourLatitude" IS NOT NULL OR "homeLatitude" IS NOT NULL)',
})
@Entity('users')
export class User {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ unique: true, length: 30 })
  phone!: string;

  @Column({ length: 80, default: '' })
  firstName!: string;

  @Column({ length: 80, default: '' })
  lastName!: string;

  @Column({ type: 'varchar', length: 254, nullable: true })
  email!: string | null;

  @Column({ type: 'text', default: '' })
  homeAddress!: string;

  @Column({ type: 'text', nullable: true })
  homeAddressMapLink!: string | null;

  @Column({ type: 'double precision', nullable: true })
  homeLatitude!: number | null;

  @Column({ type: 'double precision', nullable: true })
  homeLongitude!: number | null;

  @Column({ type: 'text', nullable: true })
  profileImageUrl!: string | null;

  @Column({ type: 'text', array: true, default: () => "'{}'" })
  roles!: Array<'farmer' | 'labour' | 'sprayer'>;

  @Column({ type: 'varchar', length: 5, default: 'en' })
  preferredLanguage!: 'en' | 'te';

  @Column({ type: 'boolean', default: false })
  onboardingComplete!: boolean;

  @Column({ type: 'text', array: true, default: () => "'{}'" })
  labourSkills!: string[];

  @Column({ type: 'text', default: '' })
  labourArea!: string;

  @Column({ type: 'integer', nullable: true })
  labourDailyRate!: number | null;

  @Column({ type: 'integer', nullable: true })
  labourTravelRadius!: number | null;

  @Column({ type: 'double precision', nullable: true })
  labourLatitude!: number | null;

  @Column({ type: 'double precision', nullable: true })
  labourLongitude!: number | null;

  @Column({ type: 'boolean', default: false })
  labourAvailable!: boolean;

  @Column({ type: 'date', array: true, default: () => "'{}'", transformer: dateArrayTransformer })
  labourAvailableDates!: string[];

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  labourAvailablePeopleByDate!: Record<string, number>;

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  labourWorkPreferencesByDate!: Record<string, { workTypes: string[]; expectedPay: number | null }>;

  @Column({ type: 'varchar', length: 10, default: 'full_day' })
  labourShift!: 'morning' | 'full_day';

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  farms!: FarmLocation[];

  @Column({ type: 'varchar', length: 20, nullable: true })
  tractorServiceMode!: 'tractor_driver' | 'driver_only' | null;

  @Column({ type: 'boolean', default: false })
  tractorOnline!: boolean;

  @Column({ type: 'varchar', length: 5, default: '00:00' })
  tractorOnlineStartTime!: string;

  @Column({ type: 'varchar', length: 5, default: '24:00' })
  tractorOnlineEndTime!: string;

  @Column({ type: 'date', array: true, default: () => "'{}'", transformer: dateArrayTransformer })
  tractorAvailableDates!: string[];

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  tractorManualBlocks!: TractorManualBlock[];

  @Column({ type: 'integer', default: 30 })
  tractorTravelBufferMinutes!: number;

  @Column({ type: 'boolean', default: false })
  tractorInRepair!: boolean;

  @Column({ type: 'double precision', nullable: true })
  tractorCurrentLatitude!: number | null;

  @Column({ type: 'double precision', nullable: true })
  tractorCurrentLongitude!: number | null;

  @Column({ type: 'timestamptz', nullable: true })
  tractorLocationUpdatedAt!: Date | null;

  @Column({ type: 'varchar', length: 80, default: '' })
  tractorBrand!: string;

  @Column({ type: 'varchar', length: 120, default: '' })
  tractorModel!: string;

  @Column({ type: 'varchar', length: 20, default: '' })
  tractorHorsepower!: string;

  @Column({ type: 'text', array: true, default: () => "'{}'" })
  tractorAttachments!: string[];

  @Column({ type: 'varchar', length: 10, nullable: true })
  tractorRateType!: 'hour' | 'acre' | 'day' | null;

  @Column({ type: 'integer', nullable: true })
  tractorRate!: number | null;

  @Column({ type: 'integer', nullable: true })
  tractorTravelRadius!: number | null;

  @Column({ type: 'varchar', length: 20, default: 'not_added' })
  tractorLicenceStatus!: 'not_added' | 'pending' | 'approved';

  @Column({ type: 'varchar', length: 20, default: 'not_added' })
  tractorIdStatus!: 'not_added' | 'pending' | 'approved';

  @CreateDateColumn()
  createdAt!: Date;

  @Column({ type: 'timestamptz', nullable: true })
  lastLoginAt!: Date | null;

  @Column({ type: 'integer', default: 0 })
  sessionVersion!: number;
}
import type { TractorManualBlock } from '../common/tractor-manual-block';
