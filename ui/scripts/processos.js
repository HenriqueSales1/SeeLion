"use strict";

const processPage = (() => {
  const byId = (id) => document.getElementById(id);
  const table = byId("process-table");
  const body = table.tBodies[0];
  const query = byId("process-query");
  const leaders = byId("process-leaders");
  const status = byId("process-status");
  const clear = byId("process-clear");
  const decimal = new Intl.NumberFormat("pt-BR", {
    minimumFractionDigits: 1, maximumFractionDigits: 1,
  });
  const pause = byId("process-pause");
  let pausedAt = "";
  let groups = [];
  let column = "cpu";
  let descending = true;
  let wanted = false;
  let pending = false;
  let generation = 0;
  let timer;
  let message = "Carregando processos…";

  const invoke = window.__TAURI__.core.invoke;
  const menu = byId("task-actions");
  const dialog = byId("task-review");
  const picker = byId("task-pid");
  const apply = byId("task-apply");
  const cancel = byId("task-cancel");
  const notice = byId("task-notice");
  let selectedRow, instances, reviewed, tree, running = false, request = 0;

  function openMenu(event) {
    const row = event.target.closest("tr");
    if (!row) return;
    event.preventDefault();
    selectedRow = row;
    row.focus({ preventScroll: true });
    menu.showPopover();
    const box = row.getBoundingClientRect();
    const x = event.clientX || box.left + 15;
    const y = event.clientY || box.top + box.height / 2;
    menu.style.left = Math.max(6, Math.min(x, innerWidth - menu.offsetWidth - 6)) + "px";
    menu.style.top = Math.max(6, Math.min(y, innerHeight - menu.offsetHeight - 6)) + "px";
    byId("end-one").focus({ preventScroll: true });
  }
  body.oncontextmenu = openMenu;
  body.onkeydown = event => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const next = event.key === "ArrowDown" ? event.target.nextElementSibling : event.target.previousElementSibling;
      if (next) {
        event.target.tabIndex = -1;
        next.tabIndex = 0;
        next.focus();
      }
    }
    if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) openMenu(event);
  };
  menu.onkeydown = event => {
    if (["ArrowUp", "ArrowDown"].includes(event.key)) {
      event.preventDefault();
      byId(event.target.id === "end-one" ? "end-tree" : "end-one").focus();
    }
  };
  menu.ontoggle = () => {
    if (!menu.matches(":popover-open") && !dialog.open) render();
  };

  async function preview() {
    const root = instances[picker.selectedIndex];
    byId("task-path").hidden = false;
    byId("task-path").textContent = root.path;
    const current = ++request;
    apply.disabled = true;
    reviewed = null;
    byId("task-list").replaceChildren();
    notice.textContent = "Conferindo processos…";
    try {
      const tasks = await invoke("process_plan", { root, tree });
      if (current !== request) return;
      reviewed = tasks;
      byId("task-list").replaceChildren(...tasks.map(item => {
        const li = document.createElement("li");
        li.textContent = item.name + " · PID " + item.pid;
        li.title = item.path;
        return li;
      }));
      notice.textContent = "Confira os processos abaixo. Você pode perder alterações não salvas.";
      apply.textContent = tree ? "Finalizar árvore (" + tasks.length + ")" : "Finalizar processo";
      apply.disabled = !tasks.length;
    } catch (e) {
      if (current === request) notice.textContent = String(e);
    }
  }
  picker.onchange = preview;
  async function review(entireTree) {
    const name = selectedRow.cells[0].textContent;
    tree = entireTree;
    menu.hidePopover();
    const current = ++request;
    byId("task-title").textContent = tree ? "Finalizar árvore de " + name + "?" : "Finalizar " + name + "?";
    byId("task-choice").hidden = byId("task-path").hidden = apply.hidden = true;
    byId("task-list").replaceChildren();
    cancel.textContent = "Cancelar";
    notice.textContent = "Identificando instâncias da sua conta…";
    dialog.showModal();
    try {
      const list = await invoke("process_instances", { name });
      if (current !== request) return;
      instances = list;
      picker.replaceChildren(...list.map(item => new Option("PID " + item.pid + " · " + item.name)));
      byId("task-choice").hidden = list.length < 2;
      apply.textContent = tree ? "Finalizar árvore" : "Finalizar processo";
      apply.hidden = false;
      await preview();
    } catch (e) {
      if (current === request) notice.textContent = String(e);
    }
  }
  byId("end-one").onclick = () => review(false);
  byId("end-tree").onclick = () => review(true);
  dialog.oncancel = e => { if (running) e.preventDefault(); };
  dialog.onclose = () => {
    request++;
    reviewed = null;
    selectedRow?.focus({ preventScroll: true });
    render();
  };
  apply.onclick = async () => {
    if (running || !reviewed) return;
    running = picker.disabled = cancel.disabled = apply.disabled = true;
    notice.textContent = "Finalizando…";
    try {
      await invoke("process_end", { reviewed, tree });
      notice.textContent = reviewed.length === 1 ? "Processo encerrado." : "Processos encerrados.";
    } catch (e) {
      notice.textContent = String(e);
    } finally {
      running = picker.disabled = cancel.disabled = false;
      byId("task-choice").hidden = apply.hidden = true;
      cancel.textContent = "Fechar";
      cancel.focus();
    }
  };

  function write(node, value) {
    if (node.textContent !== value) node.textContent = value;
  }

  function compare(a, b, key, desc) {
    const left = a.name.toLowerCase(), right = b.name.toLowerCase();
    const nameOrder = left < right ? -1 : left > right ? 1 : 0;
    const order = key === "name" ? nameOrder : a[key] - b[key];
    return (desc ? -order : order) || nameOrder || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  }

  function renderLeaders(rows, id, key, unit) {
    const list = byId(id);
    const top = [...rows].sort((a, b) => compare(a, b, key, true)).slice(0, 5);
    for (const [index, item] of top.entries()) {
      let row = list.children[index];
      if (!row) {
        row = document.createElement("li");
        row.append(document.createElement("span"), document.createElement("span"));
        list.append(row);
      }
      write(row.firstChild, item.name);
      row.firstChild.title = item.name;
      write(row.lastChild, decimal.format(item[key]) + unit);
    }
    while (list.children.length > top.length) list.lastChild.remove();
  }

  function render() {
    if (menu.matches(":popover-open") || dialog.open) return;
    const term = query.value.trim().toLowerCase();
    const rows = groups.filter((group) => group.name.toLowerCase().includes(term))
      .sort((a, b) => compare(a, b, column, descending));
    const total = groups.reduce((sum, item) => sum + item.count, 0);
    const count = term ? rows.reduce((sum, item) => sum + item.count, 0) : total;
    const amount = term
      ? count + " de " + total + (total === 1 ? " instância" : " instâncias")
      : total + (total === 1 ? " processo" : " processos");
    const suffix = pausedAt ? " · pausa às " + pausedAt : term ? "" : " em execução";
    write(byId("process-names"), term ? "Nome (" + rows.length + ")" : "Nome");
    write(byId("process-total"), total ? amount + suffix : "");
    pause.disabled = !groups.length;
    for (const button of table.querySelectorAll("button[data-sort]")) {
      const header = button.parentElement;
      if (button.dataset.sort === column) header.setAttribute("aria-sort", descending ? "descending" : "ascending");
      else header.removeAttribute("aria-sort");
    }
    const existing = new Map(Array.from(body.rows, row => [row.cells[0].textContent, row]));
    for (const [i, group] of rows.entries()) {
      let row = existing.get(group.name);
      if (!row) {
        row = document.createElement("tr");
        row.tabIndex = -1;
        row.setAttribute("aria-keyshortcuts", "Shift+F10");
        row.title = "Clique com o botão direito para ver as ações";
        for (let j = 0; j < 4; j++) row.insertCell();
      }
      existing.delete(group.name);
      if (body.rows[i] !== row) body.insertBefore(row, body.rows[i] || null);
      const [name, cpu, memory, count] = row.cells;
      write(name, group.name);
      if (name.title !== group.name) name.title = group.name;
      write(cpu, decimal.format(group.cpu) + "%");
      write(memory, decimal.format(group.memory) + " MiB");
      write(count, String(group.count));
    }
    for (const row of existing.values()) row.remove();
    const focused = body.contains(document.activeElement) ? document.activeElement : body.rows[0];
    for (const row of body.rows) row.tabIndex = row === focused ? 0 : -1;
    leaders.hidden = !rows.length;
    if (leaders.open || !rows.length) {
      renderLeaders(rows, "cpu-leaders", "cpu", "%");
      renderLeaders(rows, "memory-leaders", "memory", " MiB");
    }
    const noMatches = groups.length > 0 && rows.length === 0;
    write(status, noMatches ? "Nenhum processo corresponde à busca." : message);
    status.hidden = !status.textContent;
    clear.hidden = !noMatches;
  }

  async function poll() {
    if (pending) return;
    pending = true;
    const version = generation;
    try {
      const data = await window.__TAURI__.core.invoke("process_snapshot", { active: wanted });
      if (version === generation && wanted) {
        groups = data;
        message = data.length ? "" : "Carregando processos…";
        render();
      }
    } catch {
      if (version === generation && wanted) {
        groups = [];
        message = "Leitura de processos indisponível. Tentando novamente…";
        render();
      }
    } finally {
      pending = false;
      if (version !== generation) void poll();
      else if (wanted) timer = setTimeout(poll, 1000);
    }
  }

  function sync() {
    const active = !pausedAt && !byId("process-page").hidden && !document.hidden;
    if (wanted === active) {
      if (pausedAt) render();
      return;
    }
    wanted = active;
    generation++;
    clearTimeout(timer);
    if (!pausedAt) {
      groups = [];
      message = "Carregando processos…";
    }
    render();
    void poll();
  }

  pause.onclick = () => {
    pausedAt = pausedAt ? "" : new Date().toLocaleTimeString("pt-BR");
    pause.textContent = pausedAt ? "Retomar lista" : "Pausar lista";
    sync();
  };
  query.oninput = () => {
    byId("process-scroll").scrollTop = 0;
    render();
  };
  clear.onclick = () => { query.value = ""; render(); query.focus(); };
  leaders.ontoggle = render;
  for (const button of table.querySelectorAll("button[data-sort]")) {
    button.onclick = () => {
      const next = button.dataset.sort;
      descending = next === column ? !descending : next !== "name";
      column = next;
      render();
    };
  }
  document.addEventListener("visibilitychange", sync);
  return {
    sync,
    rankBy(key) {
      if (!pausedAt) query.value = "";
      column = key;
      descending = true;
    },
  };
})();
