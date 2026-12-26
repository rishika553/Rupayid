'use client';

import type { ReactNode } from 'react';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { apiClient, requireApi } from '@/lib/api-client';
import { clearAuth, readAuth, writeAuth } from '@/lib/auth-storage';
import type { CustomerUser } from '@/lib/types';
import { useToast } from '@/components/ui/toaster';

export type GooglePreview = { exists: boolean; email: string; firstName: string; lastName: string };
type GoogleSignUp = { referralCode?: string; firstName?: string; lastName?: string };

type AuthTokens = {
  accessToken: string;
  refreshToken: string;
  user: CustomerUser;
};

interface AuthContextValue {
  user: CustomerUser | null;
  isReady: boolean;
  isAuthenticated: boolean;
  sessionUnavailable: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  createAccount: (input: {
    firstName: string;
    lastName?: string;
    email: string;
    password: string;
    referralCode?: string;
  }) => Promise<void>;
  /** Who the Google account belongs to. Creates nothing. */
  previewGoogle: (idToken: string) => Promise<GooglePreview>;
  signInWithGoogle: (idToken: string, signUp?: GoogleSignUp) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const { toast } = useToast();
  const [user, setUser] = useState<CustomerUser | null>(null);
  const [isReady, setIsReady] = useState(false);
  const [sessionUnavailable, setSessionUnavailable] = useState(false);

  const applySession = useCallback((data: AuthTokens, message: string) => {
    writeAuth({ accessToken: data.accessToken, refreshToken: data.refreshToken });
    apiClient.setTokens(data);
    setUser(data.user);
    setSessionUnavailable(false);
    toast({ title: message, description: 'Welcome to RupayAid.' });
  }, [toast]);

  const refreshUser = useCallback(async () => {
    const tokens = readAuth();
    if (!tokens) {
      setSessionUnavailable(false);
      setUser(null);
      apiClient.setTokens(null);
      return;
    }
    apiClient.setTokens(tokens);
    const response = await apiClient.get<CustomerUser>('/auth/me');
    if (response.success && response.data) {
      setSessionUnavailable(false);
      setUser(response.data);
    } else if (response.status === 401 || response.status === 403) {
      setSessionUnavailable(false);
      clearAuth();
      apiClient.setTokens(null);
      setUser(null);
    } else {
      setSessionUnavailable(true);
    }
  }, []);

  useEffect(() => {
    void refreshUser().finally(() => setIsReady(true));
  }, [refreshUser]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      const data = await requireApi(apiClient.post<AuthTokens>('/auth/login', { email, password }));
      applySession(data, 'Signed in');
    },
    [applySession],
  );

  const createAccount = useCallback(
    async (input: {
      firstName: string;
      lastName?: string;
      email: string;
      password: string;
      referralCode?: string;
    }) => {
      const data = await requireApi(
        apiClient.post<AuthTokens>('/auth/register', {
          firstName: input.firstName,
          lastName: input.lastName || undefined,
          email: input.email,
          password: input.password,
          referralCode: input.referralCode || undefined,
        }),
      );
      applySession(data, 'Account created');
    },
    [applySession],
  );

  const previewGoogle = useCallback(
    (idToken: string) => requireApi(apiClient.post<GooglePreview>('/auth/google/preview', { idToken })),
    [],
  );

  const signInWithGoogle = useCallback(
    async (idToken: string, signUp?: GoogleSignUp) => {
      const data = await requireApi(
        apiClient.post<AuthTokens>('/auth/google', {
          idToken,
          referralCode: signUp?.referralCode || undefined,
          firstName: signUp?.firstName || undefined,
          // An empty last name is kept, so Google's one is not put back.
          lastName: signUp?.lastName,
        }),
      );
      applySession(data, signUp ? 'Account created' : 'Signed in');
    },
    [applySession],
  );

  const logout = useCallback(async () => {
    try {
      await apiClient.post('/auth/logout');
    } catch {
      // still clear local session
    }
    clearAuth();
    apiClient.setTokens(null);
    setUser(null);
    setSessionUnavailable(false);
    toast({ title: 'Signed out' });
  }, [toast]);

  const value = useMemo(
    () => ({
      user,
      isReady,
      isAuthenticated: Boolean(user),
      sessionUnavailable,
      signIn,
      createAccount,
      previewGoogle,
      signInWithGoogle,
      logout,
      refreshUser,
    }),
    [user, isReady, sessionUnavailable, signIn, createAccount, previewGoogle, signInWithGoogle, logout, refreshUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
