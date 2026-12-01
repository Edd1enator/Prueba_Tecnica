import { ApiProperty } from '@nestjs/swagger';
import { RegistrationStatus } from '../../common/enums';

export class RegistrationResponseDto {
  @ApiProperty({ example: 15 })
  id: number;

  @ApiProperty({ example: 2 })
  activityId: number;

  @ApiProperty({ example: 7 })
  userId: number;

  @ApiProperty({ enum: RegistrationStatus, example: RegistrationStatus.ACTIVE })
  status: RegistrationStatus;

  @ApiProperty({ example: '2026-12-01T15:30:00.000Z' })
  createdAt: Date;
}
