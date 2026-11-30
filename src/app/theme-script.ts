/**
 * Sets data-theme on <html> from the system setting before first paint, and follows changes, when
 * the person's choice is "Match system" (ADR-0011, ADR-0021). A chosen Light or Dark is already
 * written by the server as data-theme (and data-theme-mode), so the script leaves it alone. The
 * root layout renders it as the text of an inline <script> in <head>. React writes script text as
 * is, so no raw-HTML prop is needed (security rule 7).
 */
export const themeScript = `(function () {
  var root = document.documentElement;
  var mode = root.dataset.themeMode;
  if (mode && mode !== "system") return;
  var dark = window.matchMedia("(prefers-color-scheme: dark)");
  function apply() {
    if (root.dataset.themeMode && root.dataset.themeMode !== "system") return;
    root.dataset.theme = dark.matches ? "dark" : "light";
  }
  apply();
  dark.addEventListener("change", apply);
})();`;
