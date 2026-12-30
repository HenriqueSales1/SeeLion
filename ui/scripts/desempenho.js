"use strict";

const performancePage = (() => {
  const number = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
  const frequency = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const samples = 60;
  let latest, timer;
  let reading = false;
  let frozen = false;
  let coresVisible = Boolean(window.__SYSMON_PREFERENCES__?.cores);

  function set(id, value) {
    const node = $(id);
    if (node.textContent !== value) node.textContent = value;
  }

  function chart(id, labels, unit = "%") {
    const figure = $(id);
    figure.append($("chart").content.cloneNode(true));
    const plot = figure.querySelector(".plot");
    const svg = plot.querySelector("svg");
    const area = svg.querySelector("polygon");
    const message = figure.querySelector("p");
    const limit = plot.querySelector(".limit");
    const cursor = plot.querySelector(".cursor");
    const tip = plot.querySelector(".sample");
    if (labels.length > 1) svg.append(svg.querySelector("polyline").cloneNode());
    const lines = svg.querySelectorAll("polyline");
    const graphEnabled = id !== "cpu-chart" || !window.__SYSMON_SEM_SVG__;
    if (!graphEnabled) svg.remove();
    let series, ago, receivedAt;
    let inspecting = false;
    if (graphEnabled) {
      plot.tabIndex = 0;
      plot.setAttribute("role", "slider");
      plot.setAttribute("aria-label", figure.ariaLabel + ". Histórico em segundos");
      plot.setAttribute("aria-description", "Use as setas para percorrer a amostra. Saia do gráfico para voltar ao vivo.");
      plot.setAttribute("aria-valuemin", "0");
    }

    function inspect() {
      const index = series?.[0]?.length - 1 - ago;
      const show = Number.isInteger(index) && index >= 0 && !plot.hidden && graphEnabled;
      cursor.hidden = tip.hidden = !show;
      if (!show) return;
      const x = 100 * (1 - ago / (samples - 1)) + "%";
      cursor.style.left = x;
      const when = inspecting
        ? "Pausa · " + new Date(receivedAt - ago * 1000).toLocaleTimeString("pt-BR")
        : ago ? "Há " + ago + " s" : "Agora";
      tip.textContent = [when, ...series.map((values, i) =>
        labels[i] + " " + number.format(values[index]) + unit)].join("\n");
      const width = plot.clientWidth;
      const point = width * (1 - ago / (samples - 1));
      const available = width - tip.offsetWidth;
      const left = point + 6 <= available ? point + 6 : point - tip.offsetWidth - 6;
      tip.style.left = Math.max(0, Math.min(left, available)) + "px";
    }

    function selectSample(offset) {
      ago = Math.min(series[0].length - 1, Math.max(0, offset));
      inspect();
      plot.setAttribute("aria-valuenow", String(series[0].length - 1 - ago));
      plot.setAttribute("aria-valuetext", tip.textContent.replaceAll("\n", ", "));
    }
    plot.onfocus = () => {
      if (!plot.matches(":focus-visible") || !series?.[0]?.length) return;
      inspecting = true;
      selectSample(0);
    };
    plot.onkeydown = event => {
      if (!series?.[0]?.length) return;
      const current = ago ?? 0;
      const offsets = { ArrowLeft: current + 1, ArrowDown: current + 1,
        ArrowRight: current - 1, ArrowUp: current - 1, Home: series[0].length - 1, End: 0 };
      if (!Object.hasOwn(offsets, event.key)) return;
      event.preventDefault();
      inspecting = true;
      selectSample(offsets[event.key]);
    };
    plot.onblur = () => { inspecting = false; ago = undefined; inspect(); };
    plot.onpointermove = event => {
      if (inspecting) return;
      const bounds = plot.getBoundingClientRect();
      ago = Math.round((bounds.right - event.clientX) / bounds.width * (samples - 1));
      inspect();
    };
    plot.onpointerleave = () => { if (!inspecting) { ago = undefined; inspect(); } };

    return (data, unavailable, max = 100) => {
      if (inspecting && data?.[0]?.length) return;
      series = data;
      receivedAt = Date.now();
      plot.hidden = !data?.[0]?.length;
      message.hidden = !plot.hidden;
      message.textContent = plot.hidden ? unavailable : "";
      if (plot.hidden || !graphEnabled) return;
      plot.setAttribute("aria-valuemax", String(data[0].length - 1));
      plot.setAttribute("aria-valuenow", String(data[0].length - 1));
      plot.removeAttribute("aria-valuetext");
      limit.textContent = number.format(max) + unit;
      data.forEach((values, i) => {
        const start = (samples - values.length) * 10;
        const points = values.map((v, j) => {
          const y = 100 - Math.min(100, Math.max(0, v * 100 / max));
          return (start + j * 10) + "," + y.toFixed(2);
        }).join(" ");
        lines[i].setAttribute("points", points);
        if (i === 0) area.setAttribute("points", start + ",100 " + points + " 590,100");
      });
      inspect();
    };
  }

  const cpuChart = chart("cpu-chart", ["CPU"]);
  const memoryChart = chart("memory-chart", ["Memória"]);
  const gpuChart = chart("gpu-chart", ["GPU"]);
  const diskChart = chart("disk-chart", ["Leitura", "Gravação"], " MiB/s");

  function uptime(seconds) {
    const days = Math.floor(seconds / 86400);
    const hours = Math.floor(seconds / 3600) % 24;
    const minutes = Math.floor(seconds / 60) % 60;
    return (days ? days + "d " : "") + hours + "h " + minutes + "min";
  }

  function renderCores(values) {
    const grid = $("core-grid");
    const maxCols = Math.max(1, Math.floor((grid.clientWidth + 6) / (values.length >= 100 ? 88 : 72)));
    const maxRows = Math.max(1, Math.floor((grid.clientHeight + 6) / 24));
    const count = Math.min(maxCols * maxRows, values.length);
    let columns = Math.min(maxCols, count);
    for (let n = columns; n >= Math.ceil(count / maxRows) && n > 0; n--) {
      if (count % n === 0 && n >= Math.sqrt(count)) { columns = n; }
    }
    grid.style.setProperty("--columns", Math.max(1, columns));
    while (grid.childElementCount > count) grid.lastChild.remove();
    while (grid.childElementCount < count) {
      const item = document.createElement("div");
      item.append(Object.assign(document.createElement("progress"), { className: "sl-progress" }), document.createElement("span"));
      grid.append(item);
    }
    for (const [i, item] of Array.from(grid.children).entries()) {
      const [bar, text] = item.children;
      bar.hidden = i === count - 1 && count < values.length;
      bar.max = 100;
      bar.value = values[i];
      bar.ariaLabel = "Processador lógico " + (i + 1);
      text.textContent = bar.hidden ? "+" + (values.length - i) : (i + 1) + " · " + Math.round(values[i]) + "%";
    }
  }

  function renderCpu(cpu, waiting) {
    const showCores = coresVisible && !!cpu?.cores.length;
    $("cores-view").disabled = !cpu?.cores.length;
    $("graph-view").setAttribute("aria-pressed", String(!showCores));
    $("cores-view").setAttribute("aria-pressed", String(showCores));
    $("cpu-chart").hidden = showCores;
    $("core-grid").hidden = !showCores;
    if (showCores) renderCores(cpu.cores);
    else cpuChart([cpu?.history], waiting);
    set("model", cpu?.model || waiting);
    $("model").title = cpu?.model || "";
    set("usage", cpu ? number.format(cpu.history.at(-1)) : "—");
    set("cores", cpu ? (cpu.physical || "—") + " / " + cpu.cores.length : "—");
    set("frequency", cpu?.mhz ? frequency.format(cpu.mhz / 1000) + " GHz" : "—");
    set("peak", cpu ? number.format(Math.max(...cpu.history)) + "%" : "—");
    set("uptime", cpu ? uptime(cpu.uptime) : "—");
    statistics("cpu", cpu?.history);
  }

  function device(key, devices) {
    const select = $(key + "-select");
    const name = $(key + "-name");
    const labels = devices.map((item, i) => item.label || (i + 1) + " · " + item.name);
    const active = devices.find(item => item.id === select.value) || devices[0];
    if (devices.length !== select.length || devices.some((item, i) =>
      item.id !== select.options[i].value || labels[i] !== select.options[i].text)) {
      select.replaceChildren(...devices.map((item, i) => new Option(labels[i], item.id)));
      if (active) select.value = active.id;
    }
    select.hidden = devices.length < 2;
    name.hidden = !select.hidden;
    select.title = select.selectedOptions[0]?.text || "";
    name.textContent = active?.name || active?.label || "";
    name.title = name.textContent;
    return active;
  }

  function renderGpu(gpus, waiting) {
    const gpu = device("gpu", gpus || []);
    const message = !gpus ? waiting : gpu ? "Uso indisponível para este driver." : "Nenhuma GPU detectada pelo Windows.";
    const history = gpu?.history;
    gpuChart([history], message);
    statistics("gpu", history);
    set("gpu-usage", history?.length ? number.format(history.at(-1)) : "—");
    for (const key of ["dedicated", "shared"]) {
      const total = gpu?.[key + "_total"];
      const used = gpu?.[key + "_used"];
      const capacity = number.format(total) + " GiB";
      const amount = used == null ? capacity : number.format(used) + " / " + capacity;
      set(key, total ? amount : "—");
      $(key).title = used == null ? "Capacidade total" : "Em uso / total";
      $(key).parentElement.hidden = !total;
    }
    set("temperature", gpu?.temperature == null ? "—" : gpu.temperature + " °C");
    $("temperature").parentElement.hidden = gpu?.temperature == null;
  }

  function renderMemory(memory, waiting) {
    const history = memory?.total ? memory.history : null;
    statistics("memory", history);
    memoryChart([history], memory ? "Medição de memória indisponível." : waiting);
    set("memory-usage", history ? number.format(history.at(-1)) : "—");
    set("memory-summary", history ? number.format(memory.used) + " GiB em uso" : "");
    set("available", history ? number.format(Math.max(0, memory.total - memory.used)) + " GiB" : "—");
    set("total", history ? number.format(memory.total) + " GiB" : "—");
    set("memory-peak", history ? number.format(Math.max(...history)) + "%" : "—");
  }

  function renderDisks(data, waiting) {
    const disk = device("disk", data?.disks || []);
    const rates = disk?.read.length && disk.write.length;
    if (expanded?.id === "disks") {
      showDetails(["Leitura média", "Pico de leitura", "Gravação média", "Pico de gravação"],
        [average(disk?.read), peak(disk?.read), average(disk?.write), peak(disk?.write)], " MiB/s");
    }
    const max = rates ? Math.max(10, 1.2 * Math.max(...disk.read, ...disk.write)) : 10;
    diskChart(rates ? [disk.read, disk.write] : null, disk ? "Medição indisponível para este disco." : waiting, max);
    for (const key of ["read", "write"]) {
      set(key, rates ? number.format(disk[key].at(-1)) + " MiB/s" : "—");
    }
    const volumes = $("volumes");
    const drives = (data?.volumes || []).filter(drive =>
      disk?.id === "all" || disk?.volumes.includes(drive.name));
    while (volumes.childElementCount > drives.length) volumes.lastChild.remove();
    for (const [i, drive] of drives.entries()) {
      if (!volumes.children[i]) {
        const row = document.createElement("div");
        row.append(document.createElement("b"), Object.assign(document.createElement("progress"), { className: "sl-progress" }), document.createElement("span"));
        volumes.append(row);
      }
      const [name, bar, amount] = volumes.children[i].children;
      name.textContent = drive.name.length === 1 ? drive.name + ":" : drive.name;
      bar.max = 100;
      bar.value = drive.percent;
      bar.ariaLabel = "Ocupação de " + name.textContent;
      amount.textContent = Math.round(drive.percent) + "% · " + Math.round(drive.used) + " de " + Math.round(drive.total) + " GiB";

    }
  }

  const hardware = $("hardware");
  const cards = Array.from(hardware.querySelectorAll("article"));
  const details = document.createElement("dl");
  details.className = "detail-stats";
  details.ariaLabel = "Histórico disponível no último minuto";
  let expanded;
  const average = series => series?.length ? series.reduce((a, b) => a + b, 0) / series.length : null;
  const peak = series => series?.length ? Math.max(...series) : null;

  function statistics(id, series) {
    if (expanded?.id !== id) return;
    const values = series?.length ? series : [];
    const min = values.length ? Math.min(...values) : null;
    const high = peak(values);
    const range = high == null ? null : high - min;
    const showPeak = id === "gpu";
    showDetails(["Uso mínimo", "Uso médio", showPeak ? "Pico" : "Pico menos mínimo"],
      [min, average(values), showPeak ? high : range], "%", showPeak ? "%" : " p.p.");
  }

  function showDetails(labels, values, unit, lastUnit = unit) {
    if (!details.childElementCount) {
      for (const title of labels) {
        const pair = document.createElement("div");
        const label = document.createElement("dt");
        label.textContent = title;
        pair.append(label, document.createElement("dd"));
        details.append(pair);
      }
    }
    values.forEach((value, i) => {
      const suffix = i === values.length - 1 ? lastUnit : unit;
      const text = value == null ? "—" : number.format(value) + suffix;
      const field = details.children[i].lastChild;
      if (field.textContent !== text) field.textContent = text;
    });
  }

  function enlarge(card) {
    const target = card || expanded;
    expanded = card;
    for (const item of cards) {
      item.hidden = !!card && item !== card;
      item.classList.toggle("expanded", item === card);
      const toggle = item.querySelector(".expand");
      toggle.ariaExpanded = String(item === card);
      toggle.title = toggle.ariaLabel = (item === card ? "Restaurar " : "Ampliar ") + toggle.textContent;
    }
    details.remove();
    details.replaceChildren();
    if (card) card.append(details);
    if (latest && !hardware.hidden) render(latest);
    if (target && !hardware.hidden) target.querySelector(".expand").focus({ preventScroll: true });
  }

  for (const card of cards) {
    const heading = card.querySelector("h2");
    const toggle = document.createElement("button");
    toggle.className = "expand";
    toggle.type = "button";
    toggle.append(...heading.childNodes);
    heading.append(toggle);
    toggle.onclick = () => enlarge(expanded ? null : card);
    card.addEventListener("click", event => {
      if (event.target.closest("button,select,option") || !getSelection().isCollapsed) return;
      toggle.click();
    });
  }
  enlarge(null);
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && expanded && !hardware.hidden) enlarge(null);
  });

  function render(data, waiting = "Aguardando leituras…") {
    latest = data;
    renderCpu(data?.cpu, waiting);
    renderGpu(data?.gpus, waiting);
    renderMemory(data?.memory, waiting);
    renderDisks(data, waiting);
  }

  function visible() {
    return !frozen && !document.hidden && !$("hardware").hidden;
  }

  async function sample() {
    if (!visible() || reading) return;
    reading = true;
    try {
      const data = await window.__TAURI__.core.invoke("performance_snapshot");
      if (visible()) {
        render(data);
        frozen = !!data && window.__SYSMON_AMOSTRA_UNICA__ === true;
      }
    } catch {
      render(null, "Leitura indisponível. Tentando novamente…");
    } finally {
      reading = false;
      if (visible()) timer = setTimeout(sample, 1000);
    }
  }

  function sync() {
    if (hardware.hidden && expanded) enlarge(null);
    clearTimeout(timer);
    if (visible()) void sample();
  }

  function showCores(enabled) {
    if (!latest?.cpu || enabled === coresVisible) return;
    coresVisible = enabled;
    remember("cores", coresVisible ? "1" : "0");
    renderCpu(latest.cpu);
  }
  $("cores-view").onclick = () => showCores(true);
  $("graph-view").onclick = () => showCores(false);
  new ResizeObserver(() => {
    if (coresVisible && latest && !$("hardware").hidden) renderCores(latest.cpu.cores);
  }).observe($("core-grid"));
  $("gpu-select").onchange = () => renderGpu(latest.gpus);
  $("disk-select").onchange = () => renderDisks(latest);
  document.addEventListener("visibilitychange", sync);
  sync();
  return { sync };
})();
