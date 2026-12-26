// Accounts and sync, straight to Supabase over HTTPS. The key used here is the public
// one; the database's Row Level Security decides what each user can reach.
import * as store from "./store.js";

const SESSION = "frostjar.session";
const TABLES = { items: "id", goals: "id", meetings: "id", profiles: null, activity_days: "day" }; // in the order they must be added
let supabase = null; // { url, key }, from our server
let session = read();

function read() {
  try { return JSON.parse(localStorage.getItem(SESSION)); } catch { return null; }
}
function keep(next) {
  session = next;
  try {
    if (next) localStorage.setItem(SESSION, JSON.stringify(next)); else localStorage.removeItem(SESSION);
  } catch { /* private mode: signed in until the page closes */ }
}

export const setUp = (settings) => { supabase = settings; };
export const ready = () => Boolean(supabase);
export const user = () => session?.user || null;
export const expired = () => Boolean(session?.expired);
/** True when another tab signed in or out. */
export const changedElsewhere = () => read()?.user?.id !== session?.user?.id;

/** A problem with a message we can show. `code` says what kind. */
export class CloudError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
const OFFLINE = "We could not reach your account. Check your connection and try again.";
const MESSAGES = {
  invalid_credentials: "That email and password do not match. Try again, or reset your password.",
  email_not_confirmed: "Please confirm your email first. The link is in the message we sent you.",
  user_already_exists: "There is already an account with this email. Log in instead.",
  email_exists: "There is already an account with this email. Log in instead.",
  weak_password: "That password is too easy to guess. Try a longer one.",
  same_password: "That is already your password. Choose a new one.",
  email_address_invalid: "That email address does not look right.",
  validation_failed: "That email address does not look right.",
  email_address_not_authorized: "This app cannot send email to that address yet. You can carry on without an account.",
  over_email_send_rate_limit: "Too many emails were sent just now. Please try again in an hour.",
  over_request_rate_limit: "That was a lot of tries. Wait a few minutes, then try again.",
  signup_disabled: "New accounts are closed for now. You can carry on without one.",
  otp_expired: "That link has expired or was already used. Ask for a new one.",
};

async function send(method, path, { body, token, headers } = {}) {
  let response;
  if (!supabase) throw new CloudError("offline", OFFLINE);
  try {
    response = await fetch(supabase.url + path, {
      method,
      headers: { apikey: supabase.key, ...(token && { Authorization: `Bearer ${token}` }), ...(body !== undefined && { "Content-Type": "application/json" }), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
    });
  } catch { throw new CloudError("offline", OFFLINE); }
  if (response.ok) return response;
  const problem = await response.json().catch(() => ({}));
  const code = problem.error_code || problem.code;
  if (response.status === 401) throw new CloudError("unauthorized", "Please log in again.");
  if (MESSAGES[code]) throw new CloudError(code, MESSAGES[code]);
  if (response.status === 429) throw new CloudError("busy", MESSAGES.over_request_rate_limit);
  if (response.status >= 500) throw new CloudError("offline", "Accounts are not answering right now. Please try again soon.");
  throw new CloudError(code || "refused", "That did not work. Please try again.");
}

/* ---------- session ---------- */

const start = (data) => keep({
  access: data.access_token, refresh: data.refresh_token, until: Date.now() + data.expires_in * 1000,
  user: { id: data.user.id, email: data.user.email },
});

const oneAtATime = (work) => (navigator.locks ? navigator.locks.request("frostjar.refresh", work) : work());

async function refresh(stale) {
  await oneAtATime(async () => {
    const saved = read(); // another tab may have done it while we waited
    if (saved && saved.user.id === session?.user.id && saved.access !== stale && !saved.expired) { session = saved; return; }
    if (!session) throw new CloudError("signed_out", "Please log in.");
    if (session.expired) throw new CloudError("expired", "Please log in again.");
    try {
      start(await (await send("POST", "/auth/v1/token?grant_type=refresh_token", { body: { refresh_token: session.refresh } })).json());
    } catch (error) {
      if (["offline", "busy"].includes(error.code)) throw error;
      keep({ ...session, expired: true }); // keep who it was, so nothing on this device is lost
      throw new CloudError("expired", "Please log in again.");
    }
  });
}

async function token() {
  if (!session || session.expired || session.until - Date.now() < 60000) await refresh(session?.access);
  return session.access;
}

/** A request as the signed-in user. */
async function mine(method, path, options = {}) {
  const access = await token();
  try {
    return await send(method, path, { ...options, token: access });
  } catch (error) {
    if (error.code !== "unauthorized") throw error;
    await refresh(access);
    return send(method, path, { ...options, token: session.access });
  }
}

/** For our own server, which only counts calls with it. Never holds anything up. */
export const header = () => (session && !session.expired && session.until > Date.now() ? { Authorization: `Bearer ${session.access}` } : {});

const home = () => encodeURIComponent(location.origin + "/");

/** Returns true when signed in, or false when the user must confirm their email first. */
export async function signUp(email, password) {
  const data = await (await send("POST", `/auth/v1/signup?redirect_to=${home()}`, { body: { email, password } })).json();
  if (!data.access_token) return false;
  start(data);
  return true;
}
export async function logIn(email, password) {
  start(await (await send("POST", "/auth/v1/token?grant_type=password", { body: { email, password } })).json());
}
export const forgotPassword = (email) => send("POST", `/auth/v1/recover?redirect_to=${home()}`, { body: { email } });
export async function setPassword(password) {
  await mine("PUT", "/auth/v1/user", { body: { password } });
  await mine("POST", "/auth/v1/logout?scope=others").catch(() => { /* the password is changed; other devices expire later */ });
}
export async function changePassword(current, next) {
  await logIn(session.user.email, current); // also renews an expired session
  await setPassword(next);
}
export function logOut() {
  const access = session && !session.expired && session.access;
  if (access) send("POST", "/auth/v1/logout?scope=local", { token: access }).catch(() => { /* it ends by itself */ });
  store.forget(session?.user.id);
  keep(null);
}
export async function deleteAccount(password) {
  await logIn(session.user.email, password);
  await mine("POST", "/rest/v1/rpc/delete_my_account", { body: {} });
  store.forget(session.user.id);
  keep(null);
}

/** Sign in from an emailed link. Returns "recovery", "signup", or null when there was no link. */
export async function fromLink() {
  const link = new URLSearchParams(location.hash.slice(1));
  if (!link.has("access_token") && !link.has("error_code")) return null;
  history.replaceState(null, "", location.pathname); // keep tokens out of the address bar
  if (link.has("error_code")) throw new CloudError(link.get("error_code"), MESSAGES[link.get("error_code")] || "That link did not work. Ask for a new one.");
  const access = link.get("access_token");
  const who = await (await send("GET", "/auth/v1/user", { token: access })).json();
  start({ access_token: access, refresh_token: link.get("refresh_token"), expires_in: Number(link.get("expires_in")) || 3600, user: who });
  return link.get("type");
}

/* ---------- sync ---------- */

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** What changed on this device since the last sync: new rows, changed columns, deleted keys. */
function changes(base, now) {
  return Object.keys(TABLES).map((table) => {
    const before = base?.[table] || {};
    const rows = now[table];
    const added = [];
    const changed = [];
    Object.entries(rows).forEach(([key, row]) => {
      if (!before[key]) added.push(row);
      else if (!same(before[key], row)) changed.push([key, Object.fromEntries(Object.entries(row).filter(([column, value]) => !same(value, before[key][column])))]);
    });
    return { table, added, changed, gone: Object.keys(before).filter((key) => !rows[key]) };
  });
}
export const unsaved = (state, base) => changes(base, store.toRows(state)).reduce((n, c) => n + c.added.length + c.changed.length + c.gone.length, 0);

/** Send this device's changes to the account. */
export async function push(base, rows) {
  const work = changes(base, rows);
  for (const { table, added, changed } of work) {
    const key = TABLES[table];
    for (let i = 0; i < added.length; i += 100) {
      await mine("POST", `/rest/v1/${table}?on_conflict=user_id${key ? `,${key}` : ""}`, { body: added.slice(i, i + 100), headers: { Prefer: "resolution=merge-duplicates,return=minimal" } });
    }
    for (const [id, columns] of changed) {
      await mine("PATCH", `/rest/v1/${table}?${key ? `${key}=eq.${id}` : `user_id=eq.${session.user.id}`}`, { body: columns, headers: { Prefer: "return=minimal" } });
    }
  }
  for (const { table, gone } of work) { // meetings go with their item
    for (let i = 0; table !== "meetings" && i < gone.length; i += 50) await mine("DELETE", `/rest/v1/${table}?${TABLES[table]}=in.(${gone.slice(i, i + 50).join(",")})`);
  }
}

async function readAll(table) {
  const rows = [];
  for (;;) {
    const response = await mine("GET", `/rest/v1/${table}?select=*&order=${TABLES[table] || "user_id"}&limit=1000&offset=${rows.length}`, { headers: { Prefer: "count=exact" } });
    const page = await response.json();
    rows.push(...page);
    const total = Number(response.headers.get("content-range")?.split("/")[1]);
    if (!page.length || (total ? rows.length >= total : page.length < 1000)) return rows;
  }
}

/** Everything the account holds, as a state. */
export async function pull() {
  const names = Object.keys(TABLES);
  const lists = await Promise.all(names.map(readAll));
  const data = Object.fromEntries(names.map((name, i) => [name, lists[i]]));
  return { state: store.fromRows(data), isNew: !data.profiles.length };
}
