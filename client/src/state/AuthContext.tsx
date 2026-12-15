import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from '../api';
import type { Branch, User } from '../types';

interface AuthState {
  user: User | null;
  branches: Branch[];
  loading: boolean;
  refreshProfile: () => Promise<User>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);

  const refreshProfile = useCallback(async () => {
    const response = await api.get('/auth/me');
    setUser(response.data.user);
    setBranches(response.data.branches);
    return response.data.user as User;
  }, []);

  useEffect(() => {
    let active = true;
    api.get('/auth/me')
      .catch(() => api.post('/auth/refresh').then(() => api.get('/auth/me')))
      .then((response) => {
        if (active) {
          setUser(response.data.user);
          setBranches(response.data.branches);
        }
      })
      .catch(() => {
        if (active) { setUser(null); setBranches([]); }
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const signOut = useCallback(async () => {
    try { await api.post('/auth/logout'); } finally {
      setUser(null);
      setBranches([]);
      localStorage.removeItem('restaurant_branch');
    }
  }, []);

  const value = useMemo(() => ({ user, branches, loading, refreshProfile, signOut }), [user, branches, loading, refreshProfile, signOut]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}
