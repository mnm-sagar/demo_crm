import api from './client';

export const billingApi = {
  createOrder: (planId) => api.post('/billing/create-order', { planId }),
  verify: (payload) => api.post('/billing/verify', payload),
  getSubscription: () => api.get('/billing/subscription'),
  listPayments: (params) => api.get('/billing/payments', { params }),
};
