/**
 * Sets data-theme on <html> from the system setting before first paint, and follows changes
 * (ADR-0011). The root layout renders it as the text of an inline <script> in <head>. React
 * writes script text as is, so no raw-HTML prop is needed (security rule 7).
 */
export const themeScript = `(function () {
  var root = document.documentElement;
  var dark = window.matchMedia("(prefers-color-scheme: dark)");
  function apply() {
    root.dataset.theme = dark.matches ? "dark" : "light";
  }
  apply();
  dark.addEventListener("change", apply);
})();`;
