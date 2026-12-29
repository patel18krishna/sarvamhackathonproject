import * as account from "./account.js";
import * as art from "./art.js";
import * as cloud from "./cloud.js";
import * as data from "./data.js";
import { commit, state } from "./data.js";
import * as store from "./store.js";
import { inWords, language, LANGUAGES, setLanguage, words } from "./words.js";
import { $, busy, button, calm, clearToast, closeSheet, field, flow, form as simpleForm, h, justShown, newFlow, notice, onSheet, rupees, setCalm, sheet, show, toast, tween, view, wait } from "./ui.js";

const MAX_BYTES = 5 * 1024 * 1024;
let tab = "freezer";
let cards = []; // functions that refresh each freezer card
let filter = "all"; // which past decisions to list
let features = {}; // from the server: { listen, speak, accounts }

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

async function api(path, body, type = "json") {
  const isForm = body instanceof FormData;
  let response;
  try {
    response = await fetch(path, {
      method: "POST",
      body: isForm ? body : JSON.stringify(body),
      headers: { ...cloud.header(), ...(!isForm && { "Content-Type": "application/json" }) },
      signal: AbortSignal.timeout(120000),
    });
  } catch {
    throw new Error(navigator.onLine ? "We could not reach the server. You can carry on by hand." : "You are offline. You can carry on by hand.");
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
  const say = words();
  const label = h("span", {}, say.speak);
  const hint = h("span", { className: "small", role: "status" });
  let recorder = null;
  let startedAt = 0;
  const idle = () => { label.textContent = say.speak; mic.disabled = false; mic.classList.remove("on"); delete mic.dataset.busy; };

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
      if (left <= 0) recorder.stop(); else label.textContent = `${say.stop} (${left}s)`;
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
    if (Date.now() - startedAt < 800 || !blob.size) { idle(); hint.textContent = say.missed; return; }
    mic.disabled = true;
    label.textContent = say.listening;
    const form = new FormData();
    form.append("file", blob, "answer");
    form.append("language", language());
    try {
      const { transcript } = await api("api/transcribe", form);
      field.value = [field.value.trim(), transcript].filter(Boolean).join(" ").slice(0, field.maxLength);
      hint.textContent = say.written;
    } catch (error) {
      hint.textContent = error.message;
    }
    idle();
  }

  const mic = h("button", {
    type: "button", ariaLabel: `${say.speak}: ${question}`,
    onclick: () => {
      if (recorder?.state !== "recording") record();
      else if (Date.now() - startedAt > 500) recorder.stop(); // not the second half of a double-click
    },
  }, art.icon("mic"), label);
  return h("div", { className: "voice" }, mic, hint);
}

/** A button that reads text aloud. A second tap stops it. */
function playButton(name, text) {
  if (!features.speak || !state.profile.voice) return null;
  const say = words();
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
    label.textContent = say.loading;
    try {
      url = url || URL.createObjectURL(await api("api/speak", { text, language: language() }, "blob"));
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
      label.textContent = say.stop;
      hint.textContent = say.readBy;
    } catch {
      if (mine !== audioTurn) return;
      idle();
      hint.textContent = "Your browser held the sound back. Tap once more to play it.";
    }
  }

  const player = h("button", { type: "button", onclick: () => { if (playing) quiet(); else play(); } }, art.icon("play"), label);
  return h("div", { className: "voice" }, player, hint);
}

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
    h("p", { className: "small" }, `Your screenshot is sent to Sarvam to read the item and price. ${cloud.user() ? "Your list is saved in your account." : "Your list stays in this browser."}`));
}

async function trySample() {
  const mine = flow();
  try {
    const response = await fetch("sample-ad.png");
    if (!response.ok) throw new Error();
    const file = await response.blob();
    if (mine === flow()) readAd(file);
  } catch {
    if (mine === flow()) startFreeze("The sample ad did not load. Try your own screenshot.");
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
  const mine = flow();
  show("Reading the ad", busy("Sarvam Document AI is looking for the item and price. This takes a few seconds."),
    button("Type it instead", () => { newFlow(); editItem({}); }, "quiet"));
  const form = new FormData();
  form.append("file", file, "ad");
  const thumb = await thumbnail(file);
  try {
    const ad = await api("api/read-ad", form);
    if (mine === flow()) editItem({ name: ad.item_name && store.knownName(state, ad.item_name), adName: ad.item_name, price: ad.price_inr, mrp: ad.original_price_inr, urgency: ad.urgency_text, thumb, read: true });
  } catch (error) {
    if (mine === flow()) editItem({ thumb, problem: error.message, retry: () => readAd(file) });
  }
  return undefined;
}

function editItem({ name, adName, price, mrp, urgency, thumb, read, problem, retry }) {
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
  h("div", { className: "setting-line" }, h("span", { id: "question-language" }, "Ask me questions in"), languageChoice()),
  h("button", { type: "submit", className: "primary" }, art.icon("flake"), "Freeze it"));
  show(read ? "Is this right?" : "What caught your eye?",
    problem && notice(problem),
    retry && button("Try reading it again", retry, "quiet"),
    read && h("p", { className: "small" }, "Read from your screenshot by Sarvam Document AI. Fix anything that looks off."),
    form);
}

/* ---------- 2. ask ---------- */

function languageChoice() {
  const row = h("div", { className: "filters", role: "group" }, Object.entries(LANGUAGES).map(([key, name]) =>
    h("button", { type: "button", lang: key, id: `language-${key}`, onclick: () => { setLanguage(key); mark(); } }, name)));
  row.setAttribute("aria-labelledby", "question-language");
  const mark = () => Object.keys(LANGUAGES).forEach((key, i) => { row.children[i].ariaPressed = String(key === language()); });
  mark();
  return row;
}
/** Show a screen in the chosen language. */
function showInWords(title, ...content) {
  show(title, ...content);
  sheet.lang = language();
}
const facts = (item) => ({ item: item.name, price: item.price, urgency_text: item.urgency, seen_count: item.seen, language: language() });

async function frost(item) {
  const mine = flow();
  const ice = art.iceBlock(item);
  const target = store.melt(item);
  ice.setMelt(1);
  ice.classList.add("frosting");
  show(item.layers > 1 ? "Another layer of frost" : "Freezing…",
    h("div", { className: "stage" }, ice),
    h("p", { className: "center" }, item.layers > 1 ? `${seenText(item.seen)}. The 48 hour clock keeps running.` : "It will thaw over 48 hours. Nothing to decide until then."));
  const questions = api("api/questions", facts(item)).then((r) => ({ list: r.questions }), (e) => ({ list: words().ours, problem: e.message }));
  await tween(1500, (t) => ice.setMelt(1 + (target - 1) * t));
  await wait(700);
  const result = await questions;
  if (mine === flow()) ask(item, result);
}

async function askAgain(item) {
  const mine = flow();
  showInWords(words().title, busy(words().thinking));
  let result;
  try { result = { list: (await api("api/questions", facts(item))).questions }; } catch (e) { result = { list: words().ours, problem: e.message }; }
  if (mine === flow()) ask(item, result);
}

function ask(item, { list, problem }) {
  const say = words();
  const other = language() === "hi" ? "en" : "hi";
  const fields = list.map((question, i) => h("textarea", { id: `answer-${i}`, rows: 2, maxLength: 500 }));
  const hint = h("p", { className: "small", role: "alert" });
  const canSpeak = features.listen && state.profile.voice && recordingType();
  const form = h("form", {
    onsubmit: (event) => {
      event.preventDefault();
      if (form.querySelector("[data-busy]")) { hint.textContent = say.unfinished; return; }
      const answers = list.map((question, i) => ({ question, answer: fields[i].value.trim() })).filter((a) => a.answer);
      if (!answers.length) { hint.textContent = say.needOne; fields[0].focus(); return; }
      store.setAnswers(item, answers);
      commit();
      askPrism(item, answers);
    },
  },
  list.map((question, i) => [h("label", { htmlFor: `answer-${i}` }, question), fields[i], canSpeak && micButton(fields[i], question)]),
  canSpeak && h("p", { className: "small" }, say.recordings),
  hint,
  h("button", { type: "submit", className: "primary" }, say.submit),
  button(say.skip, () => pick(item), "quiet"));
  showInWords(say.title, problem && notice(problem),
    problem && button("Ask Sarvam again", () => askAgain(item), "quiet"),
    h("p", { className: "small" }, problem ? say.byUs : say.bySarvam),
    playButton(say.hear, list.join(" ")), form,
    h("button", { type: "button", className: "quiet", lang: other, onclick: () => { setLanguage(other); askAgain(item); } }, other === "hi" ? "हिन्दी में पूछें" : "Ask me in English"));
}

/* ---------- 3. meet the trigger ---------- */

async function askPrism(item, answers) {
  const mine = flow();
  showInWords(words().who, busy(words().reading));
  try {
    const result = await api("api/trigger", { ...facts(item), answers });
    if (mine !== flow()) return;
    store.setTrigger(item, result.trigger, "sarvam");
    commit();
    reveal(item, result);
  } catch (error) {
    if (mine === flow()) pick(item, error.message, () => askPrism(item, answers));
  }
}

function reveal(item, sarvam) {
  const name = store.triggerOf(item);
  const who = inWords(name, GUIDE[name]);
  const say = words();
  const creature = art.character(name);
  creature.classList.add("arrive");
  const percent = sarvam && Math.round((sarvam.probabilities[name] || 0) * 100);
  showInWords(say.meet(who.name),
    h("div", { className: "stage" }, creature),
    h("p", { className: "center pull" }, who.pull),
    h("p", { className: "center" }, who.line),
    h("p", { className: "small center" }, sarvam ? say.percent(percent, who.name) : say.picked),
    button(say.keep, () => { closeSheet(); dropIn(item); }, "primary"),
    calendarButton(item, say.calendar),
    button(say.another, () => pick(item), "quiet"));
}

function pick(item, problem, retry) {
  showInWords(words().closest, problem && notice(problem),
    retry && button("Try Sarvam again", retry, "quiet"),
    h("div", { className: "picker" }, store.TRIGGERS.map((name) =>
      h("button", { type: "button", onclick: () => { store.setTrigger(item, name, "you"); commit(); reveal(item); } },
        art.character(name), h("strong", {}, GUIDE[name].name), h("span", {}, inWords(name, GUIDE[name]).pull)))));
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

function openItem(item) {
  const ice = art.iceBlock(item);
  ice.setMelt(store.melt(item));
  const stage = h("div", { className: "stage" }, ice);
  const ready = store.isReady(item);
  const trigger = store.triggerOf(item);
  const answers = store.answersOf(item);
  show(item.name, stage,
    h("p", { className: "center" }, h("strong", {}, rupees.format(item.price)), ` · ${seenText(item.seen)} · ${timeLeft(item)}`),
    trigger && h("p", { className: "who" }, art.character(trigger), h("span", {}, `${GUIDE[trigger].name}: ${GUIDE[trigger].pull.toLowerCase()}`)),
    answers.length > 0 && h("div", { className: "said" }, h("h3", {}, "What you said then"),
      answers.map((a) => [h("p", { className: "small" }, a.question), h("p", {}, a.answer)])),
    !ready && h("p", { className: "center" }, "Still thawing. You can decide when the ice has melted."),
    ready && h("p", { className: "center", lang: language() }, words().reminder),
    ready && playButton(words().hearThis, words().reminder),
    ready && h("div", { className: "choices" },
      button("Let it go", () => letGo(item, stage, ice), "choice"),
      button("Still want it", () => choose(item, stage, ice), "choice")),
    !ready && store.needsTrigger(item) && button("See what pulled me", () => askAgain(item), "primary"),
    !ready && calendarButton(item),
    itemButtons(item, () => openItem(item)));
}

/** A decision from the past. */
function openPast(item) {
  const trigger = store.triggerOf(item);
  const answers = store.answersOf(item);
  show(item.name,
    h("p", {}, h("strong", {}, rupees.format(item.price)), ` · ${seenText(item.seen)}`),
    h("p", { className: "pull" }, `${OUTCOME[item.status]} on ${day.format(item.decidedAt)}`),
    trigger && h("p", { className: "who" }, art.character(trigger), h("span", {}, `${GUIDE[trigger].name}: ${GUIDE[trigger].pull.toLowerCase()}`)),
    answers.length > 0 && h("div", { className: "said" }, h("h3", {}, "What you said then"),
      answers.map((a) => [h("p", { className: "small" }, a.question), h("p", {}, a.answer)])),
    itemButtons(item, () => openPast(item)));
}
const OUTCOME = { let_go: "Let go", bought: "Chosen, not chased" };
const day = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "long", year: "numeric" });

function itemButtons(item, back) {
  const remove = confirmButton("Delete this item", "Tap again to delete it", () => {
    const undo = store.removeItem(state, item);
    commit();
    closeSheet();
    toast("Deleted.", () => { undo(); commit(); render(); });
  });
  return h("div", { className: "pair" }, button("Edit name or price", () => correct(item, back), "quiet"), remove);
}

/** A button that needs a second tap. */
function confirmButton(label, sure, work) {
  const el = button(label, () => {
    if (el.dataset.sure) { work(); return; }
    el.dataset.sure = "yes";
    justShown();
    el.textContent = sure;
  }, "quiet");
  return el;
}

function correct(item, back) {
  const name = field("item-name", "What is it?", { maxLength: 120, value: item.name, autocomplete: "off" });
  const price = field("item-price", "Price in rupees", { type: "number", min: "1", max: "99999999", step: "any", inputMode: "decimal", value: item.price });
  show("Edit item", simpleForm([name, price], "Save", () => {
    if (!store.sameName(name[1].value)) throw new Error("Please type the item's name.");
    Object.assign(item, { name: name[1].value.trim(), price: Number(price[1].value) });
    commit();
    back();
  }), button("Cancel", back, "quiet"));
}

/* A calendar file with one event when the 48 hours are over. Made here, sent nowhere. */
const calendarButton = (item, label = "Add the 48-hour reminder to my calendar") => button(label, () => {
  const stamp = (ms) => new Date(ms).toISOString().replace(/[-:]|\.\d+/g, "");
  const safe = (text) => text.replace(/[\\;,]/g, "\\$&").replace(/\s+/g, " ");
  const at = item.frozenAt + store.HOLD_MS;
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Frost Jar//EN", "BEGIN:VEVENT", `UID:${item.id}@frost-jar`, `DTSTAMP:${stamp(Date.now())}`,
    `DTSTART:${stamp(at)}`, `DTEND:${stamp(at + 15 * 60000)}`, `SUMMARY:${safe(`Ready to decide: ${item.name}`)}`,
    `DESCRIPTION:${safe("Your 48 hours are up. Let it go or buy it: both answers are good ones.")} ${location.origin}/`,
    "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Ready to decide", "TRIGGER:PT0M", "END:VALARM", "END:VEVENT", "END:VCALENDAR"];
  account.download(`frost-jar-${item.id}.ics`, "text/calendar", lines.map(fold).join("\r\n") + "\r\n");
  toast("Reminder file saved. Open it to add it to your calendar.");
}, "quiet");
/** Calendar lines may be at most 75 bytes; longer ones continue after a space. */
function fold(line) {
  const parts = [""];
  let bytes = 0;
  for (const letter of line) {
    const size = new TextEncoder().encode(letter).length;
    if (bytes + size > 73) { parts.push(""); bytes = 0; }
    parts[parts.length - 1] += letter;
    bytes += size;
  }
  return parts.join("\r\n ");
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

  if (calm()) broken.remove();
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
  const goal = store.goalNow(state);
  jar.setLevel(goal ? store.jarLevel(state) : 0.300);
  result.replaceChildren(
    h("p", { className: "win" }, `${rupees.format(item.price)} not spent`),
    h("p", {}, goal
      ? `Your Frost Jar for “${goal.name}” now holds ${rupees.format(store.towardsGoal(state))} of ${rupees.format(goal.amount)}.`
      : "What would you rather have? Name it, and these coins count towards it."),
    ...(goal ? [] : [button("Name my goal", () => { tab = "jar"; closeSheet(); scrollTo(0, 0); $("#goal-name")?.focus(); }, "second")]));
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
  const ready = items.filter((i) => store.isReady(i)).length;
  return [
    h("h2", {}, "Freezer"),
    state.profile.name && h("p", { className: "pull" }, `Hello, ${state.profile.name}`),
    ready > 0 && h("p", { className: "badge-line" }, ready === 1 ? "1 item is ready to decide" : `${ready} items are ready to decide`),
    items.length ? grid : h("div", { className: "empty" }, art.iceBlock({ thumb: null }),
      h("p", {}, h("strong", {}, "Nice and quiet in here.")), h("p", {}, "When an ad tempts you, freeze it. You can decide in 48 hours."),
      button("No ad handy? Try the sample ad", trySample, "quiet")),
    thawing && h("p", { className: "center small next" }, "The ice melts over 48 hours. Come back then to decide."),
    thawing && (!cloud.user() || state.profile.demo) && [h("p", { className: "center small" }, "Just looking around? See what happens next:"), button("Demo: skip 48 hours", skip, "demo")],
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

function goalForm(goal) {
  const name = h("input", { id: "goal-name", type: "text", required: true, maxLength: 40, value: goal?.name || "", placeholder: "Trip", autocomplete: "off" });
  const amount = h("input", { id: "goal-amount", type: "number", required: true, min: "1", max: "99999999", inputMode: "numeric", value: goal?.amount || "", placeholder: "15000" });
  return h("form", {
    className: "panel",
    onsubmit: (event) => {
      event.preventDefault();
      if (!name.value.trim()) { name.value = ""; name.reportValidity(); return; }
      store.setGoal(state, name.value.trim(), Number(amount.value));
      commit();
      if (sheet.open) closeSheet(); else render();
      toast("Goal set.");
    },
  },
  h("label", { htmlFor: "goal-name" }, "What would you rather have?"), name,
  h("label", { htmlFor: "goal-amount" }, "Amount in rupees"), amount,
  h("button", { type: "submit", className: "primary" }, goal ? "Save goal" : "Set my goal"));
}

function deleteGoal(goal) {
  const undo = store.removeGoal(state, goal);
  commit();
  if (sheet.open) closeSheet(); else render();
  toast("Goal deleted. Your decisions are still here.", () => { undo(); commit(); render(); });
}
function markReached() {
  const goal = store.goalNow(state);
  store.reachGoal(state);
  commit();
  if (sheet.open) closeSheet(); else render();
  toast(`“${goal.name}” is reached. Name the next one when you like.`);
}
function manageGoal() {
  const goal = store.goalNow(state);
  show("Your goal", goalForm(goal),
    store.jarLevel(state) < 1 && confirmButton("Mark as reached", "Not full yet. Tap again to mark it reached", markReached),
    confirmButton("Delete this goal", "Tap again to delete it", () => deleteGoal(goal)));
}

const FILTERS = { all: "All", let_go: "Let go", bought: "Bought" };
function historyList() {
  const past = store.decided(state);
  if (!past.length) return h("p", { className: "center" }, "No decisions yet. They will show up here once something thaws.");
  const some = past.filter((item) => filter === "all" || item.status === filter);
  return [
    h("div", { className: "filters", role: "group", ariaLabel: "Show" }, Object.entries(FILTERS).map(([key, label]) =>
      h("button", { type: "button", id: `filter-${key}`, ariaPressed: String(filter === key), onclick: () => { filter = key; render(); $(`#filter-${key}`).focus(); } }, label))),
    some.length
      ? h("ul", { className: "past" }, some.map((item) => h("li", {}, h("button", { type: "button", id: `past-${item.id}`, onclick: () => openPast(item) },
        h("span", {}, h("strong", {}, item.name), OUTCOME[item.status]), h("span", {}, rupees.format(item.price))))))
      : h("p", { className: "center" }, filter === "bought" ? "Nothing bought after a pause yet." : "Nothing let go yet."),
  ];
}

function jarView() {
  const total = store.notSpent(state);
  const goal = store.goalNow(state);
  const level = store.jarLevel(state);
  const reached = store.goalsReached(state);
  const jar = art.jar();
  jar.setLevel(goal ? level : total ? 0.300 : 0);
  return [
    h("h2", {}, "Frost Jar"), goal && h("p", { className: "pull" }, `Goal: ${goal.name}`),
    h("div", { className: "jar-box" }, jar,
      h("p", { className: total ? "win" : "chosen" }, `${rupees.format(total)} not spent`),
      goal && h("p", {}, reached.length
        ? `${rupees.format(store.towardsGoal(state))} of ${rupees.format(goal.amount)} for this goal (${Math.floor(level * 100)}%)`
        : `${Math.floor(level * 100)}% of ${rupees.format(goal.amount)}`),
      goal && level >= 1 && h("p", { className: "win" }, "That is the size of your whole goal.")),
    goal && level >= 1 && button("Mark it reached and start the next", markReached, "primary"),
    goal ? button("Change goal", manageGoal, "quiet")
      : [h("p", { className: "center" }, reached.length ? "What is next? It starts with anything left over." : "Name something you would love. It fills with the price of each item you let go."), goalForm()],
    reached.length > 0 && [h("h3", {}, "Goals reached"), h("ul", { className: "past" }, reached.map((g) => h("li", {},
      h("span", {}, h("strong", {}, g.name), day.format(g.reachedAt)),
      h("span", { className: "end" }, rupees.format(g.amount), h("button", { type: "button", className: "link", ariaLabel: `Delete the goal ${g.name}`, onclick: () => deleteGoal(g) }, "Delete")))))],
    h("h3", {}, "Your decisions"),
    historyList(),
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

const VIEWS = { freezer: freezerView, jar: jarView, triggers: triggersView, you: () => account.youView() };
let screen = "loading"; // loading | welcome | app

export function go(next) {
  screen = next;
  render();
  scrollTo(0, 0);
}

export function render() {
  // Keep anything half-typed: a sync can redraw the page at any moment.
  const typed = [...view.querySelectorAll("input:not([type=checkbox])")].filter((i) => i.id && i.value !== i.defaultValue).map((i) => [i.id, i.value]);
  const focused = view.contains(document.activeElement) && document.activeElement.id;
  cards = [];
  setCalm(state.profile.calm);
  document.body.dataset.screen = screen;
  const inApp = screen === "app";
  view.replaceChildren(...(inApp ? [account.banner(), VIEWS[tab]()] : [account.outside(screen)]).flat(Infinity).filter(Boolean));
  typed.forEach(([id, value]) => { const input = document.getElementById(id); if (input && view.contains(input)) input.value = value; });
  if (focused) document.getElementById(focused)?.focus({ preventScroll: true });
  document.querySelectorAll("nav button").forEach((b) => {
    if (b.dataset.tab === tab) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  });
  showReady();
  const days = store.streak(state);
  $("#streak").replaceChildren(art.icon("flake"), h("span", { title: "Cool streak: days in a row with a freeze or a decision" }, days ? `${days} day streak` : "No streak"));
}

/** The number on the Freezer tab: items ready to decide. */
function showReady() {
  const ready = store.frozen(state).filter((i) => store.isReady(i)).length;
  const nav = $("nav [data-tab=freezer]");
  nav.querySelector(".badge")?.remove();
  if (ready) nav.append(h("span", { className: "badge" }, String(ready), h("span", { className: "visually-hidden" }, " ready to decide")));
}

/* ---------- first-run guide ---------- */

const STEPS = [
  ["Freeze the want", "An ad tempts you? Share a screenshot and freeze the item in ice.", () => art.iceBlock({ thumb: null })],
  ["Meet the trigger", "Answer two kind questions and see who was pulling you.", () => art.character("siren")],
  ["Decide when it thaws", "After 48 hours, let it go and fill your Frost Jar, or buy it because you chose to.", () => { const j = art.jar(); j.setLevel(0.6); return j; }],
];
export function guide(step = 0) {
  const [title, text, picture] = STEPS[step];
  const last = step === STEPS.length - 1;
  state.guideDone = true;
  commit();
  show(title, h("div", { className: "stage" }, picture()), h("p", { className: "center" }, text),
    h("p", { className: "small center" }, `Step ${step + 1} of ${STEPS.length}`),
    button(last ? "Got it" : "Next", () => (last ? closeSheet() : guide(step + 1)), "primary"),
    h("div", { className: "pair" }, step > 0 && button("Back", () => guide(step - 1), "quiet"), !last && button("Skip", closeSheet, "quiet")));
}

/* ---------- start ---------- */

$("#sky").append(art.night(), ...Array.from({ length: 14 }, (_, i) => {
  const flake = h("i");
  flake.style.cssText = `left:${(i * 37) % 100}%;animation-duration:${14 + (i % 5) * 4}s;animation-delay:-${i * 2.300}s;opacity:${0.25 + (i % 3) * 0.2}`;
  return flake;
}));
document.querySelectorAll("nav button").forEach((b) => {
  b.prepend(art.icon({ freezer: "flake", jar: "jar", triggers: "mask", you: "person" }[b.dataset.tab]));
  b.addEventListener("click", () => { tab = b.dataset.tab; clearToast(); render(); scrollTo(0, 0); view.focus({ preventScroll: true }); });
});
$("#help").addEventListener("click", () => guide());
setInterval(() => { cards.forEach(({ refresh }) => refresh()); showReady(); }, 30000);
onSheet({ leave: quiet, closed: () => { render(); data.syncIfOld(); } });
data.onChange(() => { if (!sheet.open) render(); });

/** Show the app for whoever is using it now. */
export function openApp() {
  tab = "freezer";
  go("app");
  if (!state.guideDone) guide();
}

addEventListener("storage", () => { // another tab changed something
  if (sheet.open) return;
  if (cloud.changedElsewhere()) { location.reload(); return; }
  if (screen === "app") { data.openLocal(); render(); }
});

const FEATURES = "frostjar.features";
async function begin() {
  const isLink = location.hash.includes("access_token=") || location.hash.includes("error_code=");
  const known = !isLink && data.openLocal();
  if (known) openApp(); else go("loading");
  try {
    const response = await fetch("api/features");
    if (!response.ok) throw new Error();
    features = await response.json();
    localStorage.setItem(FEATURES, JSON.stringify(features));
  } catch {
    try { features = JSON.parse(localStorage.getItem(FEATURES)) || {}; } catch { /* no voice, no accounts */ }
  }
  if (features.accounts) cloud.setUp(features.accounts);
  if (known) { if (!sheet.open) render(); data.sync(); } else account.start();
}
begin();
navigator.serviceWorker?.register("/sw.js").catch(() => { /* works without it, only not offline */ });
["online", "offline"].forEach((name) => addEventListener(name, () => { if (!sheet.open) render(); }));
