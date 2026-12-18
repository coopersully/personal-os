// Runs before either web shell starts. Hand the fragment to signup in memory only.
(() => {
  if (!/^\/signup\/?$/.test(location.pathname)) return;
  const fragment = new URLSearchParams(location.hash.slice(1));
  const code = fragment.get("inviteCode");
  if (code === null) return;
  history.replaceState(history.state, "", location.pathname + location.search);
  // Expo handles recovery before it mounts the web sign-up screen.
  const query = new URLSearchParams(location.search);
  if (query.get("verifyEmail") || query.get("resetPassword")) return;
  if (/^[A-Z0-9]{8}$/i.test(code)) window.nohmiSignupCode = code.toUpperCase();
})();
