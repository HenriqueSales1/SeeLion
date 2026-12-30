"use strict";

(() => {
  const invoke = window.__TAURI__.core.invoke;
  const check = $("release-check");
  const download = $("release-download");
  const status = $("release-status");
  const version = $("release-version");
  const messages = {
    idle: "Verifique a versão",
    checking: "Consultando GitHub…",
    current: "Versão em dia",
    available: "Nova versão disponível",
    unpublished: "Nenhuma versão publicada",
    unavailable: "Repositório indisponível no GitHub",
    error: "Confira a conexão e tente novamente",
  };
  let timer, generation = 0;

  const gear = $("settings");
  const notice = $("update-notice");
  const reminderKey = "release-reminder";
  let announced = "";

  function positionNotice() {
    if (!notice.matches(":popover-open")) return;
    const anchor = gear.getBoundingClientRect();
    if (!anchor.width || !anchor.height) {
      notice.hidePopover();
      return;
    }
    const middle = anchor.top + anchor.height / 2;
    const top = Math.max(8, Math.min(middle - notice.offsetHeight / 2, innerHeight - notice.offsetHeight - 8));
    notice.style.left = Math.min(anchor.right + 14, innerWidth - notice.offsetWidth - 8) + "px";
    notice.style.top = top + "px";
    notice.style.setProperty("--pointer", (middle - top) + "px");
  }

  function notify(tag) {
    if (!tag) {
      if (notice.matches(":popover-open")) notice.hidePopover();
      return;
    }
    if (announced === tag || document.hidden || document.querySelector("dialog[open]")) return;
    try {
      const reminder = JSON.parse(localStorage.getItem(reminderKey));
      if (reminder?.tag === tag && reminder.until > Date.now()) return;
    } catch {}
    $("update-title").textContent = xpTheme.active
      ? "Parece que o SeeLion " + tag + " já está disponível!"
      : "SeeLion " + tag + " disponível";
    notice.showPopover();
    positionNotice();
    if (notice.matches(":popover-open")) announced = tag;
  }

  $("update-later").onclick = () => {
    try {
      localStorage.setItem(reminderKey, JSON.stringify({ tag: announced, until: Date.now() + 86400000 }));
    } catch {}
    notice.hidePopover();
  };
  $("update-view").onclick = () => {
    notice.hidePopover();
    gear.click();
    download.scrollIntoView({ block: "center" });
    download.focus({ preventScroll: true });
  };
  const layout = new ResizeObserver(positionNotice);
  layout.observe(notice);
  layout.observe(gear);
  window.addEventListener("resize", positionNotice);
  gear.closest("aside").addEventListener("scroll", positionNotice, { passive: true });

  function render(snapshot) {
    const { version: value, status: phase, available } = snapshot;
    version.textContent = value;
    version.title = "SeeLion " + value;
    check.disabled = phase === "checking";
    check.querySelector("img").src = check.disabled ? "loader-circle.svg" : "refresh-cw.svg";
    const message = messages[phase] || messages.error;
    check.title = check.ariaLabel = "Verificar versão · SeeLion " + value + " · " + message;
    status.title = available ? "Baixar " + available + " no GitHub" : message;
    status.textContent = message;
    status.hidden = false;
    if (available) status.textContent = "Disponível " + available;
    $("settings").classList.toggle("has-update", phase === "available");
    $("settings").title = $("settings").ariaLabel = phase === "available"
      ? "Configurações · nova versão disponível" : "Configurações";
    download.hidden = phase !== "available";
    notify(phase === "available" ? available : null);
    download.title = download.ariaLabel = available ? "Baixar " + available + " no GitHub" : "Baixar nova versão";
  }

  async function sync() {
    clearTimeout(timer);
    const request = ++generation;
    if (document.hidden) return;
    try {
      const snapshot = await invoke("release_snapshot");
      if (request !== generation) return;
      render(snapshot);
      if (snapshot.status === "checking") timer = setTimeout(sync, 500);
    } catch {
      if (request !== generation) return;
      notify(null);
      gear.classList.remove("has-update");
      gear.title = gear.ariaLabel = "Configurações";
      status.hidden = false;
      status.textContent = messages.error;
      download.hidden = true;
      check.disabled = false;
    }
  }

  check.onclick = async () => {
    if (check.disabled) return;
    check.disabled = true;
    ++generation;
    try { await invoke("release_check"); }
    catch { status.textContent = messages.error; }
    finally { await sync(); }
  };
  download.onclick = async () => {
    try { await invoke("release_open"); }
    catch (e) {
      download.hidden = true;
      status.hidden = false;
      status.textContent = "Falha ao abrir o download. Verifique a versão novamente.";
      status.title = status.textContent + " " + String(e);
    }
  };

  document.addEventListener("visibilitychange", sync);
  sync();
})();
