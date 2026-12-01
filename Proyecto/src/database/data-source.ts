import 'dotenv/config';
import { DataSource } from 'typeorm';
import { buildDbOptions } from '../config/database.config';

// Lo usa el CLI de TypeORM (migration:run / migration:revert).
export default new DataSource(buildDbOptions());
