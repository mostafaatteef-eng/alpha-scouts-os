import { z } from 'zod';

/**
 * Vite inlines VITE_* into the browser bundle, so only the URL and the anon key
 * belong here. The anon key is public by design; row level security protects the data.
 */
export const authEnvSchema = z.object({
  VITE_SUPABASE_URL: z.string().url().optional(),
  VITE_SUPABASE_ANON_KEY: z.string().min(20).optional(),
  // The functions gateway refuses the legacy anon JWT as an `apikey`. The publishable key is the
  // public key that gateway accepts; it is public for the same reason the anon key is.
  VITE_SUPABASE_PUBLISHABLE_KEY: z.string().min(20).optional(),
});

export type AuthEnv = z.infer<typeof authEnvSchema>;

export function readAuthEnv(source: Record<string, unknown> = import.meta.env as Record<string, unknown>): AuthEnv {
  return authEnvSchema.parse({
    VITE_SUPABASE_URL: source['VITE_SUPABASE_URL'] || undefined,
    VITE_SUPABASE_ANON_KEY: source['VITE_SUPABASE_ANON_KEY'] || undefined,
    VITE_SUPABASE_PUBLISHABLE_KEY: source['VITE_SUPABASE_PUBLISHABLE_KEY'] || undefined,
  });
}

export function isAuthConfigured(env: AuthEnv): boolean {
  return Boolean(env.VITE_SUPABASE_URL && env.VITE_SUPABASE_ANON_KEY);
}
