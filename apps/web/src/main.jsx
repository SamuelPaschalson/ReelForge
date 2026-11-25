import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App.jsx";
import "./index.css";

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

// Fade out the first-paint preloader (see index.html) once React has mounted.
function dismissPreloader() {
  const el = document.getElementById("rf-preloader");
  if (!el) return;
  el.classList.add("rf-done");
  setTimeout(() => el.remove(), 600);
}
// requestAnimationFrame fires after the first commit paints the app.
requestAnimationFrame(() => requestAnimationFrame(dismissPreloader));
// Safety net: never let the loader get stuck if something stalls.
setTimeout(dismissPreloader, 6000);
