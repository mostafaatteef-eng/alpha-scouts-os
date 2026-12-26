import { isAuthConfigured, readAuthEnv } from './env';
import { SupabaseAuthProvider } from './supabase';
import { UnconfiguredAuthProvider } from './unconfigured';
import type { AuthProvider } from './provider';

let cached: AuthProvider | null = null;

/**
 * Chooses the provider from configuration: Supabase when a URL and anon key are
 * present, the refusing stub otherwise. The stub keeps the test suite offline
 * and guarantees the application can never appear signed in without a provider.
 */
export function getAuthProvider(): AuthProvider {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseAuthProvider(env) : new UnconfiguredAuthProvider();
  return cached;
}

/** Test seam: replace the provider without touching the environment. */
export function setAuthProvider(provider: AuthProvider | null): void {
  cached = provider;
}
