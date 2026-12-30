"use strict";

const shortcut = (() => {
  const button = document.getElementById("capture-key");
  const win = document.getElementById("include-win");
  const feedback = document.getElementById("shortcut-error") || document.getElementById("error");
  const labels = { Space: "Espaço", Super: "Win", ArrowUp: "Cima", ArrowDown: "Baixo",
    ArrowLeft: "Esquerda", ArrowRight: "Direita", Period: ".", Comma: ",", Slash: "/" };
  const display = value => value.split("+").map(token => labels[token] || token).join(" + ");
  const useWinSpace = document.getElementById("win-space");
  const winSpace = "Super+Space";
  let current = "";
  let previous = "";
  let replacing = false;
  let candidate = "";
  let recording = false;
  let winDown = false;

  function render() {
    win.hidden = !recording;
    button.ariaPressed = String(recording);
    button.textContent = recording ? "Pressione as teclas…" :
      candidate && candidate !== current ? display(candidate) : "Gravar atalho";
    button.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function stop() {
    recording = winDown = false;
    win.ariaPressed = "false";
    render();
  }

  useWinSpace.onchange = () => {
    if (useWinSpace.checked && candidate !== winSpace) previous = candidate;
    candidate = useWinSpace.checked ? winSpace : previous;
    feedback.textContent = "";
    stop();
  };

  button.onclick = () => {
    if (recording) return stop();
    recording = true;
    feedback.textContent = "";
    button.focus({ preventScroll: true });
    render();
  };
  win.onclick = () => {
    const enabled = win.ariaPressed !== "true";
    win.ariaPressed = String(enabled);
    button.textContent = enabled ? "Win + …" : "Pressione as teclas…";
    feedback.textContent = "";
    button.focus({ preventScroll: true });
  };

  function capture(event) {
    if (!recording || (event.target !== button && event.target !== win)) return;
    if (event.key === "Tab" || (event.target === win && ["Enter", " "].includes(event.key))) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat || event.isComposing) return;
    if (event.key === "Escape") {
      candidate = current;
      useWinSpace.checked = replacing;
      return stop();
    }
    const meta = ["Meta", "OS"].includes(event.key) || /^(Meta|OS)(Left|Right)$/.test(event.code);
    if (meta) winDown = true;
    const mods = [];
    if (event.ctrlKey) mods.push("Ctrl");
    if (event.altKey) mods.push("Alt");
    if (event.shiftKey) mods.push("Shift");
    if (event.metaKey || winDown || win.ariaPressed === "true") mods.push("Super");
    if (meta || ["Control", "Shift", "Alt", "AltGraph"].includes(event.key)) {
      if (mods.length) button.textContent = display(mods.join("+")) + " + …";
      return;
    }
    const code = event.code.replace(/^Key([A-Z])$/, "$1").replace(/^Digit([0-9])$/, "$1");
    if (!code || (!mods.some(m => m !== "Shift") && !/^F\d+$/.test(code))) {
      feedback.textContent = "Combine uma tecla com Ctrl, Alt ou Win, ou use uma tecla de função.";
      return;
    }
    candidate = [...mods, code].join("+");
    if (candidate !== winSpace) useWinSpace.checked = false;
    button.focus({ preventScroll: true });
    stop();
    feedback.textContent = "";
  }

  document.addEventListener("keydown", capture, true);
  document.addEventListener("keyup", event => {
    if (!recording) return;
    if (!event.metaKey) winDown = false;
    if (!event.ctrlKey && !event.altKey && !event.shiftKey && !winDown) {
      button.textContent = win.ariaPressed === "true" ? "Win + …" : "Pressione as teclas…";
    }
  });
  button.form.addEventListener("focusout", event => {
    if (!recording || event.relatedTarget === button || event.relatedTarget === win) return;
    const lostWin = winDown;
    stop();
    if (lostWin) feedback.textContent = "O Windows interceptou o atalho. Clique em Gravar atalho e depois em Incluir Win.";
  });
  window.addEventListener("blur", () => { if (recording) stop(); });

  function set(binding) {
    current = candidate = binding?.key || "";
    replacing = useWinSpace.checked = Boolean(binding?.replaceWindows);
    previous = replacing || current === winSpace ? binding?.previous || "" : current;
    stop();
  }

  function canSave(active) {
    return !recording && (candidate !== current || useWinSpace.checked !== replacing || (!active && !!candidate));
  }

  function args(key) {
    return { key, replaceWindows: key === winSpace && useWinSpace.checked };
  }

  return { display, set, canSave, args, value: () => recording ? "" : candidate };
})();
