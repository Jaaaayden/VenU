// A guest ("Continue as Guest") keeps everything on this device even when the app has a Supabase
// project: the profile, settings saves and "Delete my data" never reach the server.
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act } from 'react';
import { createRoot } from 'test-renderer';

import { ProfileProvider, useProfile } from '../profile-context';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

// A configured project with nobody signed in to it; every server call is recorded.
const mockServer = {
  invoke: jest.fn(async () => ({ data: null, error: null, response: undefined })),
  from: jest.fn(() => {
    throw new Error('a guest must not touch the profiles table');
  }),
};
jest.mock('@/lib/supabase', () => ({
  AVATAR_BUCKET: 'avatars',
  supabaseConfig: null,
  createDetachedClient: () => null,
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      signOut: async () => ({ error: null }),
    },
    functions: { invoke: (...args: unknown[]) => (mockServer.invoke as (...a: unknown[]) => unknown)(...args) },
    from: (...args: unknown[]) => (mockServer.from as (...a: unknown[]) => unknown)(...args),
    storage: { from: () => ({}) },
  },
}));

type Ctx = ReturnType<typeof useProfile>;

async function mount(): Promise<{ current: () => Ctx }> {
  let ctx: Ctx | null = null;
  function Probe() {
    ctx = useProfile();
    return null;
  }
  const root = createRoot();
  await act(async () => {
    root.render(
      <ProfileProvider>
        <Probe />
      </ProfileProvider>,
    );
  });
  return { current: () => ctx! };
}

const flush = () => act(async () => { await new Promise(r => setTimeout(r, 0)); });

describe('guest session', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    mockServer.invoke.mockClear();
    mockServer.from.mockClear();
  });

  it('signs in as a guest visitor with a local profile in the given language', async () => {
    const ctx = await mount();
    expect(ctx.current().status).toBe('signedOut');

    await act(async () => { await ctx.current().signInAsGuest('', 'es'); });

    expect(ctx.current()).toMatchObject({ status: 'ready', userId: 'local-guest', isGuest: true });
    expect(ctx.current().profile).toMatchObject({ role: 'visitor', firstName: 'Guest', appLanguage: 'es' });
    expect(mockServer.from).not.toHaveBeenCalled();
  });

  it('saves a guest’s settings to this device, keeping them on screen', async () => {
    const ctx = await mount();
    await act(async () => { await ctx.current().signInAsGuest('Rosa', 'en'); });

    await act(async () => { ctx.current().saveSettings({ notificationPrefs: { ...ctx.current().profile!.notificationPrefs, venue: false } }); });
    await flush();

    expect(ctx.current().profile?.notificationPrefs.venue).toBe(false);
    const stored = JSON.parse((await AsyncStorage.getItem('venu.profile.local-guest'))!);
    expect(stored.notification_prefs.venue).toBe(false);
    expect(mockServer.from).not.toHaveBeenCalled();
  });

  it('deletes a guest’s data on this device only, then signs out', async () => {
    const ctx = await mount();
    await act(async () => { await ctx.current().signInAsGuest('Rosa', 'en'); });

    let outcome: string | undefined;
    await act(async () => { outcome = await ctx.current().deleteAll(); });

    expect(outcome).toBe('account');
    expect(mockServer.invoke).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem('venu.profile.local-guest')).toBeNull();
    expect(await AsyncStorage.getItem('venu.guest.session')).toBeNull();
    expect(ctx.current()).toMatchObject({ status: 'signedOut', isGuest: false });
  });
});
