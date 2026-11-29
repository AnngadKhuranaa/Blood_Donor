import 'dotenv/config';
import { defineConfig, env } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    // Run by `prisma migrate reset` (and `prisma db seed`). Use `npm run db:seed -- --reset` to reseed by hand.
    seed: 'tsx src/scripts/seed.ts --reset',
  },
  datasource: {
    url: env('DATABASE_URL'),
  },
});
