import { createContext, useCallback, useEffect, useMemo, useState } from 'react';
import { authApi } from '../api/auth';
import { billingApi } from '../api/billing';
import { getStoredToken, setAuthToken, setUnauthorizedHandler } from '../api/client';

export const AuthContext = createContext(null);

const initialState = {
  token: null,
  user: null,
  tenant: null,
  subscription: null,
  plan: null,
  // Last known Razorpay order info ({ orderId, amount, currency, keyId }),
  // plus the `planId` it was created for. Only ever populated right after
  // register-company or create-order — the backend never returns this from
  // GET /auth/me.
  //
  // `planId` is added client-side (the backend response carries only the
  // four Razorpay fields) because PaymentPage must be able to tell whether
  // the order it is holding is for the plan being bought. On a plan change
  // the previous order is still in state but belongs to the OLD plan —
  // paying with it would charge the wrong amount.
  order: null,
};

/**
 * Holds the JWT and hydrated user/tenant/subscription/plan state in React
 * state, mirrored to sessionStorage (see api/client.js) so a reload/new-tab
 * doesn't silently log the user out. Tenant-less localStorage was avoided on
 * purpose — sessionStorage clears when the tab/window closes, a deliberate
 * middle ground between "logged out on every reload" (the original design,
 * changed after real usability feedback) and "logged in forever on this
 * machine."
 *
 * A stored token is never trusted blindly: the bootstrap effect below
 * re-validates it against the server (GET /auth/me) before treating the
 * session as real, exactly like a fresh login would.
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
  // logged out" so ProtectedRoute/RootRedirect don't flash a login redirect
  // or the marketing page during the in-flight /me hydration that follows
  // login/register, OR — the case this now also covers — while a stored
  // token from a previous session is being re-validated on first load.
  const [isBootstrapping, setIsBootstrapping] = useState(() => Boolean(getStoredToken()));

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

  useEffect(() => {
    // On first load, re-validate any token left over from a previous
    // session in this tab. A missing/expired/tampered token fails GET
    // /auth/me with a 401, which the interceptor above already routes to
    // clearAuth() — the catch here just guards a non-401 failure (e.g. the
    // backend being briefly unreachable) so bootstrapping can't hang forever.
    const stored = getStoredToken();
    if (!stored) {
      setIsBootstrapping(false);
      return;
    }
    setAuthToken(stored);
    setState((prev) => ({ ...prev, token: stored }));
    authApi
      .me()
      .then((data) => {
        setState((prev) => ({ ...prev, user: data.user, tenant: data.tenant, subscription: data.subscription, plan: data.plan }));
      })
      .catch(() => {
        clearAuth();
      })
      .finally(() => setIsBootstrapping(false));
    // Intentionally runs once on mount only — not on every clearAuth
    // identity change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const applyAuthPayload = useCallback((payload) => {
    setAuthToken(payload.token);
    setState((prev) => ({
      ...prev,
      token: payload.token,
      user: payload.user,
      tenant: payload.tenant ?? prev.tenant,
      subscription: payload.subscription ?? prev.subscription,
      plan: payload.plan ?? prev.plan,
      order:
        payload.order !== undefined
          ? payload.order && { ...payload.order, planId: payload.plan?._id }
          : prev.order,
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
    // Tag the order with the plan it was created for — see `order` in
    // initialState. Without this a stale order from a previous plan is
    // indistinguishable from a fresh one for the plan now being bought.
    const order = { ...data.order, planId };
    setState((prev) => ({ ...prev, order }));
    return order;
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
