// The one copy of the user's data that the screens use: a guest's or an account's.
// Everything is saved on this device first, so a lost connection or an expired
// session never loses anything. Then it syncs.
import * as cloud from "./cloud.js";
import * as store from "./store.js";
import { sheet, toast } from "./ui.js";

const MODE = "frostjar.mode"; // "guest" or "welcome"
const MOVE = "frostjar.move"; // email of a new account that should receive the guest's things
const memory = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* private mode */ } } };

export let state = store.empty();
let base = null; // what the account held at the last sync
let version = 0; // counts changes made on this device
let running = null;
let again = false;
let timer;
let lastSync = 0;
let status = "saved"; // saved | saving | offline | expired
let changed = () => {};
export const onChange = (fn) => { changed = fn; };

const userId = () => cloud.user()?.id || null;
export const syncStatus = () => status;
export const unsaved = () => (userId() ? cloud.unsaved(state, base) : 0);

function save() {
  const ok = store.save(state, userId(), base);
  if (!ok) toast("Your browser would not save this. Private mode or full storage can cause that.");
  return ok;
}
/** Call after every change to `state`. */
export function commit() {
  version += 1;
  save();
  if (userId()) { clearTimeout(timer); timer = setTimeout(sync, 800); }
}

/** Use what is on this device. Returns false when there is nothing to show yet. */
export function openLocal() {
  const user = userId();
  const saved = store.load(user);
  ({ state, base } = saved);
  if (user) return Boolean(base);
  return memory.get(MODE) === "guest" || (saved.found && memory.get(MODE) !== "welcome");
}
export function beGuest() {
  memory.set(MODE, "guest");
  ({ state, base } = store.load());
  save();
}

/** A guest's things that could move into the account. */
export function guestThings() {
  const guest = store.load().state;
  return store.hasThings(guest) ? guest : null;
}
export const moveLater = (email) => memory.set(MOVE, email.toLowerCase());

/** Open the signed-in user's data, from the account if this device has none.
    A guest's things move in when this is the account they signed up for. */
export async function openAccount() {
  const saved = store.load(userId());
  if (!saved.base) {
    const { state: held, isNew } = await cloud.pull();
    saved.state = held;
    saved.base = baseOf(held, isNew);
  }
  ({ state, base } = saved);
  save();
  if (memory.get(MOVE) === cloud.user().email.toLowerCase()) moveGuest();
  memory.set(MODE, null);
  await sync();
}
export function moveGuest() {
  const guest = store.load().state;
  if (!base.profiles.me) state.profile = { ...guest.profile };
  store.moveInto(state, guest);
  version += 1;
  if (!save()) return; // keep the guest copy until this one is safe
  store.forget();
  memory.set(MOVE, null);
}
export function leave() {
  clearTimeout(timer);
  base = null;
  state = store.empty();
  status = "saved";
  memory.set(MODE, "welcome");
}

/** Remove a guest's things from this browser. */
export function erase() {
  store.forget();
  leave();
}

function baseOf(held, isNew) {
  const rows = store.toRows(held);
  if (isNew) rows.profiles = {}; // the account has no profile row yet
  return rows;
}
function setStatus(next) {
  if (next === status) return;
  status = next;
  changed("status");
}

export function sync() {
  if (!userId() || !cloud.ready() || !base) return Promise.resolve();
  if (running) { again = true; return running; }
  running = work().finally(() => { running = null; if (again) { again = false; sync(); } });
  return running;
}
async function work() {
  const who = userId();
  const gone = () => userId() !== who; // signed out while we waited
  if (cloud.expired()) { setStatus("expired"); return; }
  setStatus("saving");
  try {
    for (let tries = 0; tries < 4; tries += 1) {
      const before = version;
      const rows = store.toRows(state);
      await cloud.push(base, rows);
      if (gone()) return;
      base = rows;
      save();
      const { state: held, isNew } = await cloud.pull();
      if (gone()) return;
      if (version === before) {
        if (!sheet.open) { // an open sheet is using this copy; closing it syncs again
          const next = baseOf(held, isNew);
          const news = JSON.stringify(next) !== JSON.stringify(rows);
          state = held;
          base = next;
          save();
          if (news) changed("data");
        }
        break;
      }
    }
    lastSync = Date.now();
    setStatus("saved");
  } catch (error) {
    if (!gone()) setStatus(error.code === "expired" ? "expired" : "offline");
  }
}
export const syncIfOld = () => { if (Date.now() - lastSync > 15000) sync(); };
addEventListener("online", () => sync());
document.addEventListener("visibilitychange", () => { if (!document.hidden) syncIfOld(); });
