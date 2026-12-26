// Everything about who is using the app: welcome, sign up, log in, passwords, settings.
import { go, guide, openApp, render } from "./app.js";
import * as art from "./art.js";
import * as cloud from "./cloud.js";
import * as data from "./data.js";
import { commit, state } from "./data.js";
import { busy, button, closeSheet, field, form, h, notice, setCalm, show, toast } from "./ui.js";

const REPORT = "https://github.com/patel18krishna/sarvamhackathonproject/issues/new";
const link = (href, text) => h("a", { href, ...(href.startsWith("http") && { target: "_blank", rel: "noopener noreferrer" }) }, text);
const between = (...links) => links.flatMap((l, i) => (i ? [" · ", l] : [l]));

export function download(name, type, text) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h("a", { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/* ---------- opening the app ---------- */

let trouble = null; // why the account could not be opened

/** First visit, an emailed link, or an account this browser has not loaded yet. */
export async function start() {
  let kind = null;
  let problem = null;
  if (cloud.ready()) {
    try { kind = await cloud.fromLink(); } catch (error) { problem = error.message; }
  }
  if (cloud.user()) await enter();
  else if (data.openLocal()) openApp();
  else go("welcome");
  if (problem) show("About that link", notice(problem), button("Email me a new password link", () => forgot(), "primary"), button("Log in", () => logIn(), "quiet"));
  else if (kind === "recovery") newPassword();
  else if (kind === "signup" && !trouble) toast("Your email is confirmed. Welcome in.");
}

/** Open the signed-in user's account. */
async function enter() {
  go("loading");
  try {
    await data.openAccount();
    trouble = null;
  } catch (error) {
    trouble = error;
    go("problem");
    return;
  }
  openApp();
  const guest = data.guestThings();
  if (guest) offerMove(guest);
}

function offerMove(guest) {
  const n = guest.items.length;
  show("Bring your things along?",
    h("p", {}, `This browser has ${n ? `${n} ${n === 1 ? "item" : "items"}` : "a goal"} from before you logged in. Add ${n === 1 || !n ? "it" : "them"} to your account?`),
    button("Add to my account", () => { data.moveGuest(); data.sync(); closeSheet(); toast("Added to your account."); }, "primary"),
    button("Not now", closeSheet, "quiet"));
}

/** What to show when nobody is in the app yet. */
export function outside(screen) {
  if (screen === "loading") return busy("Opening your Frost Jar…");
  if (screen === "problem") {
    const again = trouble.code === "expired";
    return h("div", { className: "center" }, h("h2", {}, again ? "Please log in again" : "Your account did not open"),
      h("p", {}, again ? "You have been away for a while. Your things are safe in your account." : trouble.message),
      again ? button("Log in", () => logIn(), "primary") : button("Try again", enter, "primary"),
      button("Carry on without an account", () => { cloud.logOut(); data.leave(); guestIn(); }, "quiet"));
  }
  const jar = art.jar();
  jar.setLevel(0.55);
  return h("div", { className: "welcome" },
    h("div", { className: "scene" }, art.iceBlock({ thumb: null }), jar),
    h("h2", {}, "An ad is tempting you?"),
    h("p", {}, "Freeze the thing you want in a block of ice. Find out what pulled you. After 48 hours, decide with a cooler head."),
    button(data.guestThings() ? "Carry on without an account" : "Try without an account", guestIn, "primary big"),
    cloud.ready() && h("div", { className: "choices still" }, button("Sign up", () => signUp(), "second"), button("Log in", () => logIn(), "second")),
    h("p", { className: "small" }, cloud.ready() ? "An account keeps your things in step on all your devices. You can sign up later and keep everything." : "Your things stay in this browser."),
    h("p", { className: "small" }, between(link("help.html", "Help"), link("privacy.html", "Privacy"), link("terms.html", "Terms"))));
}
function guestIn() { data.beGuest(); openApp(); }

/** A line above every tab when something needs attention. */
export function banner() {
  if (cloud.user() && data.syncStatus() === "expired") {
    return h("div", { className: "banner" }, h("p", {}, "You have been signed out for safety. Your things are safe on this device."), button("Log in again", () => logIn(), "link"));
  }
  if (!navigator.onLine) return h("div", { className: "banner" }, h("p", {}, "You are offline. You can still look, type items in and decide."));
  if (cloud.user() && data.syncStatus() === "offline") {
    return h("div", { className: "banner" }, h("p", {}, "Not synced yet. Your changes are saved on this device."), button("Try again", () => data.sync(), "link"));
  }
  return null;
}

/* ---------- sign up, log in, passwords ---------- */

const emailField = (value) => field("email", "Email", { type: "email", autocomplete: "email", maxLength: 254, value: value || cloud.user()?.email || "" });
const passwordField = (id, label, isNew) => field(id, label, { type: "password", autocomplete: isNew ? "new-password" : "current-password", ...(isNew && { minLength: 8 }), maxLength: 72 });
const MIN = h("p", { className: "small" }, "At least 8 characters.");

export function signUp(typed) {
  const email = emailField(typed);
  const password = passwordField("password", "Password", true);
  show("Sign up", form([email, password, MIN], "Create my account", async () => {
    const address = email[1].value.trim();
    data.moveLater(address);
    if (await cloud.signUp(address, password[1].value)) { closeSheet(); await enter(); if (!trouble) toast("Your account is ready."); return; }
    show("Check your email", h("p", {}, `We sent a link to ${address}. Open it to finish signing up.`),
      h("p", { className: "small" }, "Nothing there? Look in spam. If you already have an account with this email, log in instead."),
      button("Log in", () => logIn(address), "quiet"));
  }),
  h("p", { className: "small" }, "By signing up you accept the ", link("terms.html", "terms"), " and the ", link("privacy.html", "privacy page"), "."),
  data.guestThings() && h("p", { className: "small" }, "What you have saved in this browser moves into your account."),
  button("I already have an account", () => logIn(email[1].value), "quiet"));
}

export function logIn(typed) {
  const email = emailField(typed);
  const password = passwordField("password", "Password");
  show("Log in", form([email, password], "Log in", async () => {
    await cloud.logIn(email[1].value.trim(), password[1].value);
    closeSheet();
    await enter();
  }),
  button("Forgot your password?", () => forgot(email[1].value), "quiet"),
  !cloud.user() && button("Create an account", () => signUp(email[1].value), "quiet"));
}

function forgot(typed) {
  const email = emailField(typed);
  show("Forgot your password?", h("p", {}, "We will email you a link to choose a new one."),
    form(email, "Email me a link", async () => {
      const address = email[1].value.trim();
      await cloud.forgotPassword(address);
      show("Check your email", h("p", {}, `If there is an account for ${address}, a link is on its way. It works once, for a short time.`), button("Done", closeSheet, "primary"));
    }),
    button("Back to log in", () => logIn(email[1].value), "quiet"));
}

function newPassword() {
  const password = passwordField("new-password", "New password", true);
  show("Choose a new password", h("p", {}, `For ${cloud.user().email}`),
    form([password, MIN], "Save password", async () => {
      await cloud.setPassword(password[1].value);
      closeSheet();
      toast("Your new password is saved.");
    }));
}

function changePassword() {
  const current = passwordField("password", "Current password");
  const next = passwordField("new-password", "New password", true);
  show("Change password", form([current, next, MIN], "Save password", async () => {
    await cloud.changePassword(current[1].value, next[1].value);
    closeSheet();
    data.sync();
    toast("Password changed. Other devices will need to log in again.");
  }), button("Forgot your password?", () => forgot(cloud.user().email), "quiet"));
}

async function logOut(event) {
  const out = event.currentTarget;
  out.disabled = true;
  await data.sync();
  const done = () => { cloud.logOut(); data.leave(); closeSheet(); go("welcome"); toast("You are logged out."); };
  const left = data.unsaved();
  if (!left) { done(); return; }
  out.disabled = false;
  show("Not everything is synced", h("p", {}, `${left} ${left === 1 ? "change has" : "changes have"} not reached your account yet. Logging out now would lose ${left === 1 ? "it" : "them"}.`),
    button("Stay logged in", closeSheet, "primary"), button("Log out and lose them", done, "quiet"));
}

/* ---------- the You tab ---------- */

function setting(id, label, about, on, change) {
  const box = h("input", { type: "checkbox", id, checked: on, onchange: () => { change(box.checked); commit(); render(); } });
  return h("div", { className: "setting" }, box, h("label", { htmlFor: id }, label, h("span", { className: "small" }, about)));
}

const STATUS = { saved: "Everything is synced.", saving: "Syncing…", offline: "Not synced yet. Saved on this device.", expired: "Log in again to sync." };

export function youView() {
  const me = cloud.user();
  const p = state.profile;
  const name = h("input", { id: "your-name", type: "text", maxLength: 40, value: p.name, autocomplete: "given-name", onchange: () => { p.name = name.value.trim(); name.defaultValue = p.name; commit(); toast("Name saved."); } });
  return [
    h("h2", {}, "You"),
    h("section", { className: "panel" }, h("h3", {}, "Account"), me
      ? [h("p", { className: "email" }, me.email), h("p", { className: "small", role: "status" }, STATUS[data.syncStatus()]),
        button("Change password", changePassword, "quiet"), button("Log out", logOut, "quiet")]
      : [h("p", {}, "You are using Frost Jar without an account. Your things are saved in this browser only."),
        cloud.ready() && h("div", { className: "choices still" }, button("Sign up", () => signUp(), "second"), button("Log in", () => logIn(), "second"))]),
    h("section", { className: "panel" }, h("h3", {}, "Settings"),
      h("label", { htmlFor: "your-name" }, "Your name (optional)"), name,
      setting("voice", "Voice", "Show the Speak and Hear buttons.", p.voice, (on) => { p.voice = on; }),
      setting("calm", "Less motion", "No snow, no moving pictures.", p.calm, (on) => { p.calm = on; setCalm(on); }),
      me && setting("demo", "Demo mode", "Shows a button that skips the 48 hours. For trying the app out, not for real wants.", p.demo, (on) => { p.demo = on; })),
    h("section", { className: "panel" }, h("h3", {}, "Your data"),
      button("Download my data", exportData, "quiet"),
      me ? button("Delete my account", deleteAccount, "quiet") : button("Erase everything here", eraseGuest, "quiet")),
    h("section", { className: "panel" }, h("h3", {}, "Help"),
      button("Show the introduction", () => guide(), "quiet"),
      h("p", { className: "links" }, between(link("help.html", "Questions and answers"), link("privacy.html", "Privacy"), link("terms.html", "Terms"), link(REPORT, "Report a problem")))),
  ];
}

function exportData() {
  const { guideDone, ...rest } = state;
  download("frost-jar-data.json", "application/json", JSON.stringify({ app: "Frost Jar", exportedAt: new Date().toISOString(), email: cloud.user()?.email || null, ...rest }, null, 2));
  toast("Your data is in frost-jar-data.json.");
}

function deleteAccount() {
  const password = passwordField("password", "Your password");
  show("Delete your account?",
    h("p", {}, "This deletes your account and everything in it: items, answers, goals and streak, on all your devices. It cannot be undone."),
    button("Download my data first", exportData, "quiet"),
    form(password, "Delete everything", async () => {
      await cloud.deleteAccount(password[1].value);
      data.leave();
      closeSheet();
      go("welcome");
      toast("Your account and all its data are deleted.");
    }),
    button("Keep my account", closeSheet, "quiet"));
}

function eraseGuest() {
  show("Erase everything here?", h("p", {}, "This removes your items, answers, goals and streak from this browser. It cannot be undone."),
    button("Erase everything", () => { data.erase(); closeSheet(); go("welcome"); toast("Everything here is erased."); }, "primary"),
    button("Keep my things", closeSheet, "quiet"));
}
