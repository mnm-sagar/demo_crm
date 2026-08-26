import axios from 'axios';

// Configurable backend base URL (CLAUDE.md §16 / assignment brief) — never
// hardcode the backend origin. Defaults to the local dev backend.
const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5050/api';

const api = axios.create({
  baseURL: API_URL,
});

// The JWT is held in this module-level variable (what the axios instance
// actually reads on every request) and mirrored into sessionStorage so a
// page reload/new-tab-at-the-same-URL doesn't silently log the user out —
// a real usability problem in practice (e.g. clicking the brand logo,
// bookmarking a page, or just hitting refresh). sessionStorage (not
// localStorage) is a deliberate middle ground: it survives a reload within
// the same tab, but clears the moment the tab/window is closed, so a
// forgotten shared/public machine doesn't stay logged in indefinitely.
// AuthContext is the only caller of setAuthToken(); its bootstrap effect is
// what reads the stored token back via getStoredToken() and re-validates it
// with the server (GET /auth/me) before trusting it.
const TOKEN_STORAGE_KEY = 'wgz_auth_token';
let authToken = null;

export function setAuthToken(token) {
  authToken = token;
  try {
    if (token) sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
    else sessionStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // sessionStorage can throw in some locked-down environments (e.g. certain
    // private-browsing configurations) — the app still works, it just won't
    // survive a reload in that case.
  }
}

export function getStoredToken() {
  try {
    return sessionStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

// AuthContext registers itself here so the response interceptor (which runs
// outside React) can clear auth state and redirect on a 401, per the brief:
// "On any 401 response, clear auth state and redirect to /login."
let unauthorizedHandler = null;

export function setUnauthorizedHandler(handler) {
  unauthorizedHandler = handler;
}

api.interceptors.request.use((config) => {
  if (authToken) {
    config.headers = config.headers || {};
    config.headers.Authorization = `Bearer ${authToken}`;
  }
  return config;
});

// Every backend response is { success: true, data } or
// { success: false, message, code } (CLAUDE.md §17). Unwrap `data` on
// success so pages never touch the envelope directly; normalize failures
// into a plain { status, message, code, details } object so pages can
// branch on `.code` (e.g. FEATURE_NOT_AVAILABLE) without axios details.
api.interceptors.response.use(
  (response) => (response.data && response.data.data !== undefined ? response.data.data : response.data),
  (error) => {
    const status = error.response ? error.response.status : null;
    const body = error.response ? error.response.data : null;

    const normalized = {
      status,
      message:
        (body && body.message) ||
        (status === null ? 'Cannot reach the server. Is the backend running?' : error.message) ||
        'Something went wrong.',
      code: (body && body.code) || (status === null ? 'NETWORK_ERROR' : 'UNKNOWN_ERROR'),
      details: body && body.details,
    };

    if (status === 401 && unauthorizedHandler) {
      authToken = null;
      unauthorizedHandler();
    }

    return Promise.reject(normalized);
  }
);

export default api;
