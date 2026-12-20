// Thin API client for the React app.
// On prod VITE_API_BASE is empty → same-origin /api/*.
// On local dev it points at the deployed API (see .env.local).

const BASE = import.meta.env.VITE_API_BASE || '';
const TOKEN_KEY = 'cpjc_token';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}
export function setToken(t) {
  if (t) localStorage.setItem(TOKEN_KEY, t);
  else localStorage.removeItem(TOKEN_KEY);
}
export function notifyAuthChanged() {
  window.dispatchEvent(new CustomEvent('cpjc-auth-changed'));
}

export async function apiFetch(path, { method = 'GET', body, auth = true, signal } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const token = getToken();
  if (auth && token) headers['Authorization'] = 'Bearer ' + token;

  const res = await fetch(BASE + path, {
    signal,
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  let data = {};
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) {
    // Do not clear a newer login if an older in-flight request receives 401.
    if (res.status === 401 && auth && token && getToken() === token) {
      setToken(null);
      localStorage.removeItem('cpjc_user');
      notifyAuthChanged();
    }
    const error = new Error(data.error || `Ошибка запроса (${res.status})`);
    error.status = res.status;
    throw error;
  }
  return data;
}
