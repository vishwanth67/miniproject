// Provides a small fetch wrapper and client-side token/logout helpers.
const HostelApi = (() => {
  const tokenKey = 'hostelToken';

  async function request(url, options = {}) {
    const headers = new Headers(options.headers || {});
    const token = localStorage.getItem(tokenKey);
    if (token) headers.set('Authorization', `Bearer ${token}`);

    if (options.body && !(options.body instanceof FormData)) {
      headers.set('Content-Type', 'application/json');
      options.body = JSON.stringify(options.body);
    }

    const response = await fetch(url, { ...options, headers });
    let data;
    try {
      data = await response.json();
    } catch (error) {
      data = {};
    }

    const publicAuthRoutes = ['/api/auth/login', '/api/auth/register', '/api/auth/forgot'];
    if (response.status === 401 && !publicAuthRoutes.includes(url)) {
      logout();
    }
    if (!response.ok) {
      throw new Error(data.error || 'The request could not be completed.');
    }
    return data;
  }

  function saveToken(token) {
    localStorage.setItem(tokenKey, token);
  }

  function logout() {
    localStorage.removeItem(tokenKey);
    window.location.assign('/');
  }

  return { request, saveToken, logout };
})();
