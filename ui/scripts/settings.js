"use strict";

(() => {
  const invoke = window.__TAURI__.core.invoke;
  const background = $("static-background");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let fixed = preferences?.staticBackground ?? (localStorage.getItem("static_background") === "1");

  function syncMotion() {
    document.documentElement.classList.toggle("static-background", fixed);
    background.checked = reduced.matches || fixed;
    background.disabled = reduced.matches;
    $("motion-note").hidden = !reduced.matches;
  }
  background.onchange = () => {
    fixed = background.checked;
    const value = fixed ? "1" : "0";
    remember("static_background", value);
    syncMotion();
  };
  reduced.addEventListener("change", syncMotion);
  syncMotion();

  const controls = $("shortcut-controls");
  const status = $("current-shortcut");
  const error = $("shortcut-error");
  let binding;
  let busy = false;
  let revision = 0;
  function updateButtons() {
    $("save-key").disabled = !shortcut.canSave(binding?.active);
    $("disable-key").disabled = !binding?.key;
  }
  function show(next) {
    binding = next;
    shortcut.set(next);
    const label = shortcut.display(next.key);
    status.textContent = next.active ? label : next.key ? label + " indisponível" : "Desativado";
    $("open-search").title = next.active ? "Pesquisar · " + label : "Pesquisar aplicativos e abas";
    error.textContent = "";
    controls.disabled = $("win-space").disabled = false;
    updateButtons();
  }
  async function refresh() {
    if (busy) return;
    try {
      const request = ++revision;
      const next = await invoke("search_binding");
      if (request !== revision) return;
      if (!busy && (next.key !== binding?.key || next.active !== binding?.active || next.replaceWindows !== binding?.replaceWindows)) show(next);
    } catch {
      error.textContent = "Não foi possível consultar o atalho.";
    }
  }
  async function save(key) {
    if (busy) return;
    revision++;
    busy = controls.disabled = $("win-space").disabled = true;
    try {
      show(await invoke("bind_search", shortcut.args(key)));
    } catch (reason) {
      error.textContent = String(reason);
    } finally {
      busy = controls.disabled = $("win-space").disabled = false;
      $("capture-key").focus();
    }
  }
  controls.onchange = () => {
    error.textContent = "";
    updateButtons();
  };
  $("shortcut-form").onsubmit = event => {
    event.preventDefault();
    if (shortcut.canSave(binding?.active)) save(shortcut.value());
  };
  $("disable-key").onclick = () => save("");
  window.addEventListener("focus", refresh);
  refresh();

  const check = $("winget-check");
  const version = $("winget-version");
  async function checkWinget() {
    if (check.disabled) return;
    check.disabled = true;
    version.textContent = "Consultando versão instalada…";
    try {
      version.textContent = await invoke("winget_version");
    } catch (reason) {
      version.textContent = String(reason);
    } finally {
      check.disabled = false;
    }
  }
  check.onclick = checkWinget;
  const settings = $("settings-page");
  if (settings.hidden) {
    const watcher = new MutationObserver(() => {
      if (!settings.hidden) {
        watcher.disconnect();
        void checkWinget();
      }
    });
    watcher.observe(settings, { attributes: true, attributeFilter: ["hidden"] });
  } else void checkWinget();

  $("profile-open").onclick = async () => {
    $("profile-error").textContent = "";
    try { await invoke("profile_open"); }
    catch (reason) { $("profile-error").textContent = String(reason); }
  };
})();
