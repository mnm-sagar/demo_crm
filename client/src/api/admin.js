import api from './client';

export const adminApi = {
  // ALL plans (active + inactive) — distinct from the public plansApi.list(),
  // which only returns active ones. Lets the admin page show and reactivate
  // a plan after deactivating it.
  listAllPlans: () => api.get('/admin/plans'),
  createPlan: (payload) => api.post('/admin/plans', payload),
  updatePlan: (id, payload) => api.patch(`/admin/plans/${id}`, payload),
  updatePlanStatus: (id, isActive) => api.patch(`/admin/plans/${id}/status`, { isActive }),

  listTenants: (params) => api.get('/admin/tenants', { params }),
  getTenant: (id) => api.get(`/admin/tenants/${id}`),
  updateTenantStatus: (id, isActive) => api.patch(`/admin/tenants/${id}/status`, { isActive }),
};
