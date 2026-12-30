"use strict";
const $ = (id) => document.getElementById(id);
const preferences = window.__SYSMON_PREFERENCES__;
if (preferences) document.title = "SeeLion";

const tableOrder = new Intl.Collator("pt-BR", { numeric: true, sensitivity: "base" });

function sortableHeaders(table, onChange, column, descending = false) {
  const buttons = table.querySelectorAll("thead button[data-sort]");
  function update() {
    for (const button of buttons) {
      const header = button.closest("th");
      if (button.dataset.sort === column) header.ariaSort = descending ? "descending" : "ascending";
      else header.removeAttribute("aria-sort");
    }
  }
  for (const button of buttons) {
    button.onclick = () => {
      const next = button.dataset.sort;
      descending = next === column ? !descending : next !== "name";
      column = next;
      update();
      onChange();
    };
  }
  update();
  const missing = value => value == null || value === "" || /^unknown$/i.test(value);
  return (a, b) => {
    if (!column) return 0;
    const x = a[column], y = b[column];
    const emptyX = missing(x), emptyY = missing(y);
    if (emptyX || emptyY) return Number(emptyX) - Number(emptyY);
    const order = column === "bytes" ? x - y : tableOrder.compare(x, y);
    return descending ? -order : order;
  };
}

const failedSaves = new Map();
const warning = $("save-warning");
const retry = $("retry-save");
let saving = Promise.resolve();

function remember(key, value) {
  saving = saving.then(async () => {
    try {
      if (preferences) {
        await window.__TAURI__.core.invoke("save_preference", { key, value });
      } else if (key === "theme" || key === "static_background") {
        localStorage.setItem(key, value);
      }
      failedSaves.delete(key);
    } catch {
      failedSaves.set(key, value);
    }
    warning.hidden = !failedSaves.size;
    $("save-message").textContent = warning.hidden ? "" : "Não foi possível salvar as preferências. As mudanças valem só nesta sessão.";
  });
  return saving;
}
retry.onclick = async () => {
  retry.disabled = true;
  await saving;
  for (const [key, value] of failedSaves) remember(key, value);
  await saving;
  retry.disabled = false;
  if (!warning.hidden) {
    $("save-message").textContent = "As mudanças ainda não foram salvas e valem só nesta sessão.";
    retry.focus();
  }
};

const themeQuery = matchMedia("(prefers-color-scheme: light)");
let theme = preferences ? preferences.theme : localStorage.getItem("theme");
function applyTheme() {
  const light = theme === "light" || ((!theme || theme === "system") && themeQuery.matches);
  $("theme-choice").value = theme || "system";
  document.documentElement.classList.toggle("light", light || theme === "xp");
  xpTheme.apply(theme === "xp");
}
$("theme-choice").onchange = event => chooseTheme(event.target.value);
function chooseTheme(value) {
  theme = value;
  if (preferences) preferences.theme = value;
  remember("theme", value);
  applyTheme();
}
themeQuery.addEventListener("change", applyTheme);
applyTheme();
function setCollapsed(compact) {
  document.body.classList.toggle("compact", compact);
  $("collapse").ariaExpanded = String(!compact);
  $("collapse").ariaLabel = $("collapse").title = compact
    ? "Expandir barra lateral"
    : "Recolher barra lateral";
  $("collapse").firstElementChild.src = compact
    ? "panel-left-open.svg"
    : "panel-left-close.svg";
}
setCollapsed(preferences?.collapsed ?? true);
const rail = document.querySelector("aside");
rail.addEventListener("keydown", event => {
  if (event.key === "Escape") event.target.classList.add("hide-label");
});
rail.addEventListener("focusout", event => event.target.classList.remove("hide-label"));
$("collapse").onclick = () => {
  const compact = !document.body.classList.contains("compact");
  setCollapsed(compact);
  remember("sidebar_collapsed", compact ? "1" : "0");
};

const water = document.querySelector(".sky");
let swimFrame;

function swimToNextTab() {
  cancelAnimationFrame(swimFrame);
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const orbit = water.getAnimations({ subtree: true }).find(a => a.animationName === "tide");
  if (!orbit || orbit.currentTime == null) return;

  const quarterTurn = orbit.effect.getTiming().duration / 4;
  const start = performance.now();
  let previous = 0;
  function advance(now) {
    if (orbit.playState !== "running") return;
    const t = Math.max(0, Math.min(1, (now - start) / 820));
    const progress = t * t * (3 - 2 * t);
    orbit.currentTime += (progress - previous) * quarterTurn;
    previous = progress;
    if (t < 1) swimFrame = requestAnimationFrame(advance);
  }
  swimFrame = requestAnimationFrame(advance);
}

function markOperation(tab, active) {
  const button = $(tab);
  if (button.classList.contains("working") === Boolean(active)) return;
  const label = button.querySelector("span").textContent;
  button.classList.toggle("working", active);
  button.ariaLabel = button.title = active ? label + " · operação em andamento" : label;
}
function page(tab, persist = true) {
  if (persist && !$(tab).hasAttribute("aria-current")) swimToNextTab();
  $("hardware").hidden = $("period").hidden = tab !== "performance";
  $("cleanup-page").hidden = tab !== "cleanup";
  $("settings-page").hidden = tab !== "settings";
  $("apps").hidden = tab !== "packages";
  $("process-page").hidden = tab !== "processes";
  document.querySelector("h1").textContent = $(tab).querySelector("span").textContent;
  for (const id of ["performance", "processes", "packages", "cleanup", "settings"]) {
    if (id === tab) $(id).setAttribute("aria-current", "page");
    else $(id).removeAttribute("aria-current");
  }
  performancePage.sync();
  processPage.sync();
  appsPage.sync();
  cleanupPage.sync();
  if (persist) remember("tab", tab);
}
for (const tab of ["performance", "processes", "packages", "cleanup", "settings"]) {
  $(tab).onclick = () => page(tab);
}
for (const key of ["cpu", "memory"]) {
  $(key + "-processes").onclick = () => {
    processPage.rankBy(key);
    page("processes");
    $("process-query").focus();
  };
}
window.resetPanel = () => {
  page("performance", false);
  $("performance").focus();
};

window.openSeeLionTab = tab => {
  if (document.querySelector("dialog[open]")) return;
  page(tab);
  $(tab).focus();
};
window.addEventListener("DOMContentLoaded", () => {
  if (window.__INITIAL_TAB__) window.openSeeLionTab(window.__INITIAL_TAB__);
  else if (preferences) page(preferences.tab, false);
});
$("open-search").onclick = () => window.__TAURI__.core.invoke("toggle_search");

for (const list of document.querySelectorAll("#apps .scroll, #process-scroll, #cleanup-list")) {
  let hideTimer;
  function reveal() {
    list.classList.add("scrolling");
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => list.classList.remove("scrolling"), 800);
  }
  list.addEventListener("scroll", reveal, { passive: true });
  list.addEventListener("pointermove", event => {
    if (list.scrollHeight > list.clientHeight && list.getBoundingClientRect().right - event.clientX < 18) reveal();
  });
}
