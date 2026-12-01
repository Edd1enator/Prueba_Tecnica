import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { DataSource } from 'typeorm';

@ApiTags('Health')
@Controller('health')
export class AppController {
  constructor(private readonly dataSource: DataSource) {}

  @Get()
  @ApiOperation({ summary: 'Estado de la API y de la conexión con SQL Server' })
  async check() {
    await this.dataSource.query('SELECT 1');
    return { status: 'ok' };
  }
}
