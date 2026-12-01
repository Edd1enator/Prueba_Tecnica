import {
  BadRequestException,
  Controller,
  Delete,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuthUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RegistrationResponseDto } from './dto/registration-response.dto';
import { RegistrationsService } from './registrations.service';

const registrationIdPipe = new ParseIntPipe({
  exceptionFactory: () => new BadRequestException('El id de la inscripción debe ser un número'),
});

const activityIdPipe = new ParseIntPipe({
  exceptionFactory: () => new BadRequestException('El id de la actividad debe ser un número'),
});

@ApiTags('Registrations')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller()
export class RegistrationsController {
  constructor(private readonly registrations: RegistrationsService) {}

  @Post('activities/:id/registrations')
  @HttpCode(201)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Inscribe al usuario de la sesión en una actividad',
    description:
      'Valida la ventana de inscripción, evita la inscripción doble y reserva el cupo de forma ' +
      'atómica, por lo que nunca se supera la capacidad aunque lleguen peticiones simultáneas.',
  })
  @ApiParam({ name: 'id', description: 'Id de la actividad', example: 2 })
  @ApiCreatedResponse({ type: RegistrationResponseDto })
  @ApiUnauthorizedResponse({ description: 'Token ausente, inválido o vencido' })
  @ApiNotFoundResponse({ description: 'ACTIVITY_NOT_FOUND: la actividad no existe' })
  @ApiConflictResponse({
    description: 'ALREADY_REGISTERED: ya hay una inscripción activa. ACTIVITY_FULL: no quedan cupos',
  })
  @ApiUnprocessableEntityResponse({
    description:
      'ACTIVITY_CANCELED, REGISTRATION_NOT_OPEN o REGISTRATION_CLOSED según el estado de la actividad',
  })
  @ApiTooManyRequestsResponse({ description: 'Se superó el límite de peticiones' })
  register(
    @Param('id', activityIdPipe) activityId: number,
    @CurrentUser() user: AuthUser,
  ): Promise<RegistrationResponseDto> {
    return this.registrations.register(user.id, activityId);
  }

  @Delete('registrations/:id')
  @HttpCode(204)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Cancela una inscripción y libera el cupo',
    description:
      'Puede cancelarla su dueño o un organizador de la unidad de la actividad. La inscripción ' +
      'queda como CANCELED (no se borra) y el cupo se libera de forma atómica, una sola vez ' +
      'aunque lleguen cancelaciones simultáneas. No se puede cancelar una vez que la actividad comenzó.',
  })
  @ApiParam({ name: 'id', description: 'Id de la inscripción', example: 15 })
  @ApiNoContentResponse({ description: 'Inscripción cancelada y cupo liberado' })
  @ApiUnauthorizedResponse({ description: 'Token ausente, inválido o vencido' })
  @ApiForbiddenResponse({
    description: 'FORBIDDEN_REGISTRATION: no es el dueño ni organizador de la unidad',
  })
  @ApiNotFoundResponse({ description: 'REGISTRATION_NOT_FOUND: la inscripción no existe' })
  @ApiConflictResponse({ description: 'REGISTRATION_ALREADY_CANCELED: ya estaba cancelada' })
  @ApiUnprocessableEntityResponse({
    description: 'ACTIVITY_ALREADY_STARTED: la actividad ya comenzó',
  })
  @ApiTooManyRequestsResponse({ description: 'Se superó el límite de peticiones' })
  async cancel(
    @Param('id', registrationIdPipe) registrationId: number,
    @CurrentUser() user: AuthUser,
  ): Promise<void> {
    await this.registrations.cancel(registrationId, user);
  }
}
