import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { UserPublic } from '@applymate/shared-types';
import { ApiClientError, api } from '../lib/api';

interface AuthContextValue {
  user: UserPublic | null;
  loading: boolean;
  login: (input: { email: string; password: string }) => Promise<UserPublic>;
  register: (input: {
    email: string;
    password: string;
    displayName: string;
  }) => Promise<UserPublic>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export interface AuthProviderProps {
  children: ReactNode;
  skipInitialFetch?: boolean;
}

export function AuthProvider({ children, skipInitialFetch = false }: AuthProviderProps) {
  const [user, setUser] = useState<UserPublic | null>(null);
  const [loading, setLoading] = useState<boolean>(!skipInitialFetch);

  const refreshUser = useCallback(async () => {
    try {
      const { user: currentUser } = await api.getMe();
      setUser(currentUser);
    } catch (error) {
      if (error instanceof ApiClientError && error.status === 401) {
        setUser(null);
      } else {
        setUser(null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (skipInitialFetch) {
      return;
    }
    void refreshUser();
  }, [skipInitialFetch, refreshUser]);

  const login = useCallback(async (input: { email: string; password: string }) => {
    const session = await api.login(input);
    setUser(session.user);
    return session.user;
  }, []);

  const register = useCallback(
    async (input: { email: string; password: string; displayName: string }) => {
      const session = await api.register(input);
      setUser(session.user);
      return session.user;
    },
    [],
  );

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } finally {
      setUser(null);
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ user, loading, login, register, logout, refreshUser }),
    [user, loading, login, register, logout, refreshUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
