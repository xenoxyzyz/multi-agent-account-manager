(() => {
  const root = document.documentElement;
  let savedTheme = "system";
  let savedBlack = false;

  try {
    const storedTheme = localStorage.getItem("maam_theme_mode");
    if (storedTheme === "light" || storedTheme === "dark" || storedTheme === "system") {
      savedTheme = storedTheme;
    }
    savedBlack = localStorage.getItem("maam_amoled_black") === "true";
  } catch {
    // Keep the first screen on the system theme if storage is unavailable.
  }

  const dark = savedTheme === "dark" ||
    (savedTheme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  root.dataset.theme = dark ? "dark" : "light";
  root.dataset.black = String(savedBlack);
})();
