import { createAuthStore, type AuthState } from '@danbro96/lupira-expo-oidc/authStore';
import { hasAudience } from '@danbro96/lupira-expo-oidc/oidc';
import { detach, logDebug } from '@danbro96/lupira-expo-diagnostics/log';
import { setSentryUser } from '@danbro96/lupira-expo-diagnostics/sentryUser';
import { DEFAULT_API_URL, DEFAULT_AUTH_MODE } from '../config';
import { oidc } from '../data/auth/oidc';
import { getDb } from '../data/db/expoDb';
import { wipeUploadQueue } from '../data/photoQueue';
import { queryClient } from './queryClient';

export const useAuth = createAuthStore({
  keyPrefix: 'lupira.photos',
  defaultApiUrl: DEFAULT_API_URL,
  defaultAuthMode: DEFAULT_AUTH_MODE,
  oidc,
  log: logDebug,
  onAccountChange: async () => {
    queryClient.clear();
    const db = await getDb();
    await db.exclusive(wipeUploadQueue);
  },
});

useAuth.subscribe((s, prev) => { if (s.user?.sub !== prev.user?.sub) detach(setSentryUser(s.user?.sub ?? null), 'sentry:user'); });

export const geoReady = (s: Pick<AuthState, 'authMode' | 'token'>) => s.authMode === 'dev' || hasAudience(s.token, 'lupira-geo');

export const useGeoReady = () => useAuth(geoReady);
