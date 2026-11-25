// Hash navigation helper (kept separate from App.jsx to avoid circular imports).
export function navigate(to) {
  window.location.hash = to.startsWith("#") ? to : `#${to}`;
}
