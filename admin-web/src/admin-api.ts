import { ApiError, apiRequest, setAccessToken } from './api';
import { normalize, type Overview, type Section, type SectionResponse, type Staff } from './admin-model';
export { canAccess, type Overview, type Section, type Staff } from './admin-model';

export const adminApi = {
  setupStatus() {
    return apiRequest<{ enabled: boolean; keyRequired: boolean }>('/admin/setup-status');
  },
  async setup(email: string, password: string, setupKey?: string) {
    try { return await apiRequest<{ created: boolean }>('/admin/setup', {
      method: 'POST', body: JSON.stringify({ email, password, setupKey }),
    }); } catch (error) {
      if (error instanceof ApiError && error.status === 403) throw new Error('Admin setup is unavailable or the setup key is incorrect.');
      if (error instanceof ApiError && error.status === 409) throw new Error('The first admin account already exists. Please sign in.');
      throw error;
    }
  },
  async login(email: string, password: string): Promise<Staff> {
    const result = await apiRequest<{ token: string; staff: Staff }>('/admin/login', {
      method: 'POST', body: JSON.stringify({ email, password }),
    });
    if (!result?.token || !result.staff) throw new Error('Invalid staff session response.');
    setAccessToken(result.token);
    return result.staff;
  },
  async logout() {
    try { await apiRequest('/admin/logout', { method: 'POST' }); }
    finally { setAccessToken(null); }
  },
  overview(days: number) {
    return apiRequest<Overview>('/admin/overview?days=' + days);
  },
  async section(section: Section, query: string, status: string, offset: number): Promise<SectionResponse> {
    const params = new URLSearchParams({ limit: '25', offset: String(offset) });
    if (query.trim()) params.set('q', query.trim().slice(0, 100));
    if (status !== 'All') {
      const value = status.toLowerCase().replace(/ /g, '_');
      if (section === 'users') params.set('role', value === 'farm_worker' ? 'labour' : 'farmer');
      else if (section === 'reports') params.set('action', value);
      else params.set('status', value);
    }
    const result = await apiRequest<{ items: Record<string, unknown>[]; total: number }>('/admin/' + section + '?' + params);
    return { items: result.items.map(row => normalize(section, row)), total: result.total };
  },
  decide(section: Section, id: string, status: string, reason: string) {
    return apiRequest('/admin/' + section + '/' + encodeURIComponent(id), {
      method: 'PATCH', body: JSON.stringify({ status: status.toLowerCase().replace(/ /g, '_'), reason }),
    });
  },
  updateStaff(id: string, role: Staff['role'], enabled: boolean, reason: string) {
    return apiRequest('/admin/staff/' + encodeURIComponent(id), {
      method: 'PATCH', body: JSON.stringify({ role, enabled, reason }),
    });
  },
  async createStaff(email: string, password: string, role: Staff['role']) {
    try {
      return await apiRequest('/admin/staff', { method: 'POST', body: JSON.stringify({ email, password, role }) });
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) throw new Error('A staff account with this email already exists.');
      throw error;
    }
  },
};

