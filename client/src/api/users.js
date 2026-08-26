import api from './client';

export const usersApi = {
  list: (params) => api.get('/users', { params }),
  create: (payload) => api.post('/users', payload),
  get: (id) => api.get(`/users/${id}`),
  update: (id, payload) => api.patch(`/users/${id}`, payload),
  updateStatus: (id, isActive) => api.patch(`/users/${id}/status`, { isActive }),
  remove: (id) => api.delete(`/users/${id}`),
};
