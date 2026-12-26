import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../users/user.entity';
import { SaveLabourGroupDto } from './dto/save-labour-group.dto';
import { LabourGroup } from './labour-group.entity';
import { labourGroupCapacity } from './group-capacity';

@Injectable()
export class GroupsService {
  constructor(
    @InjectRepository(LabourGroup) private readonly groups: Repository<LabourGroup>,
    @InjectRepository(User) private readonly users: Repository<User>,
  ) {}

  async suggestName(leaderId: string) {
    const leader = await this.requireLabourLeader(leaderId);
    const baseName = this.groupNameFromProfile(leader.firstName, leader.labourArea || leader.homeAddress);
    return { name: await this.nextSuggestedName(baseName, leaderId) };
  }

  async findForLeader(leaderId: string) {
    await this.requireLabourLeader(leaderId);
    const group = await this.groups.findOne({ where: { leaderId } });
    return group ? {
      ...group,
      availableMemberNames: group.availableMemberNames ?? group.memberNames,
      size: labourGroupCapacity(group),
    } : null;
  }

  async save(leaderId: string, input: SaveLabourGroupDto) {
    await this.requireLabourLeader(leaderId);
    if (!input.name.trim()) throw new BadRequestException('Enter a group name.');
    const memberNames = input.memberNames.map((name) => name.trim()).filter(Boolean);
    if (memberNames.length !== input.memberNames.length) {
      throw new BadRequestException('Remove blank names from the group roster before saving.');
    }
    if (new Set(memberNames.map((name) => name.toLocaleLowerCase())).size !== memberNames.length) {
      throw new BadRequestException('Each group member must have a unique name.');
    }
    const activeNames = input.availableMemberNames ?? memberNames;
    const memberNameSet = new Set(memberNames.map((memberName) => memberName.toLocaleLowerCase()));
    if (activeNames.some((memberName) => !memberNameSet.has(memberName.trim().toLocaleLowerCase()))) {
      throw new BadRequestException('Only names on your group roster can be marked ready to work.');
    }
    const availableMemberNames = memberNames.filter((memberName) =>
      activeNames.some((activeName) => activeName.trim().toLocaleLowerCase() === memberName.toLocaleLowerCase()));
    const existingGroup = await this.groups.findOne({ where: { leaderId } });
    const group = await this.groups.save(this.groups.create({
      leaderId,
      // Keep an existing custom name, but make a new or colliding name unique
      // across all labour groups (for example, hyd-group-1, hyd-group-2).
      name: await this.uniqueName(input.name.trim(), leaderId, existingGroup?.name),
      memberNames,
      availableMemberNames,
      workAsGroup: input.workAsGroup ?? true,
    }));
    return { ...group, size: labourGroupCapacity(group) };
  }

  private groupNameFromProfile(firstName: string, area: string): string {
    const locality = area
      .split(',')
      .map((part) => part.trim())
      .find((part) => part.length >= 2 && !/[0-9+]/.test(part));
    const source = locality || firstName.trim() || 'my';
    const slug = source
      .toLocaleLowerCase()
      .replace(/[^\p{Letter}\p{Number}]+/gu, '-')
      .replace(/^-+|-+$/g, '');
    return `${slug || 'my'}-group`;
  }

  private async uniqueName(requestedName: string, leaderId: string, currentName?: string): Promise<string> {
    const baseName = requestedName.trim();
    if (currentName && currentName.trim().toLocaleLowerCase() === baseName.toLocaleLowerCase()) return currentName.trim();

    const groups = await this.groups.find({ select: { leaderId: true, name: true } });
    const usedNames = new Set(
      groups
        .filter((group) => group.leaderId !== leaderId)
        .map((group) => group.name.trim().toLocaleLowerCase()),
    );
    if (!usedNames.has(baseName.toLocaleLowerCase())) return baseName;

    let suffix = 1;
    while (usedNames.has(`${baseName}-${suffix}`.toLocaleLowerCase())) suffix += 1;
    return `${baseName}-${suffix}`;
  }

  private async nextSuggestedName(baseName: string, leaderId: string): Promise<string> {
    const groups = await this.groups.find({ select: { leaderId: true, name: true } });
    const usedNames = new Set(
      groups
        .filter((group) => group.leaderId !== leaderId)
        .map((group) => group.name.trim().toLocaleLowerCase()),
    );
    let suffix = 1;
    while (usedNames.has(`${baseName}-${suffix}`.toLocaleLowerCase())) suffix += 1;
    return `${baseName}-${suffix}`;
  }

  private async requireLabourLeader(leaderId: string): Promise<User> {
    const user = await this.users.findOne({ where: { id: leaderId } });
    if (!user) throw new NotFoundException('Worker profile not found.');
    if (!user.roles.includes('labour')) throw new ForbiddenException('Only worker profiles can manage a work group.');
    return user;
  }
}
