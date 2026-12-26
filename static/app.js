import * as art from "./art.js";
import * as store from "./store.js";

const $ = (selector) => document.querySelector(selector);
const view = $("#view");
const sheet = $("#sheet");
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const rupees = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const MAX_BYTES = 5 * 1024 * 1024;

let state = store.load();
let tab = "freezer";
let cards = []; // functions that refresh each freezer card
let opener; // id of the button that opened the sheet
let shownAt = 0; // when the sheet last changed, to ignore the second half of a double-click
let flow = 0; // changes when the sheet closes, so late replies are ignored

let features = {}; // voice switches from the server: { listen, speak }

const GUIDE = {
  siren: {
    name: "Siren", pull: "Discounts and urgency",
    line: "“Only today!” The clock in the ad is loud. Yours can be slower.",
    tip: "Write down the price now. Check it again in two days: many “last chance” deals come back.",
  },
  echo: {
    name: "Echo", pull: "The ad keeps coming back",
    line: "Seeing a thing often can feel a lot like wanting it.",
    tip: "Use “Hide ad” or “Not interested” the next time it follows you around.",
  },
  fog: {
    name: "Fog", pull: "Mood, boredom, stress",
    line: "When a day feels grey, a parcel can look like sunshine.",
    tip: "Try ten minutes of something else first: tea, a walk, a call. Then look again.",
  },
  compass: {
    name: "Compass", pull: "A real need",
    line: "This one seems to point somewhere useful. It can wait with you while you compare.",
    tip: "Use the 48 hours to compare two options, so you choose the one that fits best.",
  },
};

/* ---------- helpers ---------- */

function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith("on")) el.addEventListener(key.slice(2), value);
    else if (key in el && key !== "list") el[key] = value;
    else el.setAttribute(key, value);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}
const button = (label, onclick, className = "") => h("button", { type: "button", className, onclick }, label);
const wait = (ms) => new Promise((done) => { setTimeout(done, calm.matches ? 0 : ms); });

/** Run fn(0..1) over ms. Finishes even if the tab is in the background. */
function tween(ms, fn) {
  if (calm.matches) { fn(1); return Promise.resolve(); }
  return new Promise((done) => {
    const start = performance.now();
    let over = false;
    const finish = () => { if (!over) { over = true; fn(1); done(); } };
    const step = (now) => {
      if (over) return;
      const t = Math.min(1, Math.max(0, (now - start) / ms));
      if (t >= 1) { finish(); return; }
      fn(t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) ** 2);
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    setTimeout(finish, ms + 200);
  });
}

let toastTimer;
function toast(text) {
  $("#toast").textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $("#toast").textContent = ""; }, 5000);
}

function commit() {
  if (!store.save(state)) toast("Your browser would not save this. Private mode or full storage can cause that.");
}

async function api(path, body, type = "json") {
  const isForm = body instanceof FormData;
  let response;
  try {
    response = await fetch(path, {
      method: "POST",
      body: isForm ? body : JSON.stringify(body),
      headers: isForm ? {} : { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(120000),
    });
  } catch {
    throw new Error("We could not reach the server. You can carry on by hand.");
  }
  if (response.ok && type === "blob") return response.blob();
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error?.message || "Something went wrong on our side. You can carry on by hand.");
  return data;
}

function timeLeft(item) {
  const minutes = Math.ceil((item.frozenAt + store.HOLD_MS - Date.now()) / 60000);
  if (minutes <= 0) return "Ready to decide";
  return minutes >= 60 ? `${Math.ceil(minutes / 60)}h left` : `${minutes} min left`;
}
const seenText = (n) => `Seen ${n} ${n === 1 ? "time" : "times"}`;

/* ---------- voice: only ever after a tap ---------- */

const MAX_SPEAK_SECONDS = 25; // Sarvam allows 30
let stopAudio = null; // stops whatever is recording or playing
let audioTurn = 0; // changes on every stop, so late work is dropped
function quiet() {
  audioTurn += 1;
  const stop = stopAudio;
  stopAudio = null;
  if (stop) stop();
}

const recordingType = () => (window.MediaRecorder && navigator.mediaDevices?.getUserMedia
  ? ["audio/webm;codecs=opus", "audio/mp4"].find((type) => MediaRecorder.isTypeSupported(type)) : null);

const MIC_PROBLEMS = {
  NotAllowedError: "The microphone is blocked. You can type instead, or allow it in your browser settings.",
  NotFoundError: "We could not find a microphone. Please type your answer.",
};

/** A button that records one spoken answer and adds the words to a text box. */
function micButton(field, question) {
  const label = h("span", {}, "Speak");
  const hint = h("span", { className: "small", role: "status" });
  let recorder = null;
  let startedAt = 0;
  const idle = () => { label.textContent = "Speak"; mic.disabled = false; mic.classList.remove("on"); delete mic.dataset.busy; };

  async function record() {
    quiet();
    const mine = audioTurn;
    hint.textContent = "";
    mic.disabled = true;
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
    } catch (error) {
      idle();
      hint.textContent = MIC_PROBLEMS[error.name] || "The microphone did not start. Please type your answer.";
      return;
    }
    const free = () => stream.getTracks().forEach((track) => track.stop());
    if (mine !== audioTurn) { free(); idle(); return; } // closed while the browser was asking
    const chunks = [];
    recorder = new MediaRecorder(stream, { mimeType: recordingType(), audioBitsPerSecond: 32000 });
    recorder.ondataavailable = (event) => chunks.push(event.data);
    startedAt = Date.now();
    const tick = () => {
      const left = MAX_SPEAK_SECONDS - Math.floor((Date.now() - startedAt) / 1000);
      if (left <= 0) recorder.stop(); else label.textContent = `Stop (${left}s)`;
    };
    const timer = setInterval(tick, 250);
    const stop = () => { if (recorder.state !== "inactive") recorder.stop(); };
    recorder.onstop = () => {
      clearInterval(timer);
      free();
      if (stopAudio === stop) stopAudio = null;
      if (mine === audioTurn) send(new Blob(chunks, { type: recorder.mimeType.split(";")[0] })); else idle();
    };
    recorder.start();
    stopAudio = stop;
    mic.dataset.busy = "yes";
    mic.disabled = false;
    mic.classList.add("on");
    tick();
  }

  async function send(blob) {
    if (Date.now() - startedAt < 800 || !blob.size) { idle(); hint.textContent = "We did not catch that. Try again or type."; return; }
    mic.disabled = true;
    label.textContent = "Listening…";
    const form = new FormData();
    form.append("file", blob, "answer");
    try {
      const { transcript } = await api("api/transcribe", form);
      field.value = [field.value.trim(), transcript].filter(Boolean).join(" ").slice(0, field.maxLength);
      hint.textContent = "Written by Sarvam Saaras from your voice. Edit anything that looks off.";
    } catch (error) {
      hint.textContent = error.message;
    }
    idle();
  }

  const mic = h("button", {
    type: "button", ariaLabel: `Speak your answer: ${question}`,
    onclick: () => {
      if (recorder?.state !== "recording") record();
      else if (Date.now() - startedAt > 500) recorder.stop(); // not the second half of a double-click
    },
  }, art.icon("mic"), label);
  return h("div", { className: "voice" }, mic, hint);
}

/** A button that reads text aloud. A second tap stops it. */
function playButton(name, text) {
  if (!features.speak) return null;
  const label = h("span", {}, name);
  const hint = h("span", { className: "small", role: "status" });
  let url = null; // kept, so playing again costs nothing
  let playing = false;
  const face = (name) => player.firstChild.replaceWith(art.icon(name));
  const idle = () => { playing = false; face("play"); label.textContent = name; player.disabled = false; player.classList.remove("on"); };

  async function play() {
    quiet();
    const mine = audioTurn;
    stopAudio = idle;
    hint.textContent = "";
    player.disabled = true;
    label.textContent = "Loading…";
    try {
      url = url || URL.createObjectURL(await api("api/speak", { text }, "blob"));
    } catch (error) {
      if (mine === audioTurn) { idle(); hint.textContent = error.message; }
      return;
    }
    if (mine !== audioTurn) return;
    const audio = new Audio(url);
    audio.onended = idle;
    stopAudio = () => { audio.pause(); idle(); };
    try {
      await audio.play();
      if (mine !== audioTurn) return;
      playing = true;
      player.disabled = false;
      player.classList.add("on");
      face("stop");
      label.textContent = "Stop";
      hint.textContent = "Read aloud by Sarvam Bulbul.";
    } catch {
      if (mine !== audioTurn) return;
      idle();
      hint.textContent = "Your browser held the sound back. Tap once more to play it.";
    }
  }

  const player = h("button", { type: "button", onclick: () => { if (playing) quiet(); else play(); } }, art.icon("play"), label);
  return h("div", { className: "voice" }, player, hint);
}

/* ---------- sheet ---------- */

function show(title, ...content) {
  quiet();
  const heading = h("h2", { id: "sheet-title", tabIndex: -1 }, title);
  sheet.replaceChildren(
    h("div", { className: "sheet-top" }, heading,
      h("button", { type: "button", className: "round", ariaLabel: "Close", onclick: closeSheet }, art.icon("close"))),
    ...content.flat(Infinity).filter(Boolean),
  );
  if (!sheet.open) {
    opener = document.activeElement?.id;
    sheet.showModal();
  }
  shownAt = performance.now();
  sheet.scrollTop = 0;
  heading.focus({ preventScroll: true });
}
function closeSheet() {
  quiet();
  if (sheet.open) sheet.close();
  if (!sheet.firstChild) return; // already tidied: the close event arrives later
  flow += 1;
  sheet.replaceChildren();
  render();
  (document.getElementById(opener) || view).focus({ preventScroll: true });
}
sheet.addEventListener("click", (event) => {
  if (performance.now() - shownAt < 400) { event.preventDefault(); event.stopPropagation(); }
}, true);
sheet.addEventListener("close", () => { if (!sheet.open) closeSheet(); }); // Escape key

const notice = (text) => h("p", { className: "notice", role: "alert" }, text);
const busy = (text) => h("div", { className: "busy", role: "status" }, art.icon("flake"), h("p", {}, text));

/* ---------- 1. freeze ---------- */

function startFreeze(message) {
  const input = h("input", {
    type: "file", accept: "image/png,image/jpeg", id: "ad-file", className: "visually-hidden",
    onchange: () => { if (input.files[0]) readAd(input.files[0]); },
  });
  show("Freeze a want",
    message && notice(message),
    h("p", {}, "Share a screenshot of the ad that is tempting you."),
    input,
    h("label", { htmlFor: "ad-file", className: "drop" }, art.icon("photo"), h("strong", {}, "Choose a screenshot"), h("span", {}, "PNG or JPG, up to 5 MB")),
    button("Type it instead", () => editItem({}), "quiet"),
    button("Try the sample ad", trySample, "quiet"),
    h("p", { className: "small" }, "Your screenshot is sent to Sarvam to read the item and price. Your list stays in this browser."));
}

async function trySample() {
  const mine = flow;
  try {
    const response = await fetch("sample-ad.png");
    if (!response.ok) throw new Error();
    const file = await response.blob();
    if (mine === flow) readAd(file);
  } catch {
    if (mine === flow) startFreeze("The sample ad did not load. Try your own screenshot.");
  }
}

async function thumbnail(file) {
  try {
    const picture = await createImageBitmap(file);
    const size = 144;
    const side = Math.min(picture.width, picture.height);
    const canvas = h("canvas", { width: size, height: size });
    // Phone screenshots: the product is usually above the middle.
    canvas.getContext("2d").drawImage(picture, (picture.width - side) / 2, (picture.height - side) * 0.25, side, side, 0, 0, size, size);
    return canvas.toDataURL("image/jpeg", 0.72);
  } catch { return null; }
}

async function readAd(file) {
  if (!["image/png", "image/jpeg"].includes(file.type)) return startFreeze("Please use a PNG or JPG picture.");
  if (file.size > MAX_BYTES) return startFreeze("That picture is over 5 MB. Try a smaller one, or type the item instead.");
  const mine = flow;
  show("Reading the ad", busy("Sarvam Document AI is looking for the item and price. This takes a few seconds."),
    button("Type it instead", () => { flow += 1; editItem({}); }, "quiet"));
  const form = new FormData();
  form.append("file", file, "ad");
  const thumb = await thumbnail(file);
  try {
    const ad = await api("api/read-ad", form);
    if (mine === flow) editItem({ name: ad.item_name && store.knownName(state, ad.item_name), adName: ad.item_name, price: ad.price_inr, mrp: ad.original_price_inr, urgency: ad.urgency_text, thumb, read: true });
  } catch (error) {
    if (mine === flow) editItem({ thumb, problem: error.message });
  }
  return undefined;
}

function editItem({ name, adName, price, mrp, urgency, thumb, read, problem }) {
  const nameInput = h("input", { id: "item-name", type: "text", required: true, maxLength: 120, value: name || "", autocomplete: "off" });
  const priceInput = h("input", { id: "item-price", type: "number", required: true, min: "1", max: "99999999", step: "any", inputMode: "decimal", value: price ?? "" });
  const again = h("p", { className: "small", role: "status" });
  const checkSeen = () => {
    const seen = store.timesSeen(state, nameInput.value);
    again.textContent = seen ? `You have met this one before. This will be time number ${seen + 1}.` : "";
  };
  nameInput.addEventListener("input", checkSeen);
  checkSeen();
  const form = h("form", {
    onsubmit: (event) => {
      event.preventDefault();
      const cleaned = nameInput.value.trim();
      if (!store.sameName(cleaned)) { nameInput.setCustomValidity("Please type the item's name."); nameInput.reportValidity(); nameInput.setCustomValidity(""); return; }
      const item = store.freeze(state, { name: cleaned, adName, price: Number(priceInput.value), urgency, thumb });
      commit();
      frost(item);
    },
  },
  h("label", { htmlFor: "item-name" }, "What is it?"), nameInput, again,
  h("label", { htmlFor: "item-price" }, "Price in rupees"), priceInput,
  mrp && h("p", { className: "small" }, `The ad shows ${rupees.format(mrp)} as the original price.`),
  urgency && h("p", { className: "small" }, `The ad says: “${urgency}”`),
  h("button", { type: "submit", className: "primary" }, art.icon("flake"), "Freeze it"));
  show(read ? "Is this right?" : "What caught your eye?",
    problem && notice(problem),
    read && h("p", { className: "small" }, "Read from your screenshot by Sarvam Document AI. Fix anything that looks off."),
    form);
}

/* ---------- 2. ask ---------- */

const OUR_QUESTIONS = ["What was going on when you saw this ad?", "What would you use it for, and what do you use today?"];
const facts = (item) => ({ item: item.name, price: item.price, urgency_text: item.urgency, seen_count: item.seen });

async function frost(item) {
  const mine = flow;
  const ice = art.iceBlock(item);
  const target = store.melt(item);
  ice.setMelt(1);
  ice.classList.add("frosting");
  show(item.layers > 1 ? "Another layer of frost" : "Freezing…",
    h("div", { className: "stage" }, ice),
    h("p", { className: "center" }, item.layers > 1 ? `${seenText(item.seen)}. The 48 hour clock keeps running.` : "It will thaw over 48 hours. Nothing to decide until then."));
  const questions = api("api/questions", facts(item)).then((r) => ({ list: r.questions }), (e) => ({ list: OUR_QUESTIONS, problem: e.message }));
  await tween(1500, (t) => ice.setMelt(1 + (target - 1) * t));
  await wait(700);
  const result = await questions;
  if (mine === flow) ask(item, result);
}

async function askAgain(item) {
  const mine = flow;
  show("Two quick questions", busy("Sarvam 105B is thinking of two questions."));
  let result;
  try { result = { list: (await api("api/questions", facts(item))).questions }; } catch (e) { result = { list: OUR_QUESTIONS, problem: e.message }; }
  if (mine === flow) ask(item, result);
}

function ask(item, { list, problem }) {
  const fields = list.map((question, i) => h("textarea", { id: `answer-${i}`, rows: 2, maxLength: 500 }));
  const hint = h("p", { className: "small", role: "alert" });
  const canSpeak = features.listen && recordingType();
  const form = h("form", {
    onsubmit: async (event) => {
      event.preventDefault();
      if (form.querySelector("[data-busy]")) { hint.textContent = "Your spoken answer is not finished. Stop the recording, or give it a moment."; return; }
      const answers = list.map((question, i) => ({ question, answer: fields[i].value.trim() })).filter((a) => a.answer);
      if (!answers.length) { hint.textContent = "A few words for either question is enough."; fields[0].focus(); return; }
      store.setAnswers(item, answers);
      commit();
      const mine = flow;
      show("Who is behind this?", busy("Sarvam Prism is reading your answers."));
      try {
        const result = await api("api/trigger", { ...facts(item), answers });
        if (mine !== flow) return;
        store.setTrigger(item, result.trigger, "sarvam");
        commit();
        reveal(item, result);
      } catch (error) {
        if (mine === flow) pick(item, error.message);
      }
    },
  },
  list.map((question, i) => [h("label", { htmlFor: `answer-${i}` }, question), fields[i], canSpeak && micButton(fields[i], question)]),
  canSpeak && h("p", { className: "small" }, "Recordings are sent to Sarvam Saaras to be written down. We do not keep them."),
  hint,
  h("button", { type: "submit", className: "primary" }, "Meet the trigger"),
  button("Skip and pick the trigger myself", () => pick(item), "quiet"));
  show("Two quick questions", problem && notice(problem),
    h("p", { className: "small" }, problem ? "No right answers. These are our own questions, not from Sarvam." : "No right answers. Questions written by Sarvam 105B for this item."),
    playButton("Hear the questions", list.join(" ")), form);
}

/* ---------- 3. meet the trigger ---------- */

function reveal(item, sarvam) {
  const name = store.triggerOf(item);
  const who = GUIDE[name];
  const creature = art.character(name);
  creature.classList.add("arrive");
  const percent = sarvam && Math.round((sarvam.probabilities[name] || 0) * 100);
  show(`Meet ${who.name}`,
    h("div", { className: "stage" }, creature),
    h("p", { className: "center pull" }, who.pull),
    h("p", { className: "center" }, who.line),
    h("p", { className: "small center" }, sarvam ? `Sarvam Prism read your answers: ${percent}% ${who.name}.` : "You picked this one."),
    button("Into the freezer", () => { closeSheet(); dropIn(item); }, "primary"),
    button("Feels wrong? Pick another", () => pick(item), "quiet"));
}

function pick(item, problem) {
  show("Which one feels closest?", problem && notice(problem),
    h("div", { className: "picker" }, store.TRIGGERS.map((name) =>
      h("button", { type: "button", onclick: () => { store.setTrigger(item, name, "you"); commit(); reveal(item); } },
        art.character(name), h("strong", {}, GUIDE[name].name), h("span", {}, GUIDE[name].pull)))));
}

function dropIn(item) {
  tab = "freezer";
  render();
  const card = document.getElementById(`item-${item.id}`);
  card?.classList.add("drop-in");
  card?.scrollIntoView({ block: "center" });
  card?.focus({ preventScroll: true });
}

/* ---------- 4 and 5. thaw and decide ---------- */

const REMINDER = "Two days on, how does it feel? Both answers are good ones.";

function openItem(item) {
  const ice = art.iceBlock(item);
  ice.setMelt(store.melt(item));
  const stage = h("div", { className: "stage" }, ice);
  const ready = store.isReady(item);
  const trigger = store.triggerOf(item);
  const answers = store.answersOf(item);
  const remove = button("Added by mistake? Remove it", () => {
    if (remove.dataset.sure) { store.removeItem(state, item); commit(); closeSheet(); toast("Removed."); return; }
    remove.dataset.sure = "yes";
    shownAt = performance.now();
    remove.textContent = "Tap again to remove it";
  }, "quiet");
  show(item.name, stage,
    h("p", { className: "center" }, h("strong", {}, rupees.format(item.price)), ` · ${seenText(item.seen)} · ${timeLeft(item)}`),
    trigger && h("p", { className: "who" }, art.character(trigger), h("span", {}, `${GUIDE[trigger].name}: ${GUIDE[trigger].pull.toLowerCase()}`)),
    answers.length > 0 && h("div", { className: "said" }, h("h3", {}, "What you said then"),
      answers.map((a) => [h("p", { className: "small" }, a.question), h("p", {}, a.answer)])),
    !ready && h("p", { className: "center" }, "Still thawing. You can decide when the ice has melted."),
    ready && h("p", { className: "center" }, REMINDER),
    ready && playButton("Hear this", REMINDER),
    ready && h("div", { className: "choices" },
      button("Let it go", () => letGo(item, stage, ice), "choice"),
      button("Still want it", () => choose(item, stage, ice), "choice")),
    !ready && store.needsTrigger(item) && button("Meet the trigger", () => askAgain(item), "primary"),
    remove);
}

function decisionScreen(item, outcome, title, stage) {
  if (!store.decide(state, item, outcome)) return null;
  commit();
  const result = h("div", { className: "result", role: "status" });
  show(title, stage, result, button("Done", closeSheet, "primary"));
  return result;
}

async function letGo(item, stage, ice) {
  const before = store.jarLevel(state);
  const result = decisionScreen(item, "let_go", "Letting it go", stage);
  if (!result) return;
  stage.classList.add("tall");

  ice.classList.add("cracking");
  await wait(650);
  const broken = art.iceShards();
  ice.replaceWith(broken);
  const jar = art.jar();
  jar.setLevel(before);
  stage.append(h("div", { className: "stage-jar" }, jar));

  if (calm.matches) broken.remove();
  else {
    broken.shards.forEach(({ node, x, y }, i) => node.animate(
      [{ transform: "none", opacity: 1 },
        { transform: `translate(${x * 1.500}px, ${y - 34}px) rotate(${i % 2 ? 130 : -130}deg)`, opacity: 1, offset: 0.45 },
        { transform: `translate(${x * 2}px, ${y + 60}px) rotate(${i % 2 ? 280 : -280}deg)`, opacity: 0 }],
      { duration: 1000, easing: "ease-out", fill: "forwards" }));
    for (let i = 0; i < 12; i += 1) {
      const coin = art.coin();
      stage.append(coin);
      const x = (i - 5.500) * 13;
      coin.animate(
        [{ transform: `translate(${x}px, 0) scale(.3) rotate(0)`, opacity: 0 },
          { transform: `translate(${x * 1.300}px, -46px) scale(1) rotate(120deg)`, opacity: 1, offset: 0.3 },
          { transform: `translate(${x * 0.300}px, 170px) scale(.9) rotate(420deg)`, opacity: 1, offset: 0.95 },
          { transform: `translate(${x * 0.300}px, 178px) scale(.8) rotate(420deg)`, opacity: 0 }],
        { duration: 1150, delay: 180 + i * 60, easing: "cubic-bezier(.4,0,.8,1)", fill: "both" });
    }
  }
  await wait(1200);
  const total = store.notSpent(state);
  jar.setLevel(state.goal ? store.jarLevel(state) : 0.300);
  result.replaceChildren(
    h("p", { className: "win" }, `${rupees.format(item.price)} not spent`),
    h("p", {}, state.goal
      ? `Your Frost Jar for “${state.goal.name}” now holds ${rupees.format(total)} of ${rupees.format(state.goal.amount)}.`
      : "Name a goal in the Jar tab and these coins will count towards it."));
}

async function choose(item, stage, ice) {
  const result = decisionScreen(item, "bought", "Still want it", stage);
  if (!result) return;
  ice.classList.add("melting-away");
  await wait(1300);
  result.replaceChildren(
    h("p", { className: "chosen" }, "Chosen, not chased"),
    h("p", {}, "You waited, you looked again, and you still want it. Enjoy it."));
}

/* ---------- tabs ---------- */

function freezerView() {
  const items = store.frozen(state);
  cards = [];
  const grid = h("ul", { className: "grid" }, items.map((item) => {
    const ice = art.iceBlock(item);
    const time = h("span", { className: "time" });
    const trigger = store.triggerOf(item);
    const card = h("button", { type: "button", id: `item-${item.id}`, className: "card", onclick: () => openItem(item) },
      ice, h("strong", {}, item.name), h("span", {}, rupees.format(item.price)), time,
      h("span", { className: "tags" }, trigger && art.character(trigger), seenText(item.seen)));
    const refresh = () => {
      ice.setMelt(store.melt(item));
      time.textContent = timeLeft(item);
      card.classList.toggle("ready", store.isReady(item));
    };
    refresh();
    cards.push({ item, ice, refresh });
    return h("li", {}, card);
  }));
  const thawing = items.some((i) => !store.isReady(i));
  return [
    h("h2", {}, "Freezer"),
    items.length ? grid : h("div", { className: "empty" }, art.iceBlock({ thumb: null }),
      h("p", {}, h("strong", {}, "Nice and quiet in here.")), h("p", {}, "When an ad tempts you, freeze it. You can decide in 48 hours.")),
    thawing && button("Demo: skip 48 hours", skip, "demo"),
    h("div", { className: "cta" }, h("button", { type: "button", id: "freeze", className: "primary big", onclick: () => startFreeze() }, art.icon("flake"), "Freeze a want")),
  ];
}

async function skip(event) {
  event.currentTarget.disabled = true;
  const from = cards.map(({ item }) => store.melt(item));
  store.skipHold(state);
  commit();
  await tween(2000, (t) => cards.forEach(({ ice }, i) => ice.setMelt(from[i] + (1 - from[i]) * t)));
  if (tab === "freezer") render();
  toast("Demo: 48 hours skipped. Open a block to decide.");
}

function goalForm() {
  const name = h("input", { id: "goal-name", type: "text", required: true, maxLength: 40, value: state.goal?.name || "", placeholder: "Trip", autocomplete: "off" });
  const amount = h("input", { id: "goal-amount", type: "number", required: true, min: "1", max: "99999999", inputMode: "numeric", value: state.goal?.amount || "", placeholder: "15000" });
  return h("form", {
    className: "panel",
    onsubmit: (event) => {
      event.preventDefault();
      if (!name.value.trim()) { name.value = ""; name.reportValidity(); return; }
      state.goal = { name: name.value.trim(), amount: Number(amount.value) };
      commit();
      if (sheet.open) closeSheet(); else render();
      toast("Goal set.");
    },
  },
  h("label", { htmlFor: "goal-name" }, "What would you rather have?"), name,
  h("label", { htmlFor: "goal-amount" }, "Amount in rupees"), amount,
  h("button", { type: "submit", className: "primary" }, "Set my goal"));
}

function jarView() {
  const total = store.notSpent(state);
  const level = store.jarLevel(state);
  const jar = art.jar();
  jar.setLevel(state.goal ? level : total ? 0.300 : 0);
  const past = store.decided(state);
  return [
    h("h2", {}, "Frost Jar"), state.goal && h("p", { className: "pull" }, `Goal: ${state.goal.name}`),
    h("div", { className: "jar-box" }, jar,
      h("p", { className: total ? "win" : "chosen" }, `${rupees.format(total)} not spent`),
      state.goal && h("p", {}, `${Math.floor(level * 100)}% of ${rupees.format(state.goal.amount)}`),
      state.goal && level >= 1 && h("p", { className: "win" }, "That is the size of your whole goal.")),
    state.goal ? button("Change goal", () => show("Change goal", goalForm()), "quiet") : [h("p", { className: "center" }, "Name something you would love. It fills with the price of each item you let go."), goalForm()],
    h("h3", {}, "Your decisions"),
    past.length
      ? h("ul", { className: "past" }, past.map((item) => h("li", {}, h("span", {}, h("strong", {}, item.name), item.status === "let_go" ? "Let go" : "Chosen, not chased"), h("span", {}, rupees.format(item.price)))))
      : h("p", { className: "center" }, "No decisions yet. They will show up here once something thaws."),
    h("p", { className: "small" }, "“Not spent” is the price of what you let go. It is not money moved into savings."),
  ];
}

function triggersView() {
  const counts = store.triggerCounts(state);
  const most = Math.max(...Object.values(counts));
  const times = (n) => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);
  return [
    h("h2", {}, "Triggers"),
    most
      ? h("figure", { className: "panel chart" }, h("figcaption", {}, "How often each one showed up"),
        h("ul", {}, store.TRIGGERS.map((name) => {
          const bar = h("span", { className: "bar" });
          bar.style.width = `${(counts[name] / most) * 100}%`;
          return h("li", {}, h("span", {}, GUIDE[name].name), h("span", { className: "track" }, bar), h("span", { className: "count" }, String(counts[name])));
        })))
      : h("p", { className: "panel center" }, "Nobody has shown up yet. Freeze a want to find out who is behind it."),
    h("ul", { className: "guide" }, store.TRIGGERS.map((name) => h("li", { className: "panel" }, art.character(name),
      h("div", {}, h("h3", {}, GUIDE[name].name), h("p", { className: "pull" }, GUIDE[name].pull),
        h("p", { className: "small" }, !counts[name] ? "Not met yet" : name === "compass" ? `Guided you ${times(counts[name])}` : `Caught you ${times(counts[name])}`),
        h("p", {}, GUIDE[name].tip))))),
  ];
}

const VIEWS = { freezer: freezerView, jar: jarView, triggers: triggersView };

function render() {
  cards = [];
  view.replaceChildren(...VIEWS[tab]().flat(Infinity).filter(Boolean));
  document.querySelectorAll("nav button").forEach((b) => {
    if (b.dataset.tab === tab) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  });
  const days = store.streak(state);
  $("#streak").replaceChildren(art.icon("flake"), h("span", { title: "Cool streak: days in a row with a freeze or a decision" }, days ? `${days} day streak` : "No streak"));
}

/* ---------- first-run guide ---------- */

const STEPS = [
  ["Freeze the want", "An ad tempts you? Share a screenshot and freeze the item in ice.", () => art.iceBlock({ thumb: null })],
  ["Meet the trigger", "Answer two kind questions and see who was pulling you.", () => art.character("siren")],
  ["Decide when it thaws", "After 48 hours, let it go and fill your Frost Jar, or buy it because you chose to.", () => { const j = art.jar(); j.setLevel(0.6); return j; }],
];
function guide(step = 0) {
  const [title, text, picture] = STEPS[step];
  const last = step === STEPS.length - 1;
  state.guideDone = true;
  commit();
  show(title, h("div", { className: "stage" }, picture()), h("p", { className: "center" }, text),
    h("p", { className: "small center" }, `Step ${step + 1} of ${STEPS.length}`),
    button(last ? "Got it" : "Next", () => (last ? closeSheet() : guide(step + 1)), "primary"),
    step > 0 && button("Back", () => guide(step - 1), "quiet"));
}

/* ---------- start ---------- */

$("#sky").append(art.night(), ...Array.from({ length: 14 }, (_, i) => {
  const flake = h("i");
  flake.style.cssText = `left:${(i * 37) % 100}%;animation-duration:${14 + (i % 5) * 4}s;animation-delay:-${i * 2.300}s;opacity:${0.25 + (i % 3) * 0.2}`;
  return flake;
}));
document.querySelectorAll("nav button").forEach((b) => {
  b.prepend(art.icon({ freezer: "flake", jar: "jar", triggers: "mask" }[b.dataset.tab]));
  b.addEventListener("click", () => { tab = b.dataset.tab; $("#toast").textContent = ""; render(); scrollTo(0, 0); view.focus({ preventScroll: true }); });
});
$("#help").addEventListener("click", () => guide());
setInterval(() => cards.forEach(({ refresh }) => refresh()), 30000);
addEventListener("storage", () => { if (!sheet.open) { state = store.load(); render(); } });
render();
if (!state.guideDone) guide();
fetch("api/features").then((r) => r.json()).then((f) => { features = f; }).catch(() => { /* no voice buttons */ });
