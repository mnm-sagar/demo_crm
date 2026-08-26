import api from './client';

export const authApi = {
  registerCompany: (payload) => api.post('/auth/register-company', payload),
  login: (payload) => api.post('/auth/login', payload),
  logout: () => api.post('/auth/logout'),
  me: () => api.get('/auth/me'),
};
