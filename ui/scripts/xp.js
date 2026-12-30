"use strict";

const xpTheme = (() => {
  const id = name => document.getElementById(name);
  const search = !!id("query");
  const invoke = (cmd, args) => window.__TAURI__.core.invoke(cmd, args);
  const pages = ["performance", "processes", "packages", "cleanup", "settings"];
  let active = false;
  let events;
  let observer;

  const icon = name => `<svg class="luna-icon" aria-hidden="true"><use href="luna.svg#${name}"></use></svg>`;
  const control = (action, label) =>
    `<button type="button" class="xp-${action}" aria-label="${label}" title="${label}" data-window="${action}"></button>`;

  async function frame(action) {
    try {
      await invoke("window_action", { action });
    } catch {
      if (action === "xp") document.body.classList.add("native-frame");
      if (id("xp-status")) id("xp-status").textContent = "Não foi possível controlar a janela.";
    }
  }

  function title() {
    document.body.insertAdjacentHTML("afterbegin", `
      <div id="xp-caption" data-xp>
        <div id="xp-drag"><img src="seelion.png" alt="">${search ? "Pesquisar no SeeLion" : "SeeLion"}</div>
        ${search ? "" : control("minimize", "Minimizar") + control("maximize", "Maximizar ou restaurar")}
        ${control("close", "Fechar")}
      </div>`);
    for (const button of id("xp-caption").querySelectorAll("button")) {
      button.onclick = () => search ? invoke("close_search") : frame(button.dataset.window);
    }
    if (!search) {
      id("xp-drag").onmousedown = event => {
        if (event.button === 0) frame(event.detail === 2 ? "maximize" : "move");
      };
    }
  }

  function menu() {
    const groups = {
      Arquivo: [["Pesquisar…", "open-search"], ["Fechar janela", "close"], ["Sair do SeeLion", "quit"]],
      Exibir: pages.map(name => [id(name).querySelector("span").textContent, name]),
      Ferramentas: [["Limpeza de arquivos…", "cleanup"], ["Configurações…", "settings"]],
      Ajuda: [["Verificar versão", "version"], ["Perfil do desenvolvedor no GitHub", "profile-open"]]
    };
    const bar = document.createElement("div");
    bar.id = "xp-menu";
    bar.dataset.xp = "";
    document.body.append(bar);
    function close() {
      for (const item of bar.children) item.open = false;
    }
    for (const [label, actions] of Object.entries(groups)) {
      const item = document.createElement("details");
      const summary = document.createElement("summary");
      summary.textContent = label;
      summary.onclick = () => { if (!item.open) close(); };
      const list = document.createElement("div");
      for (const [text, action] of actions) {
        const button = document.createElement("button");
        button.textContent = text;
        button.onclick = () => {
          close();
          summary.focus();
          if (action === "close" || action === "quit") frame(action);
          else if (action === "version") verify();
          else id(action).click();
        };
        list.append(button);
      }
      item.append(summary, list);
      bar.append(item);
    }
    const options = { signal: events.signal };
    document.addEventListener("pointerdown", e => { if (!bar.contains(e.target)) close(); }, options);
    bar.onfocusout = e => { if (!bar.contains(e.relatedTarget)) close(); };
    bar.onkeydown = e => {
      const item = e.target.closest("details");
      if (!item) return;
      if (e.key === "Escape") {
        close();
        item.firstChild.focus();
      }
      if (!["ArrowUp", "ArrowDown"].includes(e.key)) return;
      e.preventDefault();
      for (const other of bar.children) if (other !== item) other.open = false;
      item.open = true;
      const buttons = [...item.querySelectorAll("button")];
      const i = buttons.indexOf(e.target);
      const next = e.key === "ArrowUp" ? (i <= 0 ? buttons.length - 1 : i - 1) : (i + 1) % buttons.length;
      buttons[next].focus();
    };
  }

  function verify() {
    id("settings").click();
    id("release-check").click();
    id("release-version").scrollIntoView({ block: "nearest" });
  }

  function sidebar() {
    const aside = document.querySelector("aside");
    const nav = aside.querySelector("nav");
    for (const name of pages) id(name).insertAdjacentHTML("afterbegin", icon(name));
    const heading = label => `<button class="xp-heading" data-xp aria-expanded="true">${label}<i></i></button>`;
    nav.insertAdjacentHTML("beforebegin", heading("SeeLion"));
    nav.insertAdjacentHTML("afterend", heading("Tarefas") + `
      <div class="xp-group" data-xp>
        <button id="xp-search">${icon("search")}Pesquisar no SeeLion</button>
        <button id="xp-check">${icon("update")}Verificar versão</button>
        <button id="xp-quit">${icon("quit")}Sair do SeeLion</button>
      </div>` + heading("Detalhes") + `
      <div id="xp-details" class="xp-group" data-xp>
        <img src="seelion.png" width="42" height="42" alt="">
        <strong>SeeLion</strong><span id="xp-version"></span>
      </div>`);
    for (const heading of aside.querySelectorAll(".xp-heading")) {
      heading.onclick = () => {
        const box = heading.nextElementSibling;
        box.hidden = !box.hidden;
        heading.ariaExpanded = String(!box.hidden);
      };
    }
    id("xp-search").onclick = () => id("open-search").click();
    id("xp-check").onclick = verify;
    id("xp-quit").onclick = () => frame("quit");
  }

  function status() {
    document.body.insertAdjacentHTML("beforeend", `
      <div id="xp-status" data-xp><span></span><span></span><span></span></div>`);
    const output = id("xp-status");
    const source = name => id(name).textContent;
    function setText(element, value) {
      if (element.textContent !== value) element.textContent = value;
    }
    function refresh() {
      setText(id("xp-version"), "Versão " + source("release-version"));
      const current = document.querySelector("nav [aria-current]")?.id;
      const entries = {
        performance: ["Uso da CPU: " + source("usage") + "%", "Memória física: " + source("memory-usage") + "%", "Histórico dos últimos 60 segundos"],
        processes: [source("process-total") || "Processos", source("process-pause").startsWith("Pausar") ? "Atualização automática" : "Lista pausada"],
        packages: ["WinGet", source("feedback") || source("all")],
        cleanup: ["Limpeza", id("cleanup-results").hidden ? "" : source("cleanup-count")],
        settings: ["Configurações", "Windows XP (Luna azul)"]
      }[current] || ["SeeLion"];
      [...output.children].forEach((span, i) => setText(span, entries[i] || ""));
      if (current !== "performance") return;
      for (const name of ["usage", "gpu-usage", "memory-usage"]) {
        const value = parseFloat(source(name).replace(",", "."));
        const style = id(name).parentElement.style;
        const usage = (Number.isFinite(value) ? value : 0) + "%";
        if (style.getPropertyValue("--usage") !== usage) style.setProperty("--usage", usage);
      }
    }
    observer = new MutationObserver(refresh);
    for (const name of ["usage", "gpu-usage", "memory-usage", "process-total", "process-pause", "feedback", "all", "cleanup-count", "release-version"]) {
      observer.observe(id(name), { childList: true, subtree: true, characterData: true });
    }
    observer.observe(document.querySelector("nav"), { attributes: true, subtree: true, attributeFilter: ["aria-current"] });
    refresh();
  }

  function main() {
    frame("xp");
    menu();
    sidebar();
    status();
    id("theme-choice").closest("label").insertAdjacentHTML("afterbegin",
      '<span data-xp class="xp-preview" aria-hidden="true"><b>SeeLion</b><i>OK</i></span>');
    id("cleanup-title").insertAdjacentHTML("afterbegin", icon("cleanup"));
    id("cleanup-chart").insertAdjacentHTML("afterend", '<div data-xp id="xp-legend"></div>');
  }

  function apply(enabled) {
    if (enabled === active) return;
    active = enabled;
    id("xp-style").media = enabled ? "all" : "not all";
    document.documentElement.classList.toggle("xp", enabled);
    document.body.classList.toggle(search ? "xp-search" : "xp-main", enabled);
    if (enabled) {
      events = new AbortController();
      title();
      if (!search) main();
    } else {
      events.abort();
      observer?.disconnect();
      document.body.classList.remove("native-frame");
      document.querySelectorAll("[data-xp], .luna-icon").forEach(node => node.remove());
      if (!search) {
        document.querySelector("nav").hidden = false;
        document.querySelectorAll(".metric .value").forEach(el => el.style.removeProperty("--usage"));
        frame("native");
      }
    }
    document.dispatchEvent(new Event("xpchange"));
  }

  return { apply, icon, get active() { return active; } };
})();
