import { createContext, useCallback, useEffect, useMemo, useState } from 'react';
import { authApi } from '../api/auth';
import { billingApi } from '../api/billing';
import { setAuthToken, setUnauthorizedHandler } from '../api/client';

export const AuthContext = createContext(null);

const initialState = {
  token: null,
  user: null,
  tenant: null,
  subscription: null,
  plan: null,
  // Last known Razorpay order info ({ orderId, amount, currency, keyId }).
  // Only ever populated right after register-company or create-order — the
  // backend never returns this from GET /auth/me.
  order: null,
};

/**
 * Holds the JWT and hydrated user/tenant/subscription/plan state in memory
 * only (React state) — deliberately never localStorage/sessionStorage, so a
 * hard page refresh logs the user out. This is an accepted tradeoff (see
 * assignment brief / docs/ARCHITECTURE.md §8 Ambiguities Resolved #10), not
 * a bug — do not "fix" it by persisting the token.
 *
 * This context is the ONLY place tenant/plan/feature info is read from for
 * UI decisions (nav, route guards). It is always sourced from the backend
 * (register-company / login+me / GET /auth/me) — never invented or trusted
 * from client input. Route guards built on this context are UX only; the
 * backend remains the real authorization boundary (see routes/*.jsx).
 */
export function AuthProvider({ children }) {
  const [state, setState] = useState(initialState);
  // Distinguishes "we haven't tried anything yet" from "we know the user is
  // logged out" so ProtectedRoute doesn't flash a redirect during the
  // in-flight /me hydration that follows login/register.
  const [isBootstrapping, setIsBootstrapping] = useState(false);

  const clearAuth = useCallback(() => {
    setAuthToken(null);
    setState(initialState);
  }, []);

  useEffect(() => {
    // Wired once, used by the axios response interceptor on any 401 —
    // "clear auth state and redirect to /login" happens by clearing state
    // here; ProtectedRoute below is what actually performs the redirect
    // once `user` becomes null.
    setUnauthorizedHandler(clearAuth);
  }, [clearAuth]);

  const applyAuthPayload = useCallback((payload) => {
    setAuthToken(payload.token);
    setState((prev) => ({
      ...prev,
      token: payload.token,
      user: payload.user,
      tenant: payload.tenant ?? prev.tenant,
      subscription: payload.subscription ?? prev.subscription,
      plan: payload.plan ?? prev.plan,
      order: payload.order !== undefined ? payload.order : prev.order,
    }));
  }, []);

  const refreshMe = useCallback(async () => {
    const data = await authApi.me();
    setState((prev) => ({
      ...prev,
      user: data.user,
      tenant: data.tenant,
      subscription: data.subscription,
      plan: data.plan,
    }));
    return data;
  }, []);

  const login = useCallback(
    async (email, password) => {
      setIsBootstrapping(true);
      try {
        const data = await authApi.login({ email, password });
        setAuthToken(data.token);
        setState((prev) => ({ ...prev, token: data.token, user: data.user }));
        const me = await refreshMe();
        return me;
      } finally {
        setIsBootstrapping(false);
      }
    },
    [refreshMe]
  );

  const registerCompany = useCallback((payload) => {
    return authApi.registerCompany(payload).then((data) => {
      applyAuthPayload(data);
      return data;
    });
  }, [applyAuthPayload]);

  const createOrder = useCallback(async (planId) => {
    const data = await billingApi.createOrder(planId);
    setState((prev) => ({ ...prev, order: data.order }));
    return data.order;
  }, []);

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } catch {
      // Best-effort — even if the network call fails, clear local state so
      // the user is logged out on this device regardless.
    }
    clearAuth();
  }, [clearAuth]);

  const value = useMemo(
    () => ({
      ...state,
      isAuthenticated: Boolean(state.token && state.user),
      isBootstrapping,
      login,
      registerCompany,
      createOrder,
      refreshMe,
      logout,
      clearAuth,
    }),
    [state, isBootstrapping, login, registerCompany, createOrder, refreshMe, logout, clearAuth]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
