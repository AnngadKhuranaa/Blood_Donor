import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    // Run by `prisma migrate reset` (and `prisma db seed`). Use `npm run db:seed -- --reset` to reseed by hand.
    seed: 'tsx src/scripts/seed.ts --reset',
  },
  datasource: {
    // Plain process.env, not env(): env() throws when unset, which breaks `prisma generate` (runs on
    // npm install) in places with no database, like the Vercel build and the Docker build stage.
    // migrate/studio still fail loudly without it.
    url: process.env.DATABASE_URL,
  },
});
