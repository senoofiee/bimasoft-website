class CsGrid extends HTMLElement {
  static get observedAttributes() {
    return ["headers", "types", "value"];
  }

  constructor() {
    super();
    this._root = this.attachShadow({ mode: "open" });
    this._data = [];
    this._headers = [];
    this._types = [];
    this._render();
  }

  connectedCallback() {
    this._pasteInput = this._root.querySelector(".cs-grid-paste-input");
    this._errorEl = this._root.querySelector(".cs-grid-error");
    if (this._pasteInput) {
      this._pasteInput.addEventListener("paste", (e) => this._onPaste(e));
    }
    this._root.addEventListener("click", (e) => this._onClick(e));
  }

  disconnectedCallback() {
    if (this._pasteInput) {
      this._pasteInput.removeEventListener("paste", (e) => this._onPaste(e));
    }
    this._root.removeEventListener("click", (e) => this._onClick(e));
  }

  attributeChangedCallback(name, oldVal, newVal) {
    if (oldVal === newVal) return;
    if (name === "headers") {
      this._headers = newVal
        ? newVal.split(",").map((h) => h.trim()).filter(Boolean)
        : [];
      this._updateTable();
    } else if (name === "types") {
      this._types = newVal
        ? newVal.split(",").map((t) => t.trim()).filter(Boolean)
        : [];
    } else if (name === "value") {
      try {
        const parsed = JSON.parse(newVal || "[]");
        if (Array.isArray(parsed)) {
          this._data = parsed;
          this._renderRows();
        }
      } catch {
        // ignore invalid JSON
      }
    }
  }

  get headers() {
    return this.getAttribute("headers") || "";
  }

  set headers(val) {
    this.setAttribute("headers", val);
  }

  get types() {
    return this.getAttribute("types") || "";
  }

  set types(val) {
    this.setAttribute("types", val);
  }

  get value() {
    return this.getAttribute("value") || "[]";
  }

  set value(val) {
    this.setAttribute("value", val);
  }

  clear() {
    this._data = [];
    this.setAttribute("value", "[]");
    this._renderRows();
    this._clearError();
  }

  getData() {
    return this._data;
  }

  setData(data) {
    this._data = Array.isArray(data) ? data : [];
    this.setAttribute("value", JSON.stringify(this._data));
    this._renderRows();
  }

  _getType(index) {
    return this._types[index] || "string";
  }

  _validateCell(value, type, colName, rowIndex) {
    if (value === "") {
      if (type === "number") return { valid: true, cast: 0 };
      if (type === "boolean") return { valid: true, cast: false };
      return { valid: true, cast: "" };
    }
    if (type === "number") {
      const num = Number(value);
      if (isNaN(num)) {
        return {
          valid: false,
          error: `Row ${rowIndex + 1}, "${colName}": expected number, got "${value}"`,
        };
      }
      return { valid: true, cast: num };
    }
    if (type === "boolean") {
      const lower = value.toLowerCase().trim();
      if (["true", "1", "yes"].includes(lower)) {
        return { valid: true, cast: true };
      }
      if (["false", "0", "no"].includes(lower)) {
        return { valid: true, cast: false };
      }
      return {
        valid: false,
        error: `Row ${rowIndex + 1}, "${colName}": expected boolean, got "${value}"`,
      };
    }
    return { valid: true, cast: value };
  }

  _checkDuplicateFirstColumn(rows) {
    const seen = new Set();
    for (let i = 0; i < rows.length; i++) {
      const val = String(rows[i][this._headers[0]] ?? "");
      if (seen.has(val)) {
        return {
          valid: false,
          error: `Duplicate value in first column "${this._headers[0]}": "${val}" at row ${i + 1}`,
        };
      }
      seen.add(val);
    }
    return { valid: true };
  }

  _onPaste(e) {
    e.preventDefault();
    const raw = e.clipboardData.getData("text");
    if (this._pasteInput) {
      this._pasteInput.value = "";
    }
    this._processPaste(raw);
  }

  _processPaste(raw) {
    if (!raw || !raw.trim()) return;
    if (!this._headers.length) {
      this._showError("No headers defined. Set headers attribute first.");
      return;
    }

    const lines = raw.split(/\r?\n/).filter((l) => l.trim());
    const parsedRows = [];
    const colCount = this._headers.length;

    for (let ri = 0; ri < lines.length; ri++) {
      const cells = lines[ri].split("\t");
      if (cells.length !== colCount) {
        this._showError(
          `Expected ${colCount} columns, got ${cells.length} at row ${ri + 1}`,
          ri,
        );
        return;
      }
      const row = {};
      for (let ci = 0; ci < colCount; ci++) {
        const header = this._headers[ci];
        const type = this._getType(ci);
        const result = this._validateCell(cells[ci], type, header, ri);
        if (!result.valid) {
          this._showError(result.error, ri, header);
          return;
        }
        row[header] = result.cast;
      }
      parsedRows.push(row);
    }

    const dupCheck = this._checkDuplicateFirstColumn(parsedRows);
    if (!dupCheck.valid) {
      this._showError(dupCheck.error);
      return;
    }

    this._clearError();
    this._data = parsedRows;
    this.setAttribute("value", JSON.stringify(this._data));
    this._renderRows();

    this.dispatchEvent(
      new CustomEvent("cs-grid:change", {
        bubbles: true,
        composed: true,
        detail: { value: this._data, raw },
      }),
    );
  }

  _showError(message, row, col) {
    if (this._errorEl) {
      this._errorEl.textContent = message;
      this._errorEl.removeAttribute("hidden");
    }
    this.dispatchEvent(
      new CustomEvent("cs-grid:error", {
        bubbles: true,
        composed: true,
        detail: { message, row, col },
      }),
    );
  }

  _clearError() {
    if (this._errorEl) {
      this._errorEl.textContent = "";
      this._errorEl.setAttribute("hidden", "");
    }
  }

  _onClick(e) {
    const target = e.composed ?
      /** @type {Element} */ (e.composedPath()[0]) :
      e.target;
    const btn = target.closest ?
      target.closest("[data-action]") :
      null;
    if (!btn) return;
    const action = btn.getAttribute("data-action");
    if (action === "clear") {
      this.clear();
    }
  }

  _render() {
    const style = document.createElement("style");
    style.textContent = `
      :host {
        display: block;
        font-family: "Segoe UI", Tahoma, Geneva, Verdana, sans-serif;
        font-size: 0.875rem;
        color: var(--cs-grid-text, #1f2937);
      }
      .cs-grid-wrapper {
        border: 1px solid var(--cs-grid-border, #dbe1ea);
        border-radius: var(--cs-grid-radius, 8px);
        overflow: hidden;
        background: var(--cs-grid-bg, #ffffff);
        min-height: 120px;
      }
      .cs-grid-wrapper:focus-within {
        border-color: var(--cs-grid-focus, #0f766e);
        box-shadow: 0 0 0 2px var(--cs-grid-focus-ring, rgba(15, 118, 110, 0.15));
      }
      .cs-grid-toolbar {
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 6px 8px;
        background: var(--cs-grid-header-bg, #f9fafb);
        border-bottom: 1px solid var(--cs-grid-border, #dbe1ea);
      }
      .cs-grid-paste-input {
        flex: 1;
        height: 2rem;
        padding: 0 10px;
        border: 1px solid var(--cs-grid-border, #dbe1ea);
        border-radius: 6px;
        background: var(--cs-grid-bg, #ffffff);
        color: var(--cs-grid-text, #1f2937);
        font-size: 0.8125rem;
        outline: none;
        cursor: default;
      }
      .cs-grid-paste-input::placeholder {
        color: var(--cs-grid-muted, #9ca3af);
      }
      .cs-grid-paste-input:focus {
        border-color: var(--cs-grid-focus, #0f766e);
      }
      .cs-grid-btn {
        height: 2rem;
        padding: 0 12px;
        border: 1px solid var(--cs-grid-border, #dbe1ea);
        border-radius: 6px;
        background: var(--cs-grid-bg, #ffffff);
        color: var(--cs-grid-text, #1f2937);
        font-size: 0.8125rem;
        font-weight: 500;
        cursor: pointer;
        white-space: nowrap;
      }
      .cs-grid-btn:hover {
        background: var(--cs-grid-hover, #f3f4f6);
      }
      .cs-grid-btn--danger {
        color: #dc2626;
      }
      .cs-grid-btn--danger:hover {
        background: #fef2f2;
      }
      .cs-grid-error {
        padding: 6px 10px;
        font-size: 0.8rem;
        color: #dc2626;
        background: #fef2f2;
        border-bottom: 1px solid #fecaca;
      }
      .cs-grid-error[hidden] {
        display: none;
      }
      table {
        width: 100%;
        border-collapse: collapse;
      }
      th {
        padding: 8px 12px;
        text-align: left;
        font-weight: 600;
        font-size: 0.75rem;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: var(--cs-grid-muted, #6b7280);
        background: var(--cs-grid-header-bg, #f9fafb);
        border-bottom: 1px solid var(--cs-grid-border, #dbe1ea);
      }
      td {
        padding: 8px 12px;
        border-bottom: 1px solid var(--cs-grid-border, #dbe1ea);
      }
      tr:last-child td {
        border-bottom: none;
      }
      tr:hover td {
        background: var(--cs-grid-hover, #f9fafb);
      }
      .cs-grid-empty {
        display: flex;
        align-items: center;
        justify-content: center;
        min-height: 100px;
        color: var(--cs-grid-muted, #9ca3af);
        font-size: 0.875rem;
      }
    `;

    const wrapper = document.createElement("div");
    wrapper.className = "cs-grid-wrapper";

    const toolbar = document.createElement("div");
    toolbar.className = "cs-grid-toolbar";

    const input = document.createElement("input");
    input.type = "text";
    input.className = "cs-grid-paste-input";
    input.placeholder = "Paste data here\u2026";
    input.autocomplete = "off";
    input.spellcheck = false;
    input.readOnly = true;
    toolbar.appendChild(input);

    const clearBtn = document.createElement("button");
    clearBtn.className = "cs-grid-btn cs-grid-btn--danger";
    clearBtn.setAttribute("data-action", "clear");
    clearBtn.textContent = "Clear";
    toolbar.appendChild(clearBtn);

    const errorEl = document.createElement("div");
    errorEl.className = "cs-grid-error";
    errorEl.setAttribute("hidden", "");

    const table = document.createElement("table");
    table.className = "cs-grid-table";

    this._thead = document.createElement("thead");
    this._tbody = document.createElement("tbody");

    table.appendChild(this._thead);
    table.appendChild(this._tbody);

    this._emptyState = document.createElement("div");
    this._emptyState.className = "cs-grid-empty";
    this._emptyState.textContent = "Paste tab-separated data into the box above to add rows.";

    wrapper.appendChild(toolbar);
    wrapper.appendChild(errorEl);
    wrapper.appendChild(table);
    wrapper.appendChild(this._emptyState);

    this._root.appendChild(style);
    this._root.appendChild(wrapper);
  }

  _updateTable() {
    const thead = this._thead;
    thead.innerHTML = "";
    if (!this._headers.length) {
      this._renderRows();
      return;
    }
    const tr = document.createElement("tr");
    for (const h of this._headers) {
      const th = document.createElement("th");
      th.textContent = h;
      tr.appendChild(th);
    }
    thead.appendChild(tr);
    this._renderRows();
  }

  _renderRows() {
    const tbody = this._tbody;
    tbody.innerHTML = "";

    if (!this._data.length) {
      tbody.style.display = "none";
      this._emptyState.style.display = "flex";
      return;
    }

    tbody.style.display = "";
    this._emptyState.style.display = "none";

    for (const row of this._data) {
      const tr = document.createElement("tr");
      for (const h of this._headers) {
        const td = document.createElement("td");
        td.textContent = row[h] ?? "";
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
  }
}

customElements.define("cs-grid", CsGrid);
