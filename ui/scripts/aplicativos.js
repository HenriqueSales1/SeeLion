"use strict";

const appsPage = (() => {
  const invoke = window.__TAURI__.core.invoke;
  const selection = new Set();
  const compareRows = sortableHeaders($("package-table"), render);
  const selectFiltered = $("select-filtered");
  const detailsToggle = $("package-details");
  const dialog = $("confirmation");
  const key = (p) => JSON.stringify([p.id, p.source]);
  const sourceLabel = (source) => source?.toLowerCase() === "msstore" ? "Microsoft Store" : source;
  const fullIdentity = (p) => [p.id, sourceLabel(p.source)].filter(Boolean).join(" · ");
  const visible = () => !$("apps").hidden && !document.hidden;
  let rows = [], revision = null, progress = "", loaded = false, updatesOnly = false;
  let tracking = false;
  let reading = false, submitting = false, timer, review;
  let homonyms = new Map();
  let updates = [];
  const progressCells = new Map();
  const tbody = $("package-table").tBodies[0];
  const viewport = $("package-table").closest(".scroll");
  let savedScroll = 0;
  let deferred = false;
  viewport.addEventListener("scroll", () => {
    if (visible()) savedScroll = viewport.scrollTop;
  }, { passive: true });

  function releaseRows() {
    if (deferred) return;
    progressCells.clear();
    tbody.replaceChildren();
    deferred = true;
  }
  const stages = {
    queued: "Na fila", running: "Atualizando", download: "Download", updating: "Atualizando",
    installing: "Instalando", permission: "Aguardando permissão", verifying: "A confirmar",
    failed: "Falhou", cancelled: "Cancelada"
  };

  function showProgress() {
    for (const item of updates) {
      const cell = progressCells.get(key(item));
      if (!cell) continue;
      let meter = cell.querySelector(".update-progress");
      if (!meter) {
        meter = document.createElement("div");
        meter.className = "update-progress";
        const bar = document.createElement("progress");
        bar.max = 100;
        meter.append(bar, document.createElement("span"));
        cell.append(meter);
      }
      const bar = meter.firstElementChild;
      const percent = Number.isInteger(item.percent) ? item.percent : null;
      const label = (stages[item.stage] || stages.running) + (percent === null ? "" : " " + percent + "%");
      if (meter.dataset.stage === item.stage && meter.lastElementChild.textContent === label) continue;
      meter.dataset.stage = item.stage;
      meter.lastElementChild.textContent = label;
      bar.setAttribute("aria-label", cell.firstChild.textContent + " · " + label);
      if (percent !== null) bar.value = percent;
      else if (item.stage === "queued") bar.value = 0;
      else bar.removeAttribute("value");
      bar.hidden = ["failed", "cancelled", "verifying"].includes(item.stage);
    }
  }

  function identifyHomonyms(inventory) {
    const byName = new Map();
    for (const p of inventory) {
      const name = p.name.normalize().trim().replace(/\s+/g, " ").toLocaleLowerCase();
      if (!byName.has(name)) byName.set(name, []);
      byName.get(name).push(p);
    }
    const labels = new Map();
    for (const group of byName.values()) {
      if (group.length < 2) continue;
      const ids = new Set(group.map(p => p.id.toLocaleLowerCase()));
      for (const p of group) {
        labels.set(p, ids.size < group.length ? fullIdentity(p) : p.id || sourceLabel(p.source));
      }
    }
    return labels;
  }

  function filtered() {
    const query = $("search").value.trim().toLocaleLowerCase();
    return rows.filter(p => (!updatesOnly || p.available) &&
      (p.name + " " + p.id).toLocaleLowerCase().includes(query));
  }

  function actions(list = filtered()) {
    const chosen = rows.filter(p => selection.has(key(p)));
    const upgradeCount = chosen.filter(p => p.upgrade).length;
    const removeCount = chosen.filter(p => p.uninstall).length;
    const eligible = list.filter(p => p.uninstall);
    const selectedHere = eligible.filter(p => selection.has(key(p))).length;
    const outside = selection.size - selectedHere;
    const busy = Boolean(progress || submitting);
    selectFiltered.disabled = busy || !eligible.length;
    selectFiltered.checked = eligible.length > 0 && selectedHere === eligible.length;
    selectFiltered.indeterminate = selectedHere > 0 && selectedHere < eligible.length;
    $("selection").hidden = !selection.size;
    const summary = selection.size + (selection.size === 1 ? " selecionado" : " selecionados") +
      (outside ? " · " + outside + " fora do filtro" : "");
    if ($("count").textContent !== summary) $("count").textContent = summary;
    $("upgrade").textContent = "Atualizar (" + upgradeCount + ")…";
    $("remove").textContent = "Desinstalar (" + removeCount + ")…";
    $("upgrade").disabled = busy || !upgradeCount;
    $("remove").disabled = busy || !removeCount || removeCount !== chosen.length;
    $("reload").disabled = busy;
  }

  function render() {
    if ($("apps").hidden) return releaseRows();
    const list = filtered().sort(compareRows);
    $("all").textContent = loaded ? "Todos (" + rows.length + ")" : "Todos";
    $("updates").textContent = "Com atualização" + (loaded ? " (" + rows.filter(p => p.available).length + ")" : "");
    $("all").ariaPressed = String(!updatesOnly);
    $("updates").ariaPressed = String(updatesOnly);
    $("empty").hidden = !loaded || list.length > 0;
    $("empty").textContent = rows.length ? "Nenhum aplicativo corresponde a este filtro." : "O WinGet não encontrou aplicativos instalados.";
    progressCells.clear();
    const body = document.createDocumentFragment();
    for (const p of list) {
      const row = document.createElement("tr");
      const box = document.createElement("input");
      box.type = "checkbox";
      box.className = "sl-checkbox sl-checkbox-primary";
      box.disabled = !p.uninstall || Boolean(progress || submitting);
      if (!p.uninstall) box.title = "O WinGet não identificou este pacote de forma única.";
      const identity = homonyms.get(p);
      box.ariaLabel = ["Selecionar " + p.name, identity].filter(Boolean).join(" · ");
      box.checked = selection.has(key(p));
      box.onchange = () => {
        if (box.checked) selection.add(key(p)); else selection.delete(key(p));
        actions();
      };
      row.onclick = event => {
        if (event.target === box || box.disabled || !window.getSelection().isCollapsed) return;
        box.focus({ preventScroll: true });
        box.click();
      };
      row.insertCell().append(box);
      const cell = row.insertCell();
      cell.textContent = p.name;
      progressCells.set(key(p),cell);
      const detail = detailsToggle.checked ? fullIdentity(p) : identity;
      if (detail) {
        const sub = document.createElement("small");
        sub.className = "package-metadata";
        sub.textContent = detail;
        cell.append(sub);
      }
      for (const v of [p.version, p.available]) {
        const version = row.insertCell();
        version.className = "version";
        version.textContent = /^unknown$/i.test(String(v).trim()) ? "Não informada" : v || "—";
        version.title = version.textContent;
      }
      if (p.available) row.lastElementChild.classList.add("available");
      body.append(row);
    }
    tbody.replaceChildren(body);
    showProgress();
    actions(list);
    if (deferred) {
      viewport.scrollTop = savedScroll;
      deferred = false;
    }
  }

  selectFiltered.onchange = () => {
    for (const p of filtered()) {
      if (!p.uninstall) continue;
      if (selectFiltered.checked) selection.add(key(p));
      else selection.delete(key(p));
    }
    render();
  };

  function report(lines) {
    const details = $("results");
    details.hidden = !lines.length;
    details.open = Boolean(lines.length);
    details.querySelector("ul").replaceChildren(...lines.map(text => {
      const li = document.createElement("li");
      li.textContent = text;
      return li;
    }));
  }

  function accept(s) {
    const changed = s.revision !== revision;
    const busyChanged = Boolean(progress) !== Boolean(s.progress);
    updates = s.updates || [];
    progress = s.progress;
    tracking = Boolean(progress);
    markOperation("packages", tracking);
    loaded = s.loaded;
    if (changed || !loaded) {
      if (dialog.open) dialog.close("cancel");
      selection.clear();
      rows = s.rows || [];
      homonyms = identifyHomonyms(rows);
    }
    revision = s.revision;
    if (changed || busyChanged) render();
    else { showProgress(); actions(); }
    if (changed || busyChanged) report(s.report);
    const recovery = s.error ? s.error + " Recarregue a lista. Se o erro persistir, confira o WinGet no Instalador de Aplicativo do Windows." : "";
    $("feedback").textContent = s.progress || recovery ||
      (s.report.length ? "Operação concluída. Confira o resultado por aplicativo." : "");
  }

  async function sync() {
    clearTimeout(timer);
    if ($("apps").hidden) releaseRows();
    else if (deferred) render();
    if (document.hidden || (!visible() && !tracking) || reading || submitting) return;
    reading = true;
    try {
      let s = await invoke("packages_snapshot", { known: revision });
      if (visible() && !s.revision && !s.progress && !s.error) {
        await invoke("packages_refresh");
        s = await invoke("packages_snapshot", { known: revision });
      }
      accept(s);
    } catch (e) {
      tracking = false;
      markOperation("packages", false);
      $("feedback").textContent = "Falha ao consultar o WinGet. Recarregue a lista. " + String(e);
    } finally {
      reading = false;
      if (!document.hidden && tracking) timer = setTimeout(sync, 500);
    }
  }

  async function submit(command, args) {
    if (submitting || reading || progress) return;
    submitting = tracking = true;
    markOperation("packages", true);
    render();
    let failure;
    try {
      await invoke(command, args);
    } catch (e) { failure = String(e); }
    finally {
      submitting = false;
      await sync();
      render();
      if (failure) $("feedback").textContent = failure + " Recarregue a lista antes de tentar novamente.";
    }
  }

  let linked = [];
  const closeLinked = $("close-linked");
  function updateChoice() {
    const close = closeLinked.checked && linked.length > 0;
    $("linked-warning").hidden = !close;
    $("confirm-action").textContent = close ? "Encerrar e desinstalar" : "Desinstalar";
  }
  closeLinked.onchange = updateChoice;

  async function checkRunning(request) {
    const status = $("linked-status");
    const list = $("linked-tasks");
    status.textContent = "Procurando processos desta conta…";
    list.replaceChildren();
    $("confirm-action").disabled = true;
    try {
      const matches = await invoke("packages_related", { keys: request.keys, revision: request.revision });
      if (review !== request) return;
      linked = matches;
      status.textContent = matches.length ? "Processos identificados nesta conta" :
        "Nenhum vínculo confirmado. Feche os aplicativos abertos antes de continuar.";
      list.replaceChildren(...matches.map(({name, task}) => {
        const item = document.createElement("li");
        item.textContent = name + " · " + task.name + " (PID " + task.pid + ")";
        item.title = task.path;
        return item;
      }));
      $("linked-choice").hidden = !matches.length;
    } catch {
      if (review === request) status.textContent = "Não foi possível consultar os processos. Feche os aplicativos manualmente.";
    } finally {
      if (review === request) $("confirm-action").disabled = false;
    }
  }

  function confirm(action) {
    const items = rows.filter(p => selection.has(key(p)) && (action === "upgrade" ? p.upgrade : p.uninstall));
    if (!items.length || submitting || progress) return;
    const upgrading = action === "upgrade";
    $("confirm-title").textContent = upgrading ? "Atualizar aplicativos?" : "Desinstalar aplicativos?";
    $("confirm-copy").textContent = upgrading ? "O WinGet atualizará os aplicativos abaixo. Se algum precisar de permissão de administrador, o Windows pedirá sua autorização." : "O WinGet removerá estes aplicativos do computador.";
    $("confirm-action").textContent = upgrading ? "Atualizar" : "Desinstalar";
    $("targets").replaceChildren(...items.map(p => {
      const li = document.createElement("li");
      li.textContent = p.name + " · " + fullIdentity(p) +
        (upgrading ? " · " + p.version + " → " + p.available : "");
      return li;
    }));
    review = { action, revision, keys: items.map(p => [p.id,p.source]) };
    linked = [];
    closeLinked.checked = false;
    $("linked-review").hidden = upgrading;
    $("linked-choice").hidden = $("linked-warning").hidden = true;
    $("confirm-action").disabled = false;
    if (!upgrading) void checkRunning(review);
    dialog.returnValue = "";
    dialog.showModal();
  }

  dialog.onclose = () => {
    const args = review;
    review = null;
    if (args && dialog.returnValue === "apply") {
      if (args.action === "uninstall" && closeLinked.checked && linked.length) args.close = linked;
      submit("packages_apply", args);
      $("search").focus();
    }
  };
  $("reload").onclick = () => submit("packages_refresh");
  $("search").oninput = render;
  detailsToggle.onchange = render;
  $("all").onclick = () => { updatesOnly = false; render(); };
  $("updates").onclick = () => { updatesOnly = true; render(); };
  $("clear").onclick = () => { selection.clear(); render(); $("search").focus(); };
  $("upgrade").onclick = () => confirm("upgrade");
  $("remove").onclick = () => confirm("uninstall");
  document.addEventListener("visibilitychange", sync);
  return { sync };
})();
