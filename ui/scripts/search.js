"use strict";

const invoke = window.__TAURI__.core.invoke;
const $ = id => document.getElementById(id);
const query = $("query");
const list = $("matches");
const form = $("binding");
const theme = window.__SYSMON_PREFERENCES__?.theme || localStorage.getItem("theme");
document.documentElement.classList.toggle("light", theme === "xp" || theme === "light" ||
  ((!theme || theme === "system") && matchMedia("(prefers-color-scheme: light)").matches));

document.documentElement.classList.toggle("static-background",
  window.__SYSMON_PREFERENCES__?.staticBackground ?? (localStorage.getItem("static_background") === "1"));

xpTheme.apply(theme === "xp");

const normalize = value => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const tabs = [
  ["performance", "Desempenho", "activity", "cpu gpu memória discos"],
  ["processes", "Processos", "list", "processador tarefas"],
  ["packages", "Aplicativos", "package-search", "winget atualizações programas"],
  ["cleanup", "Limpeza", "trash", "cache lixeira temporários"],
  ["settings", "Configurações", "settings", "tema fundo atalho versão github"],
].map(([tab, name, icon, aliases]) => ({ tab, name, icon, aliases: normalize(aliases), text: normalize(name) }));
let items = tabs;
let matches = [];
let active = 0;
let binding;
let busy = false;
let loading = true;
let loadError = "";
const modes = {
  "/": { label: "Arquivos", empty: "Digite parte do nome do arquivo.", icon: "hard-drive" },
  "@": { label: "Google", empty: "Digite o que quer pesquisar no Google.", icon: "search" },
  ">": { label: "PowerShell", empty: "Digite um comando para revisar antes de executar.", icon: "chevron-right" },
};
let prefix = "";
let value = "";
let fileRequest = 0;
let fileTimer;
let pendingFiles = Promise.resolve();
let fileResults = [];
let fileStatus = "";

function updateQuery() {
  clearTimeout(fileTimer);
  const request = ++fileRequest;
  const input = query.value.trimStart();
  prefix = Object.hasOwn(modes, input[0]) ? input[0] : "";
  value = input.slice(prefix.length).trim();
  query.ariaLabel = modes[prefix]?.label || "Pesquisar aplicativos e abas";
  fileResults = [];
  fileStatus = "";
  if (prefix === "/" && value) {
    fileStatus = "Buscando no índice do Windows…";
    const term = value;
    fileTimer = setTimeout(async () => {
      try {
        const task = pendingFiles.then(() => request === fileRequest ? invoke("search_files", { term }) : []);
        pendingFiles = task.catch(() => {});
        const paths = await task;
        if (request !== fileRequest) return;
        fileResults = paths.map(path => ({
          name: path.split("\\").pop(), detail: path, mode: "file", value: path, icon: "hard-drive",
        }));
        fileStatus = paths.length ? "Enter para mostrar na pasta" : "Nenhum arquivo no índice";
      } catch (error) {
        if (request !== fileRequest) return;
        fileStatus = String(error);
      }
      render();
    }, 300);
  }
  render();
}

function specialResults() {
  if (!value) return [];
  const { icon } = modes[prefix];
  if (prefix === "/") return [...fileResults, { mode: "explorer", name: "Pesquisar no Explorador", detail: value, value, icon }];
  const google = prefix === "@";
  return [{ mode: google ? "google" : "powershell", value, icon, name: value,
    detail: google ? "Pesquisar no Google" : "Revisar no PowerShell" }];
}

function hint(message, warning = false) {
  $("hint").textContent = message;
  $("hint").classList.toggle("warning", warning);
}

function status() {
  if (xpTheme.active) {
    $("xp-open").disabled = !matches.length;
    $("xp-open").textContent = prefix === ">" ? "Revisar" : prefix === "@" ? "Pesquisar" : "Abrir";
  }
  $("retry-search").hidden = !form.hidden || Boolean(prefix) || !loadError;
  if (!form.hidden) return hint("Esc para voltar à pesquisa");
  if (prefix === "/") return hint(fileStatus || "Arquivos do Windows");
  if (prefix === "@") return hint("Enter para pesquisar no navegador");
  if (prefix === ">") return hint("Enter para revisar o comando");
  if (!matches.length && !loadError && !loading) return hint("Esc para sair");
  if (binding?.key && !binding.active) return hint("Atalho indisponível. Escolha outro.", true);
  if (loadError) return hint("Lista indisponível", true);
  if (loading) return hint("Carregando aplicativos…");
  hint("/ Arquivos · @ Google · > PowerShell");
}

function score(item, term) {
  if (!term || item.text === term) return 0;
  if (item.aliases?.split(" ").includes(term)) return 1;
  if (item.text.startsWith(term)) return 2;
  if (item.text.includes(" " + term)) return 3;
  if (item.text.includes(term)) return 4;
  return item.aliases?.includes(term) ? 5 : Infinity;
}

function select(index, scroll = true) {
  if (!matches.length) return;
  list.children[active]?.setAttribute("aria-selected", "false");
  active = (index + matches.length) % matches.length;
  const row = list.children[active];
  row.setAttribute("aria-selected", "true");
  query.setAttribute("aria-activedescendant", row.id);
  if (scroll) row.scrollIntoView({ block: "nearest" });
}

const visibleIcons = new Set();
const pendingIcons = new Map();
const iconObserver = new IntersectionObserver(entries => {
  for (const { target, isIntersecting } of entries) {
    if (isIntersecting && target.isConnected) visibleIcons.add(target);
    else visibleIcons.delete(target);
  }
  loadVisibleIcons();
}, { root: $("results-pane") });

function loadVisibleIcons() {
  for (const image of visibleIcons) {
    const id = image.dataset.appId;
    let request = pendingIcons.get(id);
    if (!request) {
      if (pendingIcons.size >= 2) continue;
      request = invoke("search_icon", { id }).catch(() => null).finally(() => {
        pendingIcons.delete(id);
        loadVisibleIcons();
      });
      pendingIcons.set(id, request);
    }
    visibleIcons.delete(image);
    iconObserver.unobserve(image);
    request.then(src => {
      if (!image.isConnected || !src) return;
      image.onerror = () => {
        image.onerror = null;
        image.classList.remove("native-icon");
        image.src = "app-window.svg";
      };
      image.classList.add("native-icon");
      image.src = src;
    });
  }
}

function render(keep = null) {
  iconObserver.disconnect();
  visibleIcons.clear();
  const term = normalize(value);
  matches = prefix ? specialResults() : items.map(item => ({ item, rank: score(item, term) }))
    .filter(result => Number.isFinite(result.rank)).sort((a, b) => a.rank - b.rank)
    .map(result => result.item);
  query.removeAttribute("aria-activedescendant");

  list.replaceChildren(...matches.map((item, index) => {
    const row = document.createElement("div");
    row.id = "result-" + index;
    row.className = "option";
    row.setAttribute("role", "option");
    const icon = document.createElement("img");
    icon.src = (item.icon || "app-window") + ".svg";
    icon.alt = "";
    if (item.id) {
      icon.dataset.appId = item.id;
      iconObserver.observe(icon);
    }
    const label = document.createElement("strong");
    label.textContent = item.name;
    if (xpTheme.active && item.tab) row.insertAdjacentHTML("beforeend", xpTheme.icon(item.tab));
    else row.append(icon);
    row.append(label);
    row.ariaLabel = item.name + ", " + (item.detail || (item.tab ? "aba do SeeLion" : "aplicativo"));
    if (item.detail) {
      const detail = document.createElement("small");
      detail.textContent = item.detail;
      row.append(detail);
      row.classList.add("with-detail");
    }
    if (item.tab) {
      const type = document.createElement("small");
      type.textContent = "SeeLion";
      row.append(type);
    }
    row.title = item.detail ? item.name + "\n" + item.detail : item.name;
    row.onpointermove = event => {
      if (event.movementX || event.movementY) select(index, false);
    };
    row.onmousedown = event => event.preventDefault();
    row.onclick = () => openItem(item);
    return row;
  }));
  $("results-pane").scrollTop = 0;
  $("empty-search").hidden = Boolean(matches.length);
  $("empty-search").textContent = matches.length ? "" : prefix ? modes[prefix].empty : loading ? "Buscando aplicativos…" :
    loadError ? "Não foi possível consultar os aplicativos." : "Sem resultados. Tente digitar apenas parte do nome.";
  select(Math.max(0, matches.indexOf(keep)));
  status();
}

async function openItem(item) {
  if (!item || busy) return;
  busy = true;
  try {
    if (item.mode) {
      await invoke("search_action", { mode: item.mode, value: item.value });
      query.focus();
    } else if (item.tab) await invoke("search_tab", { tab: item.tab });
    else await invoke("launch_app", { id: item.id });
  } catch (error) {
    hint(String(error), true);
  } finally {
    busy = false;
  }
}

if (xpTheme.active) {
  document.querySelector(".search-head").insertAdjacentHTML("afterbegin",
    xpTheme.icon("search") + '<label for="query">Procurar:</label>');
  $("shortcut").insertAdjacentHTML("afterend",
    '<button id="xp-open">Abrir</button><button id="xp-cancel">Cancelar</button>');
  $("xp-open").onclick = () => openItem(matches[active]);
  $("xp-cancel").onclick = () => invoke("close_search");
}

query.onpaste = event => {
  const pasted = event.clipboardData?.getData("text/plain");
  if (!pasted) return;
  const next = query.value.slice(0, query.selectionStart) + pasted + query.value.slice(query.selectionEnd);
  if (next.trimStart().startsWith(">") && (/[\r\n]/.test(next) || next.length > query.maxLength)) {
    event.preventDefault();
    hint("Cole um comando de uma linha com até 512 caracteres.", true);
  }
};
query.oninput = updateQuery;
query.onkeydown = event => {
  if (event.isComposing) return;
  if (event.key === "Enter") {
    event.preventDefault();
    if (!event.repeat) openItem(matches[active]);
  }
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    select(active + (event.key === "ArrowDown" ? 1 : -1));
  }
};
document.addEventListener("keydown", event => {
  if (event.key !== "Escape") return;
  event.preventDefault();
  if (!form.hidden) settings(false);
  else invoke("close_search");
});


function syncSaveButton() {
  $("save").disabled = !shortcut.canSave(binding?.active);
}
form.onchange = syncSaveButton;

function settings(show) {
  form.hidden = !show;
  $("results-pane").hidden = show;
  $("settings").ariaExpanded = String(show);
  query.ariaExpanded = String(!show);
  query.disabled = show;
  $("error").textContent = "";
  if (show) {
    shortcut.set(binding);
    syncSaveButton();
    $("disable").disabled = !binding?.key;
    $("capture-key").focus();
  } else query.focus();
  status();
}

function showBinding(value) {
  binding = value;
  if (!form.hidden) syncSaveButton();
  $("shortcut").textContent = value.active ? shortcut.display(value.key) : "Configurar atalho";
  status();
}

async function save(key) {
  if (busy) return;
  busy = true;
  try {
    showBinding(await invoke("bind_search", shortcut.args(key)));
    settings(false);
  } catch (error) {
    $("error").textContent = String(error);
  } finally {
    busy = false;
  }
}
form.onsubmit = event => {
  event.preventDefault();
  if (shortcut.canSave(binding?.active)) save(shortcut.value());
};
$("disable").onclick = () => save("");
$("settings").onclick = $("shortcut").onclick = () => settings(form.hidden);
$("back").onclick = () => settings(false);
window.addEventListener("blur", () => {
  setTimeout(() => {
    if (!document.hasFocus() && !busy) invoke("close_search", { restore: false });
  }, 100);
});
query.focus();
invoke("search_binding").then(showBinding).catch(error => hint(String(error), true));
async function loadApps() {
  loading = true;
  loadError = "";
  render(matches[active]);
  try {
    const entries = await invoke("search_apps");
    const apps = entries.map(({ Name, AppID }) => ({ name: Name, id: AppID, text: normalize(Name) }));
    items = tabs.concat(apps.sort((a, b) => a.name.localeCompare(b.name, "pt-BR")));
  } catch (error) {
    loadError = String(error);
  } finally {
    loading = false;
    if (!prefix) render(matches[active]);
  }
}
$("retry-search").onclick = () => {
  query.focus();
  void loadApps();
};
void loadApps();
