class CsSortable extends HTMLElement {
  static get observedAttributes() {
    return ["deleteable", "insertable", "arrowable"];
  }

  constructor() {
    super();
    this._shadow = this.attachShadow({ mode: "open" });
    this._dragSrcEl = null;
    this._dragSrcIndex = -1;
    this._render();
  }

  /**
   * @param {string} name
   * @param {string|null} oldValue
   * @param {string|null} newValue
   */
  attributeChangedCallback(name, oldValue, newValue) {
    if (oldValue === newValue) return;
    if (name === "deleteable") {
      this._updateDeleteButtons();
    } else if (name === "insertable" || name === "arrowable") {
      this._updateInsertButton();
    }
  }

  get _isDeletable() {
    const v = this.getAttribute("deleteable");
    return v === "" || v === "true";
  }

  get _isInsertable() {
    const v = this.getAttribute("insertable");
    return v === "" || v === "true";
  }

  get _isArrowable() {
    const v = this.getAttribute("arrowable");
    return v === "" || v === "true";
  }

  // ─── Shadow DOM ────────────────────────────────────────────────────────────

  _render() {
    const style = document.createElement("style");
    style.textContent = `
      :host {
        display: block;
      }
      .sortable-root {
        border: 1px solid #e2e8f0;
        border-radius: 8px;
        overflow: hidden;
        background: #ffffff;
      }
      ::slotted([data-cs-wrapped]) {
        display: flex !important;
        align-items: center !important;
        gap: 8px !important;
        padding: 6px 8px !important;
        border-bottom: 1px solid #e2e8f0 !important;
        background: #ffffff !important;
        transition: background 0.15s ease !important;
        box-sizing: border-box !important;
        margin: 0 !important;
      }
      ::slotted([data-cs-wrapped]:hover) {
        background: #f8fafc !important;
      }
      ::slotted([data-cs-wrapped].dragging) {
        opacity: 0.4 !important;
        cursor: grabbing !important;
      }
      ::slotted([data-cs-wrapped].drag-over) {
        border-top: 2px solid #3b82f6 !important;
      }
      .insert-btn {
        display: flex;
        align-items: center;
        gap: 6px;
        width: 100%;
        padding: 8px 12px;
        border: none;
        background: transparent;
        color: #94a3b8;
        font-size: 0.75rem;
        font-family: inherit;
        cursor: pointer;
        text-align: left;
        border-top: 1px solid #e2e8f0;
        transition: color 0.15s ease, background 0.15s ease;
        box-sizing: border-box;
      }
      .insert-btn:hover {
        color: #0f172a;
        background: #f8fafc;
      }
      .insert-btn[hidden] {
        display: none !important;
      }
    `;

    const root = document.createElement("div");
    root.className = "sortable-root";

    this._slot = document.createElement("slot");
    this._slot.addEventListener("slotchange", () => this._onSlotChange());

    this._insertBtn = document.createElement("button");
    this._insertBtn.className = "insert-btn";
    this._insertBtn.type = "button";
    this._insertBtn.hidden = !this._isInsertable;
    this._insertBtn.innerHTML = `
      <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
        <path d="M12 5l0 14"></path><path d="M5 12l14 0"></path>
      </svg>
      Add item
    `;
    this._insertBtn.addEventListener("click", () => {
      this.dispatchEvent(
        new CustomEvent("cs-insert", {
          bubbles: true,
          composed: true,
          detail: {
            position: "end",
            index: this.items.length,
          },
        }),
      );
    });

    root.appendChild(this._slot);
    root.appendChild(this._insertBtn);
    this._shadow.appendChild(style);
    this._shadow.appendChild(root);
  }

  // ─── Slot / wrapping ───────────────────────────────────────────────────────

  _onSlotChange() {
    const assigned = this._slot ? this._slot.assignedElements() : [];
    assigned.forEach((el) => {
      if (!el.hasAttribute("data-cs-wrapped")) {
        this._wrapItem(/** @type {HTMLElement} */ (el));
      }
    });
  }

  /** @param {HTMLElement} el */
  _wrapItem(el) {
    const wrapper = document.createElement("div");
    wrapper.setAttribute("data-cs-wrapped", "");

    // Grip handle
    const grip = this._makeGrip();

    // Content container
    const content = document.createElement("div");
    content.className = "cs-content";
    content.style.cssText =
      "flex: 1; min-width: 0; display: flex; align-items: center;";

    // Insert wrapper before el, then move el inside
    /** @type {ParentNode} */ (el.parentNode).insertBefore(wrapper, el);
    content.appendChild(el);

    wrapper.appendChild(grip);
    wrapper.appendChild(content);
    this._syncWrapperActionButtons(wrapper);

    this._setupDrag(wrapper);
  }

  _makeGrip() {
    const grip = document.createElement("button");
    grip.className = "cs-grip";
    grip.type = "button";
    grip.setAttribute("aria-label", "Drag to reorder");
    grip.setAttribute("aria-roledescription", "sortable");
    grip.style.cssText = `
      cursor: grab; color: #94a3b8; background: none; border: none;
      padding: 2px 3px; display: flex; align-items: center; flex-shrink: 0;
      border-radius: 4px; transition: color 0.15s ease; line-height: 1;
    `;
    grip.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="currentColor" stroke="none">
      <circle cx="9" cy="5" r="1.2"></circle>
      <circle cx="9" cy="12" r="1.2"></circle>
      <circle cx="9" cy="19" r="1.2"></circle>
      <circle cx="15" cy="5" r="1.2"></circle>
      <circle cx="15" cy="12" r="1.2"></circle>
      <circle cx="15" cy="19" r="1.2"></circle>
    </svg>`;
    grip.addEventListener("mouseenter", () => {
      grip.style.color = "#0f172a";
    });
    grip.addEventListener("mouseleave", () => {
      grip.style.color = "#94a3b8";
    });
    // Grip mousedown makes the wrapper draggable, mouseup restores
    grip.addEventListener("mousedown", () => {
      /** @type {HTMLElement|null} */ (
        grip.closest("[data-cs-wrapped]")
      )?.setAttribute("draggable", "true");
    });
    return grip;
  }

  /** @param {HTMLElement} wrapper */
  _makeDeleteButton(wrapper) {
    const del = document.createElement("button");
    del.className = "cs-delete";
    del.type = "button";
    del.setAttribute("aria-label", "Delete item");
    del.setAttribute("data-cs-delete", "");
    del.style.cssText = `
      cursor: pointer; color: #94a3b8; background: none; border: none;
      padding: 2px 3px; display: flex; align-items: center; flex-shrink: 0;
      border-radius: 4px; transition: color 0.15s ease; line-height: 1;
    `;
    del.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M4 7l16 0"></path>
      <path d="M10 11l0 6"></path>
      <path d="M14 11l0 6"></path>
      <path d="M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2 -2l1 -12"></path>
      <path d="M9 7v-3a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v3"></path>
    </svg>`;
    del.addEventListener("mouseenter", () => {
      del.style.color = "#ef4444";
    });
    del.addEventListener("mouseleave", () => {
      del.style.color = "#94a3b8";
    });
    del.addEventListener("click", () => {
      const allWrappers = Array.from(
        this.querySelectorAll("[data-cs-wrapped]"),
      );
      const index = allWrappers.indexOf(wrapper);
      const userEl = wrapper.querySelector(".cs-content > *");
      wrapper.remove();
      this.dispatchEvent(
        new CustomEvent("cs-delete", {
          bubbles: true,
          composed: true,
          detail: { index, item: userEl },
        }),
      );
    });
    return del;
  }

  /**
   * @param {HTMLElement} wrapper
   * @param {"above"|"below"} position
   */
  _makeInsertNearButton(wrapper, position) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "cs-insert-near";
    btn.setAttribute(
      "aria-label",
      position === "above" ? "Add item above" : "Add item below",
    );
    btn.style.cssText = `
      cursor: pointer; color: #94a3b8; background: none; border: none;
      padding: 2px 3px; display: flex; align-items: center; flex-shrink: 0;
      border-radius: 4px; transition: color 0.15s ease; line-height: 1;
    `;
    btn.innerHTML =
      position === "above"
        ? `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 18V6"></path><path d="M7 11l5-5 5 5"></path></svg>`
        : `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 6v12"></path><path d="M7 13l5 5 5-5"></path></svg>`;
    btn.addEventListener("mouseenter", () => {
      btn.style.color = "#0f172a";
    });
    btn.addEventListener("mouseleave", () => {
      btn.style.color = "#94a3b8";
    });
    btn.addEventListener("click", () => {
      const allWrappers = Array.from(
        this.querySelectorAll("[data-cs-wrapped]"),
      );
      const wrapperIndex = allWrappers.indexOf(wrapper);
      if (wrapperIndex < 0) return;
      const insertIndex =
        position === "above" ? wrapperIndex : wrapperIndex + 1;
      const referenceItem = wrapper.querySelector(".cs-content > *");
      this.dispatchEvent(
        new CustomEvent("cs-insert", {
          bubbles: true,
          composed: true,
          detail: {
            position,
            index: insertIndex,
            referenceItem,
          },
        }),
      );
    });
    return btn;
  }

  /** @param {HTMLElement} wrapper */
  _syncWrapperActionButtons(wrapper) {
    let actions = /** @type {HTMLElement|null} */ (
      wrapper.querySelector("[data-cs-actions]")
    );
    if (!actions) {
      actions = document.createElement("div");
      actions.setAttribute("data-cs-actions", "");
      actions.style.cssText = `
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 2px;
        flex-shrink: 0;
      `;
      wrapper.appendChild(actions);
    }

    actions.textContent = "";
    if (this._isInsertable && this._isArrowable) {
      actions.appendChild(this._makeInsertNearButton(wrapper, "above"));
    }
    if (this._isDeletable) {
      actions.appendChild(this._makeDeleteButton(wrapper));
    }
    if (this._isInsertable && this._isArrowable) {
      actions.appendChild(this._makeInsertNearButton(wrapper, "below"));
    }

    if (!actions.childElementCount) {
      actions.remove();
    }
  }

  _updateDeleteButtons() {
    this.querySelectorAll("[data-cs-wrapped]").forEach((wrapper) => {
      const htmlWrapper = /** @type {HTMLElement} */ (wrapper);
      this._syncWrapperActionButtons(htmlWrapper);
    });
  }

  _updateInsertButton() {
    if (this._insertBtn) {
      this._insertBtn.hidden = !this._isInsertable;
    }
    this.querySelectorAll("[data-cs-wrapped]").forEach((wrapper) => {
      const htmlWrapper = /** @type {HTMLElement} */ (wrapper);
      this._syncWrapperActionButtons(htmlWrapper);
    });
  }

  // ─── Drag and Drop ─────────────────────────────────────────────────────────

  /** @param {HTMLElement} wrapper */
  _setupDrag(wrapper) {
    wrapper.setAttribute("draggable", "true");

    wrapper.addEventListener("dragstart", (/** @type {DragEvent} */ e) => {
      this._dragSrcEl = wrapper;
      this._dragSrcIndex = Array.from(
        this.querySelectorAll("[data-cs-wrapped]"),
      ).indexOf(wrapper);
      // Small delay so the drag image captures the un-faded state
      requestAnimationFrame(() => wrapper.classList.add("dragging"));
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", "");
      }
    });

    wrapper.addEventListener("dragover", (/** @type {DragEvent} */ e) => {
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
      if (wrapper !== this._dragSrcEl) {
        wrapper.classList.add("drag-over");
      }
    });

    wrapper.addEventListener("dragleave", (/** @type {DragEvent} */ e) => {
      // Only remove if leaving the wrapper itself (not a child)
      if (!wrapper.contains(/** @type {Node|null} */ (e.relatedTarget))) {
        wrapper.classList.remove("drag-over");
      }
    });

    wrapper.addEventListener("drop", (/** @type {DragEvent} */ e) => {
      e.preventDefault();
      wrapper.classList.remove("drag-over");
      if (!this._dragSrcEl || this._dragSrcEl === wrapper) return;

      const wrappers = Array.from(this.querySelectorAll("[data-cs-wrapped]"));
      const fromIdx = wrappers.indexOf(this._dragSrcEl);
      const toIdx = wrappers.indexOf(wrapper);

      if (fromIdx < toIdx) {
        this.insertBefore(this._dragSrcEl, wrapper.nextElementSibling);
      } else {
        this.insertBefore(this._dragSrcEl, wrapper);
      }

      const items = Array.from(
        this.querySelectorAll("[data-cs-wrapped] .cs-content > *"),
      );
      this.dispatchEvent(
        new CustomEvent("cs-reorder", {
          bubbles: true,
          composed: true,
          detail: { from: fromIdx, to: toIdx, items },
        }),
      );
    });

    wrapper.addEventListener("dragend", () => {
      wrapper.classList.remove("dragging");
      this.querySelectorAll("[data-cs-wrapped]").forEach((w) =>
        w.classList.remove("drag-over"),
      );
      this._dragSrcEl = null;
      this._dragSrcIndex = -1;
    });
  }

  // ─── Public API ────────────────────────────────────────────────────────────

  /** Returns ordered array of the original user-provided child elements */
  get items() {
    return Array.from(
      this.querySelectorAll("[data-cs-wrapped] .cs-content > *"),
    );
  }
}

customElements.define("cs-sortable", CsSortable);
