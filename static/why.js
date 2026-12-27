"use strict";
(() => {
  document.documentElement.classList.add("js");
  const $ = (s) => document.querySelector(s);
  const all = (s) => [...document.querySelectorAll(s)];
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  function open(n, scroll = true) {
    const c = $("#c" + n);
    for (let i = 1; i <= n; i++) $("#c" + i).classList.remove("locked");
    if (scroll) c.scrollIntoView({ behavior: calm ? "auto" : "smooth" });
    onScroll();
  }
  const later = (n) => setTimeout(() => open(n), 1400);
  all("[data-go]").forEach((b) => b.addEventListener("click", () => open(+b.dataset.go)));
  $("#all").addEventListener("click", () => { open(8, false); all(".flip").forEach((f) => f.classList.add("on")); $("#c1").scrollIntoView(); });

  // 1: the ad. The timer only starts once the story does, and loops, like many do.
  let left = 30;
  setInterval(() => {
    if ($("#c1").getBoundingClientRect().top > innerHeight) return;
    left = left > 0 ? left - 1 : 30;
    $("#timer").textContent = "00:" + String(left).padStart(2, "0");
  }, 1000);
  $("#buy").addEventListener("click", () => {
    $("#phone").classList.remove("shake"); void $("#phone").offsetWidth; $("#phone").classList.add("shake");
    $("#say1").textContent = "Order placed. Three days later the box is still unopened. Rewind, and try “Wait…”.";
  });
  $("#hold").addEventListener("click", () => { $("#say1").textContent = "The timer ran out… and started again. Hmm."; left = 2; later(2); });

  // 2: repeats
  let seen = 1;
  $("#again").addEventListener("click", () => {
    seen += 1;
    const lines = ["", "", "Funny, that again.", "Maybe you do need them?", "You can picture yourself wearing them."];
    $("#say2").textContent = `Seen ${seen} times. ${lines[seen]}`;
    if (seen === 4) { $("#again").disabled = true; later(3); }
  });
  all(".flip").forEach((f) => f.addEventListener("click", () => f.classList.toggle("on")));

  // 4: freeze
  $("#freeze").addEventListener("click", (e) => {
    $("#stage").classList.add("frozen"); e.target.disabled = true; e.target.textContent = "Frozen for 48 hours"; later(5);
  });

  // 5: trigger
  const who = [["📣", "Siren", "Discounts and urgency are pulling you."], ["🔁", "Echo", "Seeing it often can feel like wanting it."],
    ["🌫️", "Fog", "A parcel as sunshine after a grey day."], ["🧭", "Compass", "This looks like a real need. Compare, then choose."]];
  all("#why button").forEach((b) => b.addEventListener("click", () => {
    const [face, name, line] = who[+b.dataset.w];
    all("#why button").forEach((x) => x.classList.toggle("primary", x === b));
    const box = $("#who"); box.hidden = false;
    box.innerHTML = `<div class="face">${face}</div><h3>Meet ${name}</h3><p>${line}</p>`;
    $("#toWait").hidden = false;
  }));

  // 6: melt. The same picture moves down to where time passes.
  $("#time").addEventListener("input", (e) => {
    const h = +e.target.value, stage = $("#stage");
    if (stage.parentNode !== $("#melt")) { $("#melt").append(stage); stage.classList.add("frozen"); }
    stage.style.setProperty("--o", 1 - h / 56);
    $("#say6").textContent = h + " hours. " + (h < 12 ? "The want is still loud." : h < 30 ? "The hurry is fading." : h < 48 ? "You can think about it calmly." : "Thawed. Time to decide.");
    if (h === 48) later(7);
  });

  // 7: decide
  function finish(text) { $("#end").textContent = text; $("#let").disabled = $("#want").disabled = true; setTimeout(() => open(8), 2600); }
  $("#let").addEventListener("click", () => {
    const stage = $("#stage");
    $("#c7").insertBefore(stage, $("#end")); stage.style.setProperty("--o", 0.6); stage.classList.add("broke");
    $("#jarchip").hidden = false; $("#jarchip").innerHTML = '<span class="gold">₹2,499</span> not spent';
    finish("The ice shatters into coins for your goal jar.");
    stage.scrollIntoView({ block: "center", behavior: calm ? "auto" : "smooth" });
  });
  $("#want").addEventListener("click", () => finish("Chosen, not chased. You bought it because you wanted to, not because a timer told you to."));
  $("#replay").addEventListener("click", () => { scrollTo(0, 0); location.reload(); });

  function onScroll() {
    const room = document.documentElement.scrollHeight - innerHeight;
    $("#bar").style.width = (room > 0 ? (scrollY / room) * 100 : 0) + "%";
  }
  addEventListener("scroll", onScroll, { passive: true });
  if (!calm) for (let i = 0; i < 16; i++) {
    const s = document.createElement("span");
    s.className = "snow"; s.textContent = "❄"; s.setAttribute("aria-hidden", "true");
    s.style.cssText = `left:${Math.random() * 100}vw;font-size:${8 + Math.random() * 10}px;animation-duration:${9 + Math.random() * 10}s;animation-delay:-${Math.random() * 15}s`;
    document.body.append(s);
  }
})();
