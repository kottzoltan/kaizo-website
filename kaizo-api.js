/**
 * Kaizo SPA API kliens — JWT + refresh, same-origin vagy KAIZO_API_BASE.
 */
(function (global) {
  const TOKEN_KEY = "kaizo_access";
  const REFRESH_KEY = "kaizo_refresh";
  const USER_KEY = "kaizo_user";
  const WS_KEY = "kaizo_workspace";

  function apiBase() {
    const meta = document.querySelector('meta[name="kaizo-api-base"]');
    const fromMeta = meta && meta.getAttribute("content");
    const fromWindow = typeof global.KAIZO_API_BASE === "string" ? global.KAIZO_API_BASE.trim() : "";
    const fromLs = (global.localStorage && localStorage.getItem("kaizo_api_base")) || "";
    return (fromMeta || fromWindow || fromLs || "").replace(/\/+$/, "");
  }

  function getToken() {
    try {
      return localStorage.getItem(TOKEN_KEY) || "";
    } catch {
      return "";
    }
  }

  function setSession(payload) {
    if (!payload) return;
    if (payload.accessToken) localStorage.setItem(TOKEN_KEY, payload.accessToken);
    if (payload.refreshToken) localStorage.setItem(REFRESH_KEY, payload.refreshToken);
    if (payload.user) localStorage.setItem(USER_KEY, JSON.stringify(payload.user));
    if (payload.workspace) localStorage.setItem(WS_KEY, JSON.stringify(payload.workspace));
  }

  function clearSession() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(REFRESH_KEY);
    localStorage.removeItem(USER_KEY);
    localStorage.removeItem(WS_KEY);
  }

  function currentUser() {
    try {
      return JSON.parse(localStorage.getItem(USER_KEY) || "null");
    } catch {
      return null;
    }
  }

  function currentWorkspace() {
    try {
      return JSON.parse(localStorage.getItem(WS_KEY) || "null");
    } catch {
      return null;
    }
  }

  let refreshing = null;

  async function parseBody(res) {
    const text = await res.text();
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch {
      return { raw: text };
    }
  }

  async function rawFetch(path, opts) {
    const headers = Object.assign({ Accept: "application/json" }, (opts && opts.headers) || {});
    const token = getToken();
    if (token) headers.Authorization = "Bearer " + token;
    const isJson = opts && opts.body && typeof opts.body === "object" && !(opts.body instanceof FormData);
    if (isJson) headers["Content-Type"] = "application/json";
    return fetch(apiBase() + path, Object.assign({}, opts, {
      headers,
      credentials: "include",
      body: isJson ? JSON.stringify(opts.body) : opts && opts.body,
    }));
  }

  async function refreshTokens() {
    const refreshToken = localStorage.getItem(REFRESH_KEY);
    const res = await fetch(apiBase() + "/api/auth/refresh", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(refreshToken ? { refreshToken } : {}),
    });
    const data = await parseBody(res);
    if (!res.ok) {
      clearSession();
      throw Object.assign(new Error((data && data.error && data.error.message) || "Session lejárt"), {
        status: res.status,
        payload: data,
      });
    }
    setSession(data);
    return data;
  }

  async function api(path, opts) {
    let res = await rawFetch(path, opts);
    if (res.status === 401 && !(opts && opts._retry)) {
      if (!refreshing) refreshing = refreshTokens().finally(() => { refreshing = null; });
      try {
        await refreshing;
      } catch (e) {
        throw e;
      }
      res = await rawFetch(path, Object.assign({}, opts, { _retry: true }));
    }
    const data = await parseBody(res);
    if (!res.ok) {
      const err = new Error((data && data.error && data.error.message) || ("HTTP " + res.status));
      err.status = res.status;
      err.payload = data;
      throw err;
    }
    return data;
  }

  function authPage(next) {
    const n = next || (location.pathname.split("/").pop() || "kaizo-crm.html");
    return "kaizo-auth.html?next=" + encodeURIComponent(n);
  }

  async function requireAuth(nextPage) {
    if (!getToken()) {
      location.href = authPage(nextPage);
      return null;
    }
    try {
      const me = await api("/api/auth/me");
      setSession({ user: me.user, workspace: me.workspace });
      return me;
    } catch (e) {
      if (e.status === 401) {
        location.href = authPage(nextPage);
        return null;
      }
      throw e;
    }
  }

  /** Token nélkül null; érvénytelen session esetén töröl és null (nincs redirect). */
  async function optionalAuth() {
    if (!getToken()) return null;
    try {
      const me = await api("/api/auth/me");
      setSession({ user: me.user, workspace: me.workspace });
      return me;
    } catch (e) {
      if (e.status === 401) {
        clearSession();
        return null;
      }
      throw e;
    }
  }

  async function login(email, password) {
    const data = await api("/api/auth/login", { method: "POST", body: { email, password } });
    setSession(data);
    return data;
  }

  async function register(payload) {
    const data = await api("/api/auth/register", { method: "POST", body: payload });
    setSession(data);
    return data;
  }

  async function demo() {
    const data = await api("/api/auth/demo", { method: "POST", body: {} });
    setSession(data);
    return data;
  }

  async function logout() {
    try {
      await api("/api/auth/logout", {
        method: "POST",
        body: { refreshToken: localStorage.getItem(REFRESH_KEY) || undefined },
      });
    } catch {
      /* ignore */
    }
    clearSession();
  }

  global.Kaizo = {
    api,
    apiBase,
    getToken,
    setSession,
    clearSession,
    currentUser,
    currentWorkspace,
    requireAuth,
    optionalAuth,
    login,
    register,
    demo,
    logout,
    authPage,
  };
})(typeof window !== "undefined" ? window : globalThis);
