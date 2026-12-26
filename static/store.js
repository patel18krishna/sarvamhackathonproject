// Everything the app remembers, kept in this browser only. No AI here: timers,
// repeat counts, money and streaks are plain code.
export const HOLD_MS = 48 * 60 * 60 * 1000;
export const TRIGGERS = ["siren", "echo", "fog", "compass"];
const KEY = "pause-before-you-buy.v1";

const empty = () => ({ guideDone: false, goal: null, items: [], days: [] });

export function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (saved && Array.isArray(saved.items) && Array.isArray(saved.days)) return { ...empty(), ...saved };
  } catch { /* unreadable or blocked storage: start fresh */ }
  return empty();
}

export function save(state) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    return true;
  } catch {
    try { // storage full: pictures are the only big thing we keep
      state.items.forEach((item) => { item.thumb = null; });
      localStorage.setItem(KEY, JSON.stringify(state));
      return true;
    } catch { return false; }
  }
}

export const sameName = (name) =>
  name.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();

const dayKey = (time) => {
  const d = new Date(time);
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
};

function markDay(state, now) {
  const today = dayKey(now);
  if (!state.days.includes(today)) state.days.push(today);
}

const history = (state, name) => state.items.filter((i) => sameName(i.name) === sameName(name));
/** The name the user gave an ad before, if they corrected what was read from it. */
export const knownName = (state, adName) =>
  state.items.findLast((i) => i.adName && sameName(i.adName) === sameName(adName))?.name || adName;
export const timesSeen = (state, name) => Math.max(0, ...history(state, name).map((i) => i.seen));

/** Freeze an item. The same item again adds a frost layer; its clock keeps running. */
export function freeze(state, { name, adName, price, urgency, thumb }, now = Date.now()) {
  const seen = timesSeen(state, name) + 1;
  let item = history(state, name).find((i) => i.status === "frozen");
  if (item) {
    item.layers += 1;
    item.price = price;
    item.urgency = urgency || item.urgency;
    item.thumb = thumb || item.thumb;
    item.adName = adName || item.adName;
  } else {
    item = {
      id: `${now}-${Math.random().toString(36).slice(2, 8)}`,
      name, adName: adName || null, price, urgency: urgency || null, thumb: thumb || null,
      status: "frozen", frozenAt: now, layers: 1, meetings: [],
    };
    state.items.push(item);
  }
  item.seen = seen;
  item.meetings.push({ at: now, trigger: null, by: null, answers: [] });
  markDay(state, now);
  return item;
}

const lastMeeting = (item) => item.meetings[item.meetings.length - 1];
export const setAnswers = (item, answers) => { lastMeeting(item).answers = answers; };
export const setTrigger = (item, trigger, by) => Object.assign(lastMeeting(item), { trigger, by });
export const triggerOf = (item) => item.meetings.findLast((m) => m.trigger)?.trigger || null;
export const answersOf = (item) => item.meetings.findLast((m) => m.answers.length)?.answers || [];
export const needsTrigger = (item) => !lastMeeting(item).trigger;

export const melt = (item, now = Date.now()) => Math.min(1, Math.max(0, (now - item.frozenAt) / HOLD_MS));
export const isReady = (item, now = Date.now()) => melt(item, now) >= 1;

/** outcome: "let_go" or "bought" */
export function decide(state, item, outcome, now = Date.now()) {
  if (item.status !== "frozen" || !isReady(item, now)) return false;
  Object.assign(item, { status: outcome, decidedAt: now, thumb: null });
  markDay(state, now);
  return true;
}

export const removeItem = (state, item) => { state.items = state.items.filter((i) => i !== item); };

export function skipHold(state) {
  frozen(state).forEach((item) => { item.frozenAt -= HOLD_MS; });
}

export const frozen = (state) => state.items.filter((i) => i.status === "frozen");
export const decided = (state) =>
  state.items.filter((i) => i.status !== "frozen").sort((a, b) => b.decidedAt - a.decidedAt);
export const notSpent = (state) =>
  state.items.filter((i) => i.status === "let_go").reduce((sum, i) => sum + i.price, 0);
export const jarLevel = (state) => (state.goal ? Math.min(1, notSpent(state) / state.goal.amount) : 0);

/** Days in a row with a freeze or a decision. Many in one day still count once. */
export function streak(state, now = Date.now()) {
  const days = new Set(state.days);
  const day = new Date(now);
  day.setHours(12, 0, 0, 0);
  if (!days.has(dayKey(day))) day.setDate(day.getDate() - 1); // today is not over yet
  let count = 0;
  while (days.has(dayKey(day))) {
    count += 1;
    day.setDate(day.getDate() - 1);
  }
  return count;
}

export function triggerCounts(state) {
  const counts = Object.fromEntries(TRIGGERS.map((t) => [t, 0]));
  state.items.forEach((i) => i.meetings.forEach((m) => { if (m.trigger) counts[m.trigger] += 1; }));
  return counts;
}
