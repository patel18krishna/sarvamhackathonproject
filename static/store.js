// Everything the app remembers. It is always saved on this device first; an account
// then syncs it (see cloud.js). No AI here: timers, repeat counts, money and streaks
// are plain code.
export const HOLD_MS = 48 * 60 * 60 * 1000;
export const TRIGGERS = ["siren", "echo", "fog", "compass"];
const GUEST = "pause-before-you-buy.v1";
const placeFor = (user) => (user ? `frostjar.user.${user}` : GUEST);

const newId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const newProfile = () => ({ name: "", voice: true, calm: false, demo: false });
export const empty = () => ({ guideDone: false, profile: newProfile(), goals: [], items: [], days: [] });

/** Bring data saved by an older version up to date. */
function upgrade({ goal, ...saved }) {
  const state = { ...empty(), ...saved, profile: { ...newProfile(), ...saved.profile } };
  if (goal && !saved.goals) state.goals = [{ id: newId(), name: goal.name, amount: goal.amount, used: 0, createdAt: Date.now(), reachedAt: null }];
  state.items.forEach((item) => item.meetings.forEach((m, i) => { m.id = m.id || `${item.id}-${i}`; }));
  return state;
}

/** What is saved for a user, or for the guest when there is no user.
    `base` is what the account held when we last synced. */
export function load(user = null) {
  try {
    const saved = JSON.parse(localStorage.getItem(placeFor(user)));
    const state = user ? saved?.state : saved;
    if (state && Array.isArray(state.items) && Array.isArray(state.days)) return { state: upgrade(state), base: (user && saved.base) || null, found: true };
  } catch { /* unreadable or blocked storage: start fresh */ }
  return { state: empty(), base: null, found: false };
}

export function save(state, user = null, base = null) {
  const write = () => localStorage.setItem(placeFor(user), JSON.stringify(user ? { state, base } : state));
  try {
    write();
    return true;
  } catch {
    try { // storage full: pictures are the only big thing we keep
      state.items.forEach((item) => { item.thumb = null; });
      write();
      return true;
    } catch { return false; }
  }
}

export function forget(user = null) {
  try { localStorage.removeItem(placeFor(user)); } catch { /* nothing was saved */ }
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
      id: newId(),
      name, adName: adName || null, price, urgency: urgency || null, thumb: thumb || null,
      status: "frozen", frozenAt: now, layers: 1, meetings: [],
    };
    state.items.push(item);
  }
  item.seen = seen;
  item.meetings.push({ id: `${item.id}-${newId()}`, at: now, trigger: null, by: null, answers: [] });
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

/** Returns a function that puts the item back where it was. */
export function removeItem(state, item) {
  const place = state.items.indexOf(item);
  state.items = state.items.filter((i) => i !== item);
  return () => { if (!state.items.some((i) => i.id === item.id)) state.items.splice(place, 0, item); };
}

export function skipHold(state) {
  frozen(state).forEach((item) => { item.frozenAt -= HOLD_MS; });
}

export const frozen = (state) => state.items.filter((i) => i.status === "frozen");
export const decided = (state) =>
  state.items.filter((i) => i.status !== "frozen").sort((a, b) => b.decidedAt - a.decidedAt);
export const notSpent = (state) =>
  state.items.filter((i) => i.status === "let_go").reduce((sum, i) => sum + i.price, 0);

/* Goals: one at a time. A reached goal keeps the money it used; the rest counts towards the next. */
export const goalNow = (state) => state.goals.find((g) => !g.reachedAt) || null;
export const goalsReached = (state) => state.goals.filter((g) => g.reachedAt).sort((a, b) => b.reachedAt - a.reachedAt);
export const towardsGoal = (state) => Math.max(0, notSpent(state) - goalsReached(state).reduce((sum, g) => sum + g.used, 0));
export const jarLevel = (state) => (goalNow(state) ? Math.min(1, towardsGoal(state) / goalNow(state).amount) : 0);

export function setGoal(state, name, amount) {
  const goal = goalNow(state);
  if (goal) Object.assign(goal, { name, amount });
  else state.goals.push({ id: newId(), name, amount, used: 0, createdAt: Date.now(), reachedAt: null });
}
export function reachGoal(state) {
  const goal = goalNow(state);
  Object.assign(goal, { used: Math.min(goal.amount, towardsGoal(state)), reachedAt: Date.now() });
}
export function removeGoal(state, goal) {
  const place = state.goals.indexOf(goal);
  state.goals = state.goals.filter((g) => g !== goal);
  return () => { if (goal.reachedAt || !goalNow(state)) state.goals.splice(place, 0, goal); };
}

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

/* ---------- account rows ---------- */

const iso = (time) => (time ? new Date(time).toISOString() : null);
const time = (text) => (text ? Date.parse(text) : null);

/** The state as database rows: table -> key -> row. */
export function toRows(state) {
  const rows = { profiles: {}, items: {}, goals: {}, meetings: {}, activity_days: {} };
  const { name, voice, calm, demo } = state.profile;
  rows.profiles.me = { name, voice, reduced_motion: calm, demo, guide_done: state.guideDone };
  state.items.forEach((i) => {
    rows.items[i.id] = {
      id: i.id, name: i.name, ad_name: i.adName || null, price: i.price, urgency: i.urgency || null, thumb: i.thumb || null,
      status: i.status, frozen_at: iso(i.frozenAt), decided_at: iso(i.decidedAt), layers: i.layers, seen: i.seen,
    };
    i.meetings.forEach((m) => {
      rows.meetings[m.id] = { id: m.id, item_id: i.id, at: iso(m.at), trigger_name: m.trigger, named_by: m.by, answers: m.answers.map((a) => ({ answer: a.answer, question: a.question })) };
    });
  });
  state.goals.forEach((g) => { rows.goals[g.id] = { id: g.id, name: g.name, amount: g.amount, used: g.used, created_at: iso(g.createdAt), reached_at: iso(g.reachedAt) }; });
  state.days.forEach((day) => { rows.activity_days[day] = { day }; });
  return rows;
}

/** Lists of rows from the account, as a state. */
export function fromRows({ profiles, items, goals, meetings, activity_days: days }) {
  const state = empty();
  const [p] = profiles;
  if (p) { state.profile = { name: p.name, voice: p.voice, calm: p.reduced_motion, demo: p.demo }; state.guideDone = p.guide_done; }
  const met = Map.groupBy ? Map.groupBy(meetings, (m) => m.item_id) : new Map(items.map((i) => [i.id, meetings.filter((m) => m.item_id === i.id)]));
  state.items = items.map((i) => ({
    id: i.id, name: i.name, adName: i.ad_name, price: Number(i.price), urgency: i.urgency, thumb: i.thumb,
    status: i.status, frozenAt: time(i.frozen_at), decidedAt: time(i.decided_at), layers: i.layers, seen: i.seen,
    meetings: (met.get(i.id) || []).map((m) => ({ id: m.id, at: time(m.at), trigger: m.trigger_name, by: m.named_by, answers: m.answers })).sort((a, b) => a.at - b.at),
  }));
  // An item always has a meeting. If another device is halfway through saving, stand in for it.
  state.items.forEach((i) => { if (!i.meetings.length) i.meetings.push({ id: `${i.id}-0`, at: i.frozenAt, trigger: null, by: null, answers: [] }); });
  state.items.sort((a, b) => a.meetings[0].at - b.meetings[0].at);
  state.goals = goals.map((g) => ({ id: g.id, name: g.name, amount: Number(g.amount), used: Number(g.used), createdAt: time(g.created_at), reachedAt: time(g.reached_at) }))
    .sort((a, b) => a.createdAt - b.createdAt);
  state.days = days.map((d) => d.day).sort();
  return state;
}

/** Put a guest's things into an account. Ids decide, so doing it twice adds nothing twice. */
export function moveInto(state, guest) {
  const add = (list, more) => more.forEach((one) => { if (!list.some((x) => x.id === one.id)) list.push(one); });
  add(state.items, guest.items);
  add(state.goals, guest.goals.filter((g) => g.reachedAt || !goalNow(state)));
  state.days = [...new Set([...state.days, ...guest.days])].sort();
  state.profile.name = state.profile.name || guest.profile.name;
  state.guideDone = state.guideDone || guest.guideDone;
}
export const hasThings = (state) => state.items.length > 0 || state.goals.length > 0;
