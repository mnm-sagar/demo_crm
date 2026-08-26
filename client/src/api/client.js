import axios from 'axios';

// Configurable backend base URL (CLAUDE.md §16 / assignment brief) — never
// hardcode the backend origin. Defaults to the local dev backend.
const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5050/api';

const api = axios.create({
  baseURL: API_URL,
});

// The JWT lives in memory only (see context/AuthContext.jsx) — never in
// localStorage/sessionStorage/cookies. This module-level variable is the
// single place the axios instance reads it from; AuthContext is the single
// place that writes it, via setAuthToken().
let authToken = null;

export function setAuthToken(token) {
  authToken = token;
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
