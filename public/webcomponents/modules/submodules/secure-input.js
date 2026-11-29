/**
 * Secure mode for <cs-input secure="true">.
 * Renders a non-editable div box + on-screen keyboard so that no native
 * (custom / third-party) OS keyboard is ever summoned on touch devices.
 * Physical keyboard works when the box is focused (click / tab).
 */

const LETTER_ROWS = [
  ["q", "w", "e", "r", "t", "y", "u", "i", "o", "p"],
  ["a", "s", "d", "f", "g", "h", "j", "k", "l"],
  ["SHIFT", "z", "x", "c", "v", "b", "n", "m", "BACKSPACE"],
  ["SYMBOLS", "SPACE", "ENTER"],
];

const SYMBOL_ROWS = [
  ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"],
  ["-", "/", ":", ";", "(", ")", "$", "&", "@", '"'],
  [".", ",", "?", "!", "'", "#", "%", "+", "=", "BACKSPACE"],
  ["LETTERS", "SPACE", "ENTER"],
];

/** @param {string} s */
const esc = (s) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/**
 * @param {HTMLElement & Record<string, any>} host cs-input element
 * @param {{ id:string, value:string, label:string, note:string, mode:string,
 *   placeholder:string, readonly:boolean, theme:string, maxlength:number }} o
 */
export function renderSecureInput(host, o) {
  const sr = /** @type {ShadowRoot} */ (host.shadowRoot);
  const tailwind = o.theme === "tailwind";
  const dark = o.mode === "dark";

  sr.innerHTML = /*html*/ `
    <style>
      :host { display:block; width:100%; }
      .wrap { margin-top:10px; ${dark ? "color:#fff;" : ""} }
      label.lbl { display:block; font-size:${tailwind ? ".9rem" : "12px"}; margin-bottom:4px;
        ${dark ? "color:#fff;" : "color:inherit;"} }
      .box {
        box-sizing:border-box; width:100%; min-height:40px; padding:8px 10px;
        white-space:pre-wrap; word-break:break-word; overflow-wrap:anywhere;
        font:inherit; color:inherit; cursor:text; outline:none;
        user-select:none; -webkit-user-select:none; -webkit-touch-callout:none;
        ${
          tailwind
            ? "border:1px solid #e5e5e5; border-radius:8px; box-shadow:0 1px 2px 0 #0000000d;"
            : "border:none; border-bottom:1px solid #ccc; border-radius:0; padding-left:3px;"
        }
        ${dark ? "background:transparent;" : ""}
      }
      .box:focus, .box.focus {
        ${
          tailwind
            ? "box-shadow:0 0 0 3px color-mix(in oklab, #a1a1a1 40%, transparent);"
            : "border-bottom:2px solid #1976d2;"
        }
      }
      .box.disabled { opacity:.6; cursor:not-allowed; }
      .ph { color:#9ca3af; }
      .caret { display:inline-block; width:1px; height:1.1em; vertical-align:text-bottom;
        background:currentColor; visibility:hidden; }
      .box:focus .caret { visibility:visible; animation:blink 1s step-end infinite; }
      @keyframes blink { 50% { opacity:0; } }
      .kb { margin-top:8px; padding:6px; border-radius:8px; background:${dark ? "#2b2b2b" : "#e9ecef"};
        user-select:none; -webkit-user-select:none; touch-action:manipulation; }
      .kb.disabled { opacity:.5; pointer-events:none; }
      .row { display:flex; gap:4px; justify-content:center; margin-bottom:4px; }
      .row:last-child { margin-bottom:0; }
      button.key {
        flex:1 1 0; min-width:0; height:42px; padding:0; font:inherit; font-size:16px;
        border:none; border-radius:6px; cursor:pointer;
        background:${dark ? "#444" : "#fff"}; color:${dark ? "#fff" : "#111"};
        box-shadow:0 1px 1px rgba(0,0,0,.3);
        user-select:none; -webkit-user-select:none; -webkit-tap-highlight-color:transparent;
      }
      button.key:active { filter:brightness(.85); }
      button.key.fn { flex:1.5 1 0; background:${dark ? "#333" : "#adb5bd"}; }
      button.key.on { background:#1976d2; color:#fff; }
      button.key.space { flex:5 1 0; }
      button.key.enter { flex:2 1 0; }
      .notes { margin:4px 0 0 2px; font-size:12px; }
    </style>
    <div class="wrap">
      ${o.label ? `<label class="lbl">${esc(o.label)}</label>` : ""}
      <div class="box ${o.readonly ? "disabled" : ""}" part="box" role="textbox"
        aria-multiline="true" aria-label="${esc(o.label || o.id)}"
        aria-readonly="${o.readonly}" tabindex="${o.readonly ? -1 : 0}"></div>
      <div class="kb ${o.readonly ? "disabled" : ""}" part="keyboard"></div>
      <p class="notes">${o.note}</p>
    </div>`;

  const box = /** @type {HTMLElement} */ (sr.querySelector(".box"));
  const kb = /** @type {HTMLElement} */ (sr.querySelector(".kb"));

  let value = o.value;
  let layer = "letters"; // letters | symbols
  let shift = false;
  let caps = false;
  let lastShiftTap = 0;

  const paint = () => {
    box.innerHTML = value
      ? `${esc(value)}<span class="caret"></span>`
      : `<span class="ph">${esc(o.placeholder)}</span><span class="caret"></span>`;
    // trailing newline would not show an empty last line in pre-wrap
    if (value.endsWith("\n")) box.insertAdjacentHTML("beforeend", "&#8203;");
  };

  /** @param {string} next @param {boolean} [silent] */
  const setValue = (next, silent) => {
    if (o.maxlength > 0) next = Array.from(next).slice(0, o.maxlength).join("");
    if (next === value) return;
    value = next;
    paint();
    host.value = value;
    if (silent) return;
    host.internalChange = true;
    host.setAttribute("value", value);
    host.internalChange = false;
    host.dispatchEvent(
      new CustomEvent("input", {
        detail: { value },
        bubbles: true,
        composed: true,
      }),
    );
    const ev = new CustomEvent("change", {
      detail: { target: { value } },
      bubbles: true,
      composed: true,
    });
    if (typeof host.onchange === "function") host.onchange.call(host, ev);
    else host.dispatchEvent(ev);
  };

  /** @param {string} k */
  const press = (k) => {
    if (o.readonly) return;
    switch (k) {
      case "SHIFT": {
        const now = Date.now();
        if (now - lastShiftTap < 400) {
          caps = true;
          shift = false;
        } else if (caps) {
          caps = false;
          shift = false;
        } else {
          shift = !shift;
        }
        lastShiftTap = now;
        buildKb();
        return;
      }
      case "SYMBOLS":
        layer = "symbols";
        return buildKb();
      case "LETTERS":
        layer = "letters";
        return buildKb();
      case "BACKSPACE":
        return setValue(Array.from(value).slice(0, -1).join(""));
      case "SPACE":
        return setValue(value + " ");
      case "ENTER":
        return setValue(value + "\n");
      default: {
        const ch = shift || caps ? k.toUpperCase() : k;
        setValue(value + ch);
        if (shift) {
          shift = false;
          buildKb();
        }
      }
    }
  };

  const labels = {
    SHIFT: "⇧",
    BACKSPACE: "⌫",
    SPACE: "space",
    ENTER: "↵",
    SYMBOLS: "123",
    LETTERS: "ABC",
  };

  function buildKb() {
    const rows = layer === "letters" ? LETTER_ROWS : SYMBOL_ROWS;
    kb.innerHTML = rows
      .map(
        (r) =>
          `<div class="row">${r
            .map((k) => {
              const fn = k in labels;
              const cls = [
                "key",
                fn && k !== "SPACE" && k !== "ENTER" ? "fn" : "",
                k === "SPACE" ? "space" : "",
                k === "ENTER" ? "enter fn" : "",
                k === "SHIFT" && (shift || caps) ? "on" : "",
              ].join(" ");
              const text = fn
                ? labels[/** @type {keyof typeof labels} */ (k)] +
                  (k === "SHIFT" && caps ? "" : "")
                : shift || caps
                  ? k.toUpperCase()
                  : k;
              return `<button type="button" tabindex="-1" class="${cls}" data-k="${esc(k)}">${esc(text)}</button>`;
            })
            .join("")}</div>`,
      )
      .join("");
  }

  // Keyboard buttons: never take focus, never summon a native keyboard.
  kb.addEventListener("pointerdown", (e) => e.preventDefault());
  kb.addEventListener("mousedown", (e) => e.preventDefault());
  kb.addEventListener("contextmenu", (e) => e.preventDefault());
  kb.addEventListener("click", (e) => {
    const btn = /** @type {HTMLElement} */ (e.target).closest("button[data-k]");
    if (btn) press(/** @type {string} */ (btn.getAttribute("data-k")));
  });

  // Physical keyboard (box must be focused via click / tab).
  box.addEventListener("keydown", (e) => {
    if (o.readonly) return;
    if (e.ctrlKey || e.metaKey || e.altKey) {
      // block clipboard shortcuts etc.; allow browser-level ones (reload...) except paste
      if (["v", "x", "c"].includes(e.key.toLowerCase())) e.preventDefault();
      return;
    }
    if (e.key === "Tab") return;
    if (e.key === "Backspace") {
      e.preventDefault();
      press("BACKSPACE");
    } else if (e.key === "Enter") {
      e.preventDefault();
      press("ENTER");
    } else if (e.key.length === 1) {
      e.preventDefault();
      setValue(value + e.key);
    } else if (e.key === "Unidentified") {
      e.preventDefault(); // virtual-keyboard synthesized event; ignore
    }
  });
  ["paste", "cut", "copy", "drop", "contextmenu", "dragstart", "beforeinput"].forEach(
    (t) => box.addEventListener(t, (e) => e.preventDefault()),
  );
  box.addEventListener("focus", () => box.classList.add("focus"));
  box.addEventListener("blur", () => box.classList.remove("focus"));

  paint();
  buildKb();
  host.value = value;

  // allow external attribute updates
  host._secureSetValue = (/** @type {string} */ v) => setValue(v || "", true);
}
