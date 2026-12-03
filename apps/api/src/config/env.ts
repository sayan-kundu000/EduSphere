import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().optional(),
  API_PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_MODE: z.enum(['postgres', 'pglite', 'memory']).default('pglite'),
  DATABASE_SSL: z.enum(['true', 'false']).default('false'),
  SEED_ON_BOOT: z.enum(['true', 'false']).default('false'),
  PGLITE_DATA_DIR: z.string().default(path.resolve(__dirname, '../../data/pgdata')),
  DATABASE_URL: z.string().default('postgresql://edusphere:edusphere_local@localhost:5432/edusphere'),
  REDIS_MODE: z.enum(['redis', 'embedded']).default('embedded'),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  CORS_ORIGINS: z.string().default('http://localhost:3000,http://127.0.0.1:3000'),
  JWT_ACCESS_SECRET: z.string().min(16).default('edusphere-dev-access-secret-min-32-chars'),
  JWT_REFRESH_SECRET: z.string().min(16).default('edusphere-dev-refresh-secret-min-32-chars'),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_IN: z.string().default('7d'),
  CERTIFICATE_HMAC_SECRET: z.string().min(12).default('edusphere-cert-hmac-secret-dev-only'),
  VIDEO_SIGNING_SECRET: z.string().min(12).default('edusphere-video-signing-secret-dev'),
  PAYMENT_WEBHOOK_SECRET: z.string().min(12).default('edusphere-payment-webhook-secret-dev'),
  ANALYTICS_SERVICE_URL: z
    .string()
    .transform((raw) => {
      const v = raw.trim();
      if (!v) return 'http://127.0.0.1:8000';
      if (v.startsWith('http://') || v.startsWith('https://')) return v;
      const isLocalOrPort = v.startsWith('localhost') || v.startsWith('127.0.0.1') || v.includes(':');
      return isLocalOrPort && !v.includes('.onrender.com') ? `http://${v}` : `https://${v}`;
    })
    .pipe(z.string().url())
    .default('http://127.0.0.1:8000'),
  ANALYTICS_INTERNAL_TOKEN: z.string().default(''),
  STORAGE_LOCAL_DIR: z.string().default(path.resolve(__dirname, '../../storage')),
  MAX_UPLOAD_MB: z.coerce.number().int().positive().default(25),
});

export type AppEnv = z.infer<typeof EnvSchema>;

export function loadEnv(): AppEnv {
  return EnvSchema.parse(process.env);
}

export const env = loadEnv();
