import { BadRequestException, Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, UploadedFile, UseInterceptors } from '@nestjs/common';
import { AuthenticatedRequest } from '../auth/auth.guard';
import { assertSelf } from '../auth/authorization';
import { FileInterceptor } from '@nestjs/platform-express';
import { join } from 'node:path';
import { getImageExtension } from '../image-upload';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { UpdateTractorLocationDto } from './dto/update-tractor-location.dto';
import { UsersService } from './users.service';
import { allowedFarmWorkSkills } from '../workers/farm-work-skills';
import { TRACTOR_BRANDS, TRACTOR_MODELS_BY_BRAND } from './tractor-models';
import { getIdempotencyKey, IdempotencyService } from '../requests/idempotency.service';
import { MediaService } from '../media/media.service';
import { CreateTractorManualBlockDto } from './dto/create-tractor-manual-block.dto';

@Controller('users')
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    private readonly idempotency: IdempotencyService,
    private readonly media: MediaService,
  ) {}

  @Get('tractor-models')
  getTractorModels(@Query('brand') brand?: string) {
    const selectedBrand = this.findBrand(brand);
    const models = selectedBrand ? TRACTOR_MODELS_BY_BRAND[selectedBrand] : [];
    return [...models, { name: 'Other model', horsepower: '' }];
  }

  @Get('tractor-brands')
  getTractorBrands() {
    return TRACTOR_BRANDS.map((name) => ({ name }));
  }

  private findBrand(value?: string): string | undefined {
    const normalizedBrand = value?.trim().toLowerCase();
    return Object.keys(TRACTOR_MODELS_BY_BRAND).find((name) => name.toLowerCase() === normalizedBrand);
  }

  @Get(':id')
  async findProfile(@Param('id') id: string, @Req() request: AuthenticatedRequest) {
    assertSelf(request.user.id, id);
    return this.toProfileResponse(await this.usersService.findProfile(id));
  }

  @Patch(':id')
  async updateProfile(@Param('id') id: string, @Body() input: UpdateProfileDto, @Req() request: AuthenticatedRequest) {
    assertSelf(request.user.id, id);
    return this.idempotency.execute({
      userId: request.user.id,
      scope: 'profile.update',
      key: getIdempotencyKey(request),
      payload: { id, input },
      action: async () => this.toProfileResponse(await this.usersService.updateProfile(id, input)),
    });
  }

  @Post(':id/tractor-manual-blocks')
  async addTractorManualBlock(@Param('id') id: string, @Body() input: CreateTractorManualBlockDto, @Req() request: AuthenticatedRequest) {
    assertSelf(request.user.id, id);
    return this.idempotency.execute({
      userId: id, scope: 'tractor.manual.add', key: getIdempotencyKey(request), payload: input,
      action: () => this.usersService.addTractorManualBlock(id, input),
    });
  }

  @Delete(':id/tractor-manual-blocks/:blockId')
  async removeTractorManualBlock(@Param('id') id: string, @Param('blockId') blockId: string, @Req() request: AuthenticatedRequest) {
    assertSelf(request.user.id, id);
    return this.idempotency.execute({
      userId: id, scope: 'tractor.manual.remove', key: getIdempotencyKey(request), payload: { blockId },
      action: () => this.usersService.removeTractorManualBlock(id, blockId),
    });
  }

  @Post(':id/tractor-location')
  async updateTractorLocation(@Param('id') id: string, @Body() input: UpdateTractorLocationDto, @Req() request: AuthenticatedRequest) {
    assertSelf(request.user.id, id);
    return this.idempotency.execute({
      userId: request.user.id,
      scope: 'tractor.location',
      key: getIdempotencyKey(request),
      payload: { id, input },
      action: async () => {
        await this.usersService.updateTractorLocation(id, input);
        return { updated: true };
      },
    });
  }

  @Delete(':id')
  async deleteAccount(@Param('id') id: string, @Req() request: AuthenticatedRequest) {
    assertSelf(request.user.id, id);
    return this.idempotency.execute({
      userId: request.user.id,
      scope: 'account.delete',
      key: getIdempotencyKey(request),
      payload: { id },
      action: async () => {
        await this.usersService.deleteAccount(id);
        return { deleted: true };
      },
    });
  }

  private toProfileResponse(user: Awaited<ReturnType<UsersService['findProfile']>>) {
    const {
      labourLatitude,
      labourLongitude,
      tractorCurrentLatitude,
      tractorCurrentLongitude,
      tractorLocationUpdatedAt,
      sessionVersion,
      ...profile
    } = user;
    void tractorCurrentLatitude;
    void tractorCurrentLongitude;
    void tractorLocationUpdatedAt;
    void sessionVersion;
    return {
      ...profile,
      labourSkills: allowedFarmWorkSkills(profile.labourSkills),
      profileImageUrl: this.media.toClientUrl(profile.profileImageUrl),
      labourLatitude: null,
      labourLongitude: null,
      labourLocationSet: labourLatitude !== null && labourLongitude !== null,
    };
  }

  @Post(':id/profile-image')
  @UseInterceptors(FileInterceptor('file', {
    dest: join(__dirname, '..', '..', 'private-media', 'profile-images'),
    limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 10, parts: 12 },
    fileFilter: (_request, file, callback) => {
      if (!getImageExtension(file.mimetype)) {
        callback(new BadRequestException('Upload a JPEG, PNG, WebP, or HEIC image.'), false);
        return;
      }
      callback(null, true);
    },
  }))
  async uploadProfileImage(
    @Param('id') id: string,
    @UploadedFile() file: { path: string; mimetype: string } | undefined,
    @Req() request: AuthenticatedRequest,
  ) {
    assertSelf(request.user.id, id);
    if (!file) throw new BadRequestException('Choose an image to upload.');
    const key = await this.media.storeUploadedFile(file.path, 'profile-images', file.mimetype);
    return { key, url: this.media.toClientUrl(key) };
  }
}
