// The session lives in this tab only and ends when the tab is closed.
const KEY = 'refundflow-session';

export const getSession = () => JSON.parse(sessionStorage.getItem(KEY) ?? 'null');

export function setSession(session) {
  sessionStorage.clear();
  if (session) sessionStorage.setItem(KEY, JSON.stringify(session));
  window.dispatchEvent(new Event('session'));
}

async function send(method, path, body) {
  const token = getSession()?.token;
  let res;
  try {
    res = await fetch(path, {
      method,
      headers: { ...(token && { Authorization: `Bearer ${token}` }), ...(body && { 'Content-Type': 'application/json' }) },
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new Error('Could not reach the server. Check your connection and try again.');
  }
  if (res.ok) return res;
  const { error } = await res.json().catch(() => ({}));
  if (res.status === 401 && token) {
    setSession(null);
    throw new Error('Your session has ended. Sign in again.');
  }
  const details = error?.details?.map((d) => `${d.field}: ${d.message}`).join(', ');
  throw Object.assign(new Error(details ? `Please check ${details}` : error?.message ?? 'Something went wrong. Try again.'), { code: error?.code });
}

export const api = async (method, path, body) => (await send(method, path, body)).json();
export const getImage = async (path) => URL.createObjectURL(await (await send('GET', path)).blob());
