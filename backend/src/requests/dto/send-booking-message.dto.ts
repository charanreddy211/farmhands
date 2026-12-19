import { IsNotEmpty, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

export class SendBookingMessageDto {
  @IsUUID()
  userId!: string;

  @IsString()
  @IsNotEmpty()
  @MinLength(1)
  @MaxLength(500)
  message!: string;
}
