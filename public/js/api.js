// Provides a small fetch wrapper and client-side token/logout helpers.
const HostelApi = (() => {
  const tokenKey = 'hostelToken';
  const redirectKey = 'hostelRedirectAfterLogin';

  function getStudentFeaturePath() {
    const url = new URL(window.location.href);
    const feature = url.searchParams.get('feature');
    if (url.pathname !== '/student/dashboard.html' || !['attendance', 'food'].includes(feature)) {
      return '';
    }
    return `${url.pathname}${url.search}${url.hash}`;
  }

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
      const returnPath = getStudentFeaturePath();
      if (returnPath) localStorage.setItem(redirectKey, returnPath);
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
