// Hash navigation helper (kept separate from App.jsx to avoid circular imports).
// On a real-path page (/privacy, /terms) app links go back to the root first.
export function navigate(to) {
  const hash = to.startsWith("#") ? to : `#${to}`;
  if (window.location.pathname !== "/") window.location.href = `/${hash}`;
  else window.location.hash = hash;
}
