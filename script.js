const $ = (id) => document.getElementById(id);

// Saving can be blocked by the browser, so fail quietly.
const load = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
};
const save = (key, value) => {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
};

let expr = "";
let last = "";          // expression that produced the current result
let done = false;       // true right after pressing =
let degrees = true;
let memory = 0;
let history = load("calcHistory", []);

// A small parser, so we never need eval()
function evaluate(source) {
  const pattern = /(\d+\.?\d*|\.\d+)(E[+-]?\d+)?|sin|cos|tan|log|ln|√|π|e|[-+*/^()!%]/g;
  const tokens = source.match(pattern) || [];
  if (tokens.join("") !== source) throw new Error();
  let i = 0;

  const toRad = (x) => (degrees ? (x * Math.PI) / 180 : x);
  const snap = (x) => (Math.abs(x) < 1e-12 ? 0 : x);
  const functions = {
    sin: (x) => snap(Math.sin(toRad(x))),
    cos: (x) => snap(Math.cos(toRad(x))),
    tan: (x) => (snap(Math.cos(toRad(x))) === 0 ? NaN : snap(Math.tan(toRad(x)))),
    log: Math.log10,
    ln: Math.log,
    "√": Math.sqrt,
  };

  function sum() {
    let value = term();
    while (tokens[i] === "+" || tokens[i] === "-") {
      value = tokens[i++] === "+" ? value + term() : value - term();
    }
    return value;
  }
  function term() {
    let value = unary();
    for (;;) {
      const t = tokens[i];
      if (t === "*") { i++; value *= unary(); }
      else if (t === "/") { i++; value /= unary(); }
      else if (t && (t === "(" || t === "π" || t === "e" || functions[t])) value *= unary(); // 2π, 3(4)
      else return value;
    }
  }
  function unary() {
    if (tokens[i] === "-") { i++; return -unary(); }
    const base = postfix();
    if (tokens[i] !== "^") return base;
    i++;
    return base ** unary();
  }
  function postfix() {
    let value = primary();
    for (;;) {
      if (tokens[i] === "%") { i++; value /= 100; }
      else if (tokens[i] === "!") { i++; value = factorial(value); }
      else return value;
    }
  }
  function primary() {
    const t = tokens[i++];
    if (t === "π") return Math.PI;
    if (t === "e") return Math.E;
    if (functions[t]) {
      if (tokens[i] !== "(") throw new Error();
      return functions[t](primary());
    }
    if (t === "(") {
      const value = sum();
      if (tokens[i] === ")") i++;          // missing ) at the end is allowed
      else if (i < tokens.length) throw new Error();
      return value;
    }
    const number = Number(t);
    if (Number.isNaN(number)) throw new Error();
    return number;
  }
  function factorial(n) {
    if (!Number.isInteger(n) || n < 0 || n > 170) return NaN;
    let result = 1;
    for (let k = 2; k <= n; k++) result *= k;
    return result;
  }

  const result = sum();
  if (i !== tokens.length || !Number.isFinite(result)) throw new Error();
  return String(Number(result.toPrecision(12))).replace("e", "E");
}

const pretty = (s) => s.replace(/\*/g, "×").replace(/\//g, "÷").replace(/-/g, "−");

function render(message) {
  $("display").value = message || pretty(expr) || "0";
  $("display").scrollLeft = $("display").scrollWidth;
  $("expression").textContent = done ? pretty(last) + " =" : memory ? "M = " + pretty(String(memory)) : "";
  let preview = "";
  if (!done && /[-+*/^!%(]/.test(expr)) {
    try { preview = pretty(evaluate(expr)); } catch {}
  }
  $("preview").textContent = preview;
}

function add(value) {
  if (done) {
    const continues = /^[-+*/^!%]/.test(value);
    if (!continues) expr = "";
    else if (expr.startsWith("-")) expr = `(${expr})`;
    done = false;
  }
  expr += value;
  render();
}

const actions = {
  clear() { expr = ""; done = false; render(); },
  delete() {
    expr = done ? "" : expr.replace(/(sin\(|cos\(|tan\(|log\(|ln\(|√\(|.)$/, "");
    done = false;
    render();
  },
  calculate() {
    if (!expr || done) return;
    try {
      const result = evaluate(expr);
      history = [{ expr, result }, ...history].slice(0, 20);
      save("calcHistory", history);
      last = expr;
      expr = result;
      done = true;
      render();
      renderHistory();
    } catch {
      render("Error");
    }
  },
  mc() { memory = 0; render(); },
  mr() {
    if (!memory) return;
    const text = String(memory).replace("e", "E");
    const times = !done && /[\d.πe)!%]$/.test(expr) ? "*" : "";
    add(times + (memory < 0 ? `(${text})` : text));
  },
  mplus() { changeMemory(1); },
  mminus() { changeMemory(-1); },
  async copy() {
    try { await navigator.clipboard.writeText($("display").value.replace(/−/g, "-")); $("preview").textContent = "Copied"; }
    catch { $("preview").textContent = "Couldn't copy"; }
  },
  clearHistory() { history = []; save("calcHistory", history); renderHistory(); },
};

function changeMemory(sign) {
  try { memory = Number((memory + sign * Number(evaluate(expr))).toPrecision(12)); render(); }
  catch { render("Error"); }
}

function renderHistory() {
  $("history").replaceChildren(...history.map((entry) => {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = `${pretty(entry.expr)} = ${pretty(entry.result)}`;
    button.onclick = () => { expr = entry.result; last = entry.expr; done = true; render(); };
    item.append(button);
    return item;
  }));
}

document.querySelectorAll(".buttons button, [data-action]").forEach((button) => {
  button.type = "button";
  button.onmousedown = (e) => e.preventDefault(); // keeps Enter working as "="
  button.onclick = () =>
    button.dataset.value ? add(button.dataset.value) : actions[button.dataset.action]();
});

document.addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === "Enter" && e.target.closest("button, summary")) return;
  if (/^[0-9.+\-*/^()%!]$/.test(e.key)) add(e.key);
  else if (e.key === "Enter" || e.key === "=") actions.calculate();
  else if (e.key === "Backspace") actions.delete();
  else if (e.key === "Escape") actions.clear();
  else return;
  e.preventDefault();
});

$("angle").onclick = () => {
  degrees = !degrees;
  $("angle").textContent = degrees ? "DEG" : "RAD";
  if (done) done = false;
  render();
};

function setTheme(dark) {
  document.documentElement.classList.toggle("dark", dark);
  save("calcDark", dark);
}
$("theme").onclick = () => setTheme(!document.documentElement.classList.contains("dark"));

setTheme(load("calcDark", matchMedia("(prefers-color-scheme: dark)").matches));
render();
renderHistory();
