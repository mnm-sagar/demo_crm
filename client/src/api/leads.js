import api from './client';

export const leadsApi = {
  list: (params) => api.get('/leads', { params }),
  create: (payload) => api.post('/leads', payload),
  get: (id) => api.get(`/leads/${id}`),
  update: (id, payload) => api.patch(`/leads/${id}`, payload),
  remove: (id) => api.delete(`/leads/${id}`),
  assign: (id, assignedUserId) => api.patch(`/leads/${id}/assignment`, { assignedUserId }),
  changeStatus: (id, status) => api.patch(`/leads/${id}/status`, { status }),
};
