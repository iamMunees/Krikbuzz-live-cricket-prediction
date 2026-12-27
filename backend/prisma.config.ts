import 'dotenv/config';
import { defineConfig, env } from 'prisma/config';

// Prefer Neon's direct (unpooled) connection string for migrations; fall back to DATABASE_URL locally.
const migrationDatabaseUrl = process.env.DATABASE_URL_UNPOOLED?.trim() || env('DATABASE_URL');

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url: migrationDatabaseUrl,
  },
});
