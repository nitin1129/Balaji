import { z } from 'zod';

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  // only the tests need this one; a live server has no test database
  TEST_DATABASE_URL: z.string().min(1).optional().or(z.literal('').transform(() => undefined)),
  AUTH_SECRET: z.string().min(1),
  APP_URL: z.string().url(),
  UPLOAD_DIR: z.string().min(1),
  // the key Hostinger's cron sends to GET /api/cron/sweep (header x-cron-key); unset, that address is a 404
  CRON_SECRET: z.string().min(24).optional().or(z.literal('').transform(() => undefined)),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

/** Read and check the environment the first time it is needed, never at import. */
function load(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const names = parsed.error.issues.map((i) => i.path.join('.')).join(', ');
    throw new Error(`Missing or invalid environment variables: ${names}. See .env.example.`);
  }
  cached = parsed.data;
  return cached;
}

/** The validated environment. Each property read checks it on first use. */
export const env = new Proxy({} as Env, {
  get: (_target, key: string) => load()[key as keyof Env],
});
