import api from './client';

export const adminApi = {
  // Platform-wide overview (GET /api/admin/stats — SUPER_ADMIN only):
  // { totalTenants, totalUsers, activeSubscriptions }. See AdminDashboardPage.
  getStats: () => api.get('/admin/stats'),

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

  // Platform-wide payment history across every tenant (GET /api/admin/payments
  // — SUPER_ADMIN only), paginated and newest-first. `tenantId` is an optional
  // filter; omit it for all tenants. Distinct from getTenant(id), which only
  // carries that one tenant's most recent payments.
  listPayments: (params) => api.get('/admin/payments', { params }),
};
