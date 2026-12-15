import axios from 'axios';

export const api = axios.create({
  baseURL: '/api',
  withCredentials: true,
  headers: { 'Content-Type': 'application/json' },
});

function readCookie(name: string): string | undefined {
  return document.cookie.split('; ').find((part) => part.startsWith(`${name}=`))?.split('=').slice(1).join('=');
}

api.interceptors.request.use((request) => {
  const csrf = readCookie('restaurant_csrf');
  if (csrf && !['get', 'head', 'options'].includes((request.method ?? 'get').toLowerCase())) {
    request.headers.set('X-CSRF-Token', decodeURIComponent(csrf));
  }
  const branchId = localStorage.getItem('restaurant_branch');
  if (branchId && (request.url?.startsWith('/restaurant/') || request.url?.startsWith('/customer/orders'))) {
    request.headers.set('X-Branch-Id', branchId);
  }
  return request;
});

let refreshRequest: Promise<void> | null = null;
api.interceptors.response.use((response) => response, async (error) => {
  const request = error.config;
  if (error.response?.status === 401 && request && !request._retried &&
      !request.url?.includes('/auth/login') && !request.url?.includes('/auth/register') &&
      !request.url?.includes('/auth/refresh') && !request.url?.includes('/auth/me')) {
    request._retried = true;
    refreshRequest ??= api.post('/auth/refresh').then(() => undefined).finally(() => { refreshRequest = null; });
    try {
      await refreshRequest;
      return api(request);
    } catch {
      return Promise.reject(error);
    }
  }
  return Promise.reject(error);
});
