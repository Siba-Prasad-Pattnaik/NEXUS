import axios, { AxiosError } from 'axios';
import { useAuthStore } from '../store/authStore';

/**
 * Shared Axios instance. Endpoints are called as `/v1/...` and resolve against
 * baseURL `/api` (proxied to the backend by Vite in development).
 */
export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL ?? '/api',
  timeout: 15000,
  headers: { 'Content-Type': 'application/json' },
});

api.interceptors.request.use((config) => {
  const token = useAuthStore.getState().accessToken;
  if (token) {
    config.headers.set('Authorization', `Bearer ${token}`);
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error: AxiosError) => {
    if (error.response?.status === 401) {
      const { isAuthenticated, logout } = useAuthStore.getState();
      // Demo sessions have no real token, so a 401 must not eject them.
      if (isAuthenticated && useAuthStore.getState().accessToken) {
        logout();
      }
    }
    return Promise.reject(error);
  },
);

/** True when the request never reached the server (offline / backend down). */
export function isNetworkError(error: unknown): boolean {
  return axios.isAxiosError(error) && !error.response;
}

export default api;
