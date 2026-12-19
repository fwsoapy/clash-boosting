"use strict";
/* The order page: reads the picks, asks calc.js for the price, and copies a short order for Discord. */
const DISCORD = "fwsoapy";
const $ = id => document.getElementById(id);
const fill = (sel, items, picked) => {
  sel.replaceChildren(...items.map(([value, text]) => new Option(text, value, false, String(value) === String(picked))));
};
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const money = n => `$${n}`;
const num = n => n.toLocaleString("en-US");

let kind = "trophies";
let order = "";

fill($("rFrom"), Calc.LEAGUES.map((n, i) => [i + 1, n]), 1);
fill($("rTo"), Calc.LEAGUES.map((n, i) => [i + 1, n]), 4);
fill($("kt"), range(1, 16).reverse().map(n => [n, n]), 15);
fill($("top"), range(1, 16).reverse().map(n => [n, n]), 15);
fill($("count"), range(1, 8).map(n => [n, n === 8 ? "All 8" : n]), 4);

/** The account in calc.js terms. Cards below the top level are counted one level lower, a fair guess for most decks. */
function account() {
  const kt = +$("kt").value, top = +$("top").value, n = +$("count").value;
  if (top >= 16) return { kt, l16: n, l15: 0, rest: 15, potions: 0 };
  if (top === 15) return { kt, l16: 0, l15: n, rest: 14, potions: 0 };
  return { kt, l16: 0, l15: 0, rest: (n * top + (8 - n) * (top - 1)) / 8, potions: 0 };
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
  warn: "Your cards are a little low, so this takes longer. That's in the price.",
  bad: "Your cards may be too low for this goal. Message me first and I'll check.",
};

function show(text, kindOf, el = $("note")) {
  el.hidden = !text;
  el.textContent = text || "";
  if (kindOf) el.dataset.kind = kindOf; else delete el.dataset.kind;
}

function update() {
  $("toast").textContent = "";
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
  $("price").textContent = money(q.price);
  $("price").classList.remove("is-off");
  $("eta").textContent = q.promise;
  const gate = q.notes.find(n => n.kind === "bad");
  if (gate) show(gate.text.replace("King Tower", "King level").replace("This account has", "You have"), "bad");
  else show(q.verdict && FIT[q.verdict.kind], q.verdict && q.verdict.kind);
  show(q.bulk ? `Includes ${Math.round(q.bulk * 100)}% off for a longer order.` : "", "good", $("bulk"));

  const title = kind === "medals" ? "Ultimate Champ medals" : $("type").textContent;
  const lines = ["Boost order", `${title}: ${goalText(req)}`];
  if (kind !== "challenge") {
    const n = +$("count").value;
    lines.push(`King level ${acc.kt}, highest cards level ${$("top").value} (${n === 8 ? "all 8" : n} in deck)`);
  }
  lines.push(`Price: ${money(q.price)}`, `Done in: ${q.promise}`);
  order = lines.join("\n");
}

function off(message) {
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
  if (!order) return toast("Fix the numbers first.");
  toast(await copy(order) ? "Order copied. Paste it in my Discord DMs." : "Couldn't copy. Send me your goal on Discord instead.");
});

// Order on Discord: copy the order, then let the link open my profile (the Discord app on phones).
document.querySelector(".js-order").addEventListener("click", e => {
  if (!order) { e.preventDefault(); return toast("Fix the numbers first."); }
  copy(order).then(ok => toast(ok ? `Order copied. Paste it in your DM to ${DISCORD}.` : `Message ${DISCORD} on Discord with your goal.`));
});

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
