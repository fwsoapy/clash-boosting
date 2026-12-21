"use strict";
/* The order page: reads the picks, asks calc.js for the price, and copies a short order for Discord. */
const DISCORD = "fwsoapy";
const LOOKUP = "https://clash-lookup.torchchess.workers.dev/player/";
const $ = id => document.getElementById(id);
const fill = (sel, items, picked) => {
  sel.replaceChildren(...items.map(([value, text]) => new Option(text, value, false, String(value) === String(picked))));
};
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const money = n => `$${n}`;
const num = n => n.toLocaleString("en-US");

let kind = "trophies";
let order = "";
let blocked = "";   // why the goal is out of reach, when it is
let looked = null;  // the account from a tag lookup, until a level is changed by hand

fill($("rFrom"), Calc.LEAGUES.map((n, i) => [i + 1, n]), 1);
fill($("rTo"), Calc.LEAGUES.map((n, i) => [i + 1, n]), 4);
fill($("kt"), range(1, 16).reverse().map(n => [n, n]), 15);
fill($("top"), range(1, 16).reverse().map(n => [n, n]), 15);
fill($("count"), range(1, 10).map(n => [n, n === 10 ? "10+" : n]), 4);
fill($("potions"), range(0, 24).map(n => [n, n === 24 ? "24+" : n]), 0);

/** The account in calc.js terms: the looked-up one, or from the picks. Picked cards below the top level are counted
    one level lower, a fair guess for most decks. Level 16 cards past 8 make the second deck past 14,500. */
function account() {
  const potions = +$("potions").value;
  if (looked) return { ...looked.account, potions };
  const kt = +$("kt").value, top = +$("top").value, n = +$("count").value, inDeck = Math.min(8, n);
  if (top >= 16) return { kt, l16: n, l15: 0, rest: 15, potions };
  if (top === 15) return { kt, l16: 0, l15: inDeck, rest: 14, potions };
  return { kt, l16: 0, l15: 0, rest: (inDeck * top + (8 - inDeck) * (top - 1)) / 8, potions };
}

/** A whole number from a field, kept inside its min and max; null when empty or not a number. */
function field(input) {
  const v = Number(input.value);
  const ok = input.value.trim() !== "" && Number.isInteger(v) && v >= +input.min && v <= +input.max;
  input.setAttribute("aria-invalid", String(!ok));
  return ok ? v : null;
}

function request() {
  if (kind === "trophies") return { from: field($("tFrom")), to: field($("tTo")) };
  if (kind === "medals") return { from: field($("mFrom")), to: field($("mTo")) };
  if (kind === "ranked") return { from: +$("rFrom").value, to: +$("rTo").value };
  return { challenge: $("cKind").value, count: +$("cCount").value };
}

function goalText(req) {
  if (kind === "challenge") return `${req.count} × 12 wins`;
  if (kind === "ranked") return [Calc.LEAGUES[req.from - 1], Calc.LEAGUES[req.to - 1]].join(" to ");
  return [num(req.from), num(req.to)].join(" to ");
}

const FIT = {
  good: "Your cards are ready for this.",
  warn: "Your account can reach this, but it takes longer.",
};

function show(text, kindOf, el = $("note")) {
  el.hidden = !text;
  el.textContent = text || "";
  if (kindOf) el.dataset.kind = kindOf; else delete el.dataset.kind;
}

function update() {
  $("toast").textContent = "";
  blocked = "";
  $("type").textContent = document.querySelector('[aria-selected="true"]').textContent.trim();
  $("account").hidden = kind === "challenge";
  const count = $("count");
  if ($("top").value === "1" && !count.disabled) {
    count.dataset.previous = count.value;
    count.value = "8";
    count.disabled = true;
  } else if ($("top").value !== "1" && count.disabled) {
    count.value = count.dataset.previous;
    count.disabled = false;
  }
  const req = request();
  const limit = kind === "medals" ? "0 to 3,500" : "0 to 15,000";
  if (req.from === null || req.to === null) return off(`Enter whole numbers from ${limit}.`);
  if (kind !== "challenge" && !(req.to > req.from)) return off("Set a goal above where you are now.");

  const acc = account();
  const q = Calc.quote(kind, req, acc);
  if (!q.ok) return off("Set a goal above where you are now.");
  $("goal").textContent = goalText(req);
  if (kind === "challenge") $("type").textContent = Calc.CHALLENGES[req.challenge].name;
  const say = text => text.replaceAll("King Tower", "King level").replaceAll("This account", "Your account");
  if (q.blocked) {
    order = "";
    blocked = "Not possible with these cards. Message me on Discord to talk it over.";
    $("price").textContent = "Not possible";
    $("price").classList.add("is-off");
    $("eta").textContent = "N/A";
    show(q.notes.filter(n => n.kind !== "good").map(n => say(n.text)).join("\n"), "bad");
    show("", null, $("bulk"));
    return;
  }
  $("price").textContent = money(q.price);
  $("price").classList.remove("is-off");
  $("eta").textContent = q.promise;
  const fit = q.verdict ? [FIT[q.verdict.kind]] : [];
  show([...fit, ...q.notes.map(n => say(n.text))].join("\n"), q.verdict && q.verdict.kind);
  show(q.bulk ? `Includes ${Math.round(q.bulk * 100)}% off for a longer order.` : "", "good", $("bulk"));

  const title = kind === "medals" ? "Ultimate Champ medals" : $("type").textContent;
  const lines = ["Boost order", `${title}: ${goalText(req)}`];
  if (kind !== "challenge") {
    if (looked) {
      const a = looked.account;
      lines.push(`Player tag: ${looked.tag}`, `King level ${a.kt}, deck: ${a.l16} at level 16, ${a.l15} at 15, the rest about ${a.rest}` +
        (a.spare16 ? ` (${a.spare16} more level 16 cards)` : ""));
    } else {
      const n = +$("count").value, top = $("top").value;
      lines.push(`King level ${acc.kt}, highest cards level ${top} (${top === "16" && n === 10 ? "10 or more" : n} cards)`);
    }
    lines.push(`Boost potions: ${acc.potions}`);
  }
  lines.push(`Price: ${money(q.price)}`, `Done in: ${q.promise}`);
  order = lines.join("\n");
}

function off(message) {
  blocked = "";
  $("goal").textContent = "N/A";
  $("price").textContent = message;
  $("price").classList.add("is-off");
  $("eta").textContent = "N/A";
  show("");
  show("", null, $("bulk"));
  order = "";
}

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = Object.assign(document.createElement("textarea"), { value: text });
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.append(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  }
}

let toastTimer;
function toast(text) {
  $("toast").textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $("toast").textContent = ""; }, 6000);
}

/* tabs, with arrow keys between them */
const tabs = [...document.querySelectorAll('[role="tab"]')];
function pick(tab) {
  for (const t of tabs) {
    const on = t === tab;
    t.setAttribute("aria-selected", String(on));
    t.tabIndex = on ? 0 : -1;
  }
  kind = tab.dataset.kind;
  $("panel").setAttribute("aria-labelledby", tab.id);
  for (const p of document.querySelectorAll(".pair")) p.hidden = p.dataset.for !== kind;
  update();
}
tabs.forEach((tab, i) => {
  tab.addEventListener("click", () => pick(tab));
  tab.addEventListener("keydown", e => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    const next = tabs[(i + step + tabs.length) % tabs.length];
    next.focus();
    pick(next);
  });
});

$("calc").addEventListener("input", update);
$("calc").addEventListener("change", update);
$("calc").addEventListener("submit", e => e.preventDefault());

$("copy").addEventListener("click", async () => {
  if (blocked) return toast(blocked);
  if (!order) return toast("Fix the numbers first.");
  toast(await copy(order) ? "Order copied. Paste it in my Discord DMs." : "Couldn't copy. Send me your goal on Discord instead.");
});

// Order on Discord: copy the order, then let the link open my profile (the Discord app on phones).
document.querySelector(".js-order").addEventListener("click", e => {
  if (blocked) return toast(blocked);   // the link still opens, to talk it over
  if (!order) { e.preventDefault(); return toast("Fix the numbers first."); }
  copy(order).then(ok => toast(ok ? `Order copied. Paste it in your DM to ${DISCORD}.` : `Message ${DISCORD} on Discord with your goal.`));
});

/* Player tag lookup. The lookup service holds the API key and limits how often anyone can ask. */
const asked = new Map();   // tag -> the answer, so asking again costs nothing
const cleanTag = raw => {
  const t = raw.toUpperCase().replace(/[\s#]/g, "").replaceAll("O", "0");
  return /^[0289PYLQGRJCUV]{3,14}$/.test(t) ? t : null;
};
function found(text, kindOf) {
  show(text, kindOf, $("found"));
}
function use(player) {
  const a = Calc.readAccount(player), spare16 = Math.max(0, a.total16 - a.n16);
  if (!a.kt || a.deck.length < 8) return found("That account doesn't have 8 cards yet. Pick your levels below.", "bad");
  looked = { tag: a.tag, account: { kt: a.kt, l16: a.n16, l15: a.n15, rest: a.rest, spare16 } };
  // the picks show the same account, roughly; changing one goes back to the picks
  const top = a.deck[0].level, atTop = a.deck.filter(c => c.level === top).length;
  $("kt").value = String(a.kt);
  $("top").value = String(Math.max(1, top));
  $("count").value = String(Math.min(10, top === 16 && atTop === 8 ? 8 + spare16 : atTop));
  if (a.trophies !== null && a.trophies <= 15000) {
    $("tFrom").value = a.trophies;
    if (!(+$("tTo").value > a.trophies)) $("tTo").value = Math.min(15000, a.trophies + 1000);
  }
  if (a.league) {
    $("rFrom").value = String(a.league);
    if (!(+$("rTo").value > a.league)) $("rTo").value = String(Math.min(Calc.LEAGUES.length, a.league + 1));
    if (a.league === Calc.UC && a.medals <= 3500) $("mFrom").value = a.medals;
  }
  found([`Found ${a.name}: King level ${a.kt}, best deck ${a.n16} cards at 16, ${a.n15} at 15.`, ...a.notes.map(n => n.text)].join("\n"));
  update();
}
async function lookUp() {
  const tag = cleanTag($("tag").value);
  if (!tag) return found("That tag doesn't look right. It's on your profile, under your name, like #ABC123.", "bad");
  if (asked.has(tag)) return use(asked.get(tag));
  const button = $("find");
  button.disabled = true;
  found("Looking up...");
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 12000);
  try {
    const res = await fetch(LOOKUP + tag, { signal: stop.signal });
    const body = await res.json().catch(() => ({}));
    if (res.ok && Array.isArray(body.cards)) { asked.set(tag, body); return use(body); }
    found({ 404: "No player has that tag. Check it on your profile.", 429: "Too many lookups right now. Try again in a minute, or pick your levels below." }[res.status] ||
      "The lookup isn't working right now. Pick your levels below.", "bad");
  } catch {
    found("The lookup isn't working right now. Pick your levels below.", "bad");
  } finally {
    clearTimeout(timer);
    button.disabled = false;
  }
}
$("find").addEventListener("click", lookUp);
$("tag").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); lookUp(); } });
for (const id of ["kt", "top", "count"]) {
  $(id).addEventListener("change", () => {
    if (!looked) return;
    looked = null;
    found("Using the levels you picked.");
  });
}

const prices = $("prices");
$("rates").addEventListener("click", () => {
  prices.showModal();
  $("tables").scrollTop = 0;
});
$("close").addEventListener("click", () => prices.close());
prices.addEventListener("click", e => {
  if (e.target !== prices) return;
  const rect = prices.getBoundingClientRect();
  if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) prices.close();
});

/* price list, straight from the price tables so it can't drift */
function table(caption, rows) {
  const t = document.createElement("table");
  t.createCaption().textContent = caption;
  const body = t.createTBody();
  for (const [what, price] of rows) {
    const r = body.insertRow();
    r.insertCell().textContent = what;
    r.insertCell().textContent = price;
  }
  return t;
}
$("tables").append(
  table("Trophies", Calc.TROPHY_BANDS.map(b => [`${num(b.from)} to ${num(b.to)}`, money(b.price)])),
  table("Ranked", Calc.RANKED_STEPS.map((b, i) => [`${Calc.LEAGUES[i]} to ${Calc.LEAGUES[i + 1]}`, money(b.price)])),
  table("Ultimate Champ medals", Calc.MEDAL_BANDS.map(b => [`${num(b.from)} to ${num(b.to)}`, money(b.price)])),
  table("Challenges, 12 wins", Object.values(Calc.CHALLENGES).map(c => [c.name, money(c.price)])),
);

update();
