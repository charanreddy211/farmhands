export const FARM_WORK_SKILLS = [
  'Seed sowing',
  'Weeding (removing weeds)',
  'Applying fertilizer',
  'Harvesting crops',
  'Other farm work',
] as const;

const FARM_WORK_SKILL_SET = new Set<string>(FARM_WORK_SKILLS);

export function allowedFarmWorkSkills(skills: string[] | null | undefined): string[] {
  return (skills ?? []).filter((skill) => FARM_WORK_SKILL_SET.has(skill));
}
