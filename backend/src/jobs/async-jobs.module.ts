import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AsyncJob } from './async-job.entity';
import { AsyncJobsService } from './async-jobs.service';

@Global()
@Module({
  imports: [TypeOrmModule.forFeature([AsyncJob])],
  providers: [AsyncJobsService],
  exports: [AsyncJobsService],
})
export class AsyncJobsModule {}
