"use strict";

(() => {
  const root = document.documentElement;
  function updateFocus() {
    root.classList.toggle("motion-paused", document.hidden || !document.hasFocus());
  }
  window.addEventListener("focus", updateFocus);
  window.addEventListener("blur", updateFocus);
  document.addEventListener("visibilitychange", updateFocus);
  updateFocus();

  if (!navigator.getBattery) return;
  navigator.getBattery().then(battery => {
    function updatePower() {
      root.classList.toggle("on-battery", !battery.charging);
      const note = document.getElementById("battery-note");
      if (note) note.hidden = battery.charging;
    }
    battery.addEventListener("chargingchange", updatePower);
    updatePower();
  }).catch(() => {
    // Some WebView2 profiles restrict access to battery status.
  });
})();
