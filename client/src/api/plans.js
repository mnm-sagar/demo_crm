import api from './client';

export const plansApi = {
  // Public endpoint — active plans only. Used by both the registration
  // plan-picker and the Super Admin plans page (there is no separate
  // "all plans including inactive" endpoint on the backend).
  list: () => api.get('/plans'),
};
