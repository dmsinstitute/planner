/* Applies the saved theme before first paint (external file so the CSP needs no inline scripts). */
(function () {
  try {
    var pref = localStorage.getItem("dms-theme") || "dark";
    var theme = "dark";
    if (pref === "light") theme = "light";
    else if (pref === "dark") theme = "dark";
    else
      theme = window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light";
    document.documentElement.setAttribute("data-theme", theme);
    document.documentElement.setAttribute("data-theme-pref", pref);
    var fs = localStorage.getItem("dms-fs-exit") || "bottom";
    if (
      fs !== "bottom" &&
      fs !== "left" &&
      fs !== "right" &&
      fs !== "top-left" &&
      fs !== "top-right" &&
      fs !== "top-center"
    )
      fs = "bottom";
    document.documentElement.setAttribute("data-fs-exit", fs);
  } catch (e) {
    document.documentElement.setAttribute("data-theme", "dark");
    document.documentElement.setAttribute("data-theme-pref", "dark");
    document.documentElement.setAttribute("data-fs-exit", "bottom");
  }
})();
