import { Controller, Get, NotFoundException, Param, Query, Res, StreamableFile } from '@nestjs/common';
import type { Response } from 'express';
import { Public } from '../auth/public.decorator';
import { MediaService } from './media.service';

@Controller('media')
export class MediaController {
  constructor(private readonly media: MediaService) {}

  @Public()
  @Get(':bucket/:fileName')
  async getMedia(
    @Param('bucket') bucket: string,
    @Param('fileName') fileName: string,
    @Query('expires') expires: string,
    @Query('signature') signature: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    const resolved = this.media.resolveSignedMedia(bucket, fileName, expires, signature);
    if (!await this.media.fileExists(resolved.filePath)) throw new NotFoundException('Media file not found.');
    response.setHeader('Cache-Control', 'private, max-age=300');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    return new StreamableFile(this.media.createReadStream(resolved.filePath), { type: resolved.mimeType, disposition: 'inline' });
  }
}
