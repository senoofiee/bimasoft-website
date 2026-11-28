/**
 * @typedef {Object} SelectChangeTarget
 * @property {string} value
 */

/**
 * @typedef {Object} SelectChangeEvent
 * @property {SelectChangeTarget} target
 */

/**
 * @typedef {Object} CustomSelectElement
 * @property {string|null} [value]
 * @property {string|null} [data]
 * @property {string|null} [dataValue]
 * @property {string|null} [label]
 * @property {string|null} [placeholder]
 * @property {string|null} [note]
 */

class CustomSelect extends HTMLElement {
  constructor() {
    super();
    /** @type {ShadowRoot} */
    this.attachShadow({ mode: "open" });
    /** @type {boolean} */
    this.internalChange = false;
    /** @type {boolean} */
    this.isOpen = false;
    /** @type {number} */
    this.currentFocus = -1;
    /** @type {string[]} */
    this.options = [];
    /** @type {Array<{label: string, value: string}>} */
    this.optionItems = [];
    this.handleClickOutside = this.handleClickOutside.bind(this);
    this.handleKeydown = this.handleKeydown.bind(this);
  }

  static get observedAttributes() {
    return [
      "value",
      "data",
      "dataValue",
      "data-value",
      "datavalue",
      "label",
      "placeholder",
      "note",
    ];
  }

  /**
   * @param {string} name
   * @param {string|null} oldValue
   * @param {string|null} newValue
   */
  attributeChangedCallback(name, oldValue, newValue) {
    if (oldValue === newValue || this.internalChange) return;

    if (name === "value") {
      this.updateValue(newValue ?? "", true);
    } else {
      this.render();
    }
  }

  connectedCallback() {
    this.render();
    document.addEventListener("mousedown", this.handleClickOutside);
    document.addEventListener("keydown", this.handleKeydown);
  }

  disconnectedCallback() {
    document.removeEventListener("mousedown", this.handleClickOutside);
    document.removeEventListener("keydown", this.handleKeydown);
  }

  /**
   * @param {MouseEvent} event
   */
  handleClickOutside(event) {
    const sr = this.shadowRoot;
    if (!sr) return;
    const container = sr.querySelector(".select-container");

    // Use composedPath to get the actual clicked element through shadow DOM
    const path = event.composedPath();
    const clickedInside = path.some(
      (el) =>
        el === container || (el instanceof Node && container?.contains(el)),
    );

    if (!clickedInside) {
      this.closePopover();
    }
  }

  /**
   * @param {KeyboardEvent} event
   */
  handleKeydown(event) {
    if (!this.isOpen) return;

    const sr = this.shadowRoot;
    if (!sr) return;

    const items = sr.querySelectorAll(".select-item");
    if (items.length === 0) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      this.currentFocus++;
      this.addActive(items);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      this.currentFocus--;
      this.addActive(items);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (this.currentFocus > -1 && items[this.currentFocus]) {
        /** @type {HTMLElement} */ (items[this.currentFocus]).click();
      }
    } else if (event.key === "Escape") {
      this.closePopover();
    }
  }

  /**
   * @param {string} newValue
   * @param {boolean} shouldRender
   */
  updateValue(newValue, shouldRender = false) {
    const sr = this.shadowRoot;
    if (!sr) return;

    const trigger = /** @type {HTMLElement} */ (
      sr.querySelector(".select-trigger")
    );
    const hiddenInput = /** @type {HTMLInputElement} */ (
      sr.querySelector('input[type="hidden"]')
    );

    if (trigger && hiddenInput) {
      this.internalChange = true;
      const displayText = newValue
        ? this.getDisplayLabel(newValue)
        : this.getAttribute("placeholder") || "Select...";
      const triggerText = trigger.querySelector(".trigger-text");
      if (triggerText) {
        triggerText.textContent = displayText;
      }
      hiddenInput.value = newValue;

      if (shouldRender) {
        this.filterOptions("");
      }

      this.internalChange = false;
    }
  }

  closePopover() {
    const sr = this.shadowRoot;
    if (!sr) return;

    const popover = /** @type {HTMLElement} */ (
      sr.querySelector(".select-popover")
    );
    const trigger = /** @type {HTMLElement} */ (
      sr.querySelector(".select-trigger")
    );

    if (popover && trigger) {
      popover.style.display = "none";
      popover.setAttribute("data-state", "closed");
      trigger.setAttribute("aria-expanded", "false");
      trigger.setAttribute("data-state", "closed");
      this.isOpen = false;
      this.currentFocus = -1;
    }
  }

  openPopover() {
    const sr = this.shadowRoot;
    if (!sr) return;

    const popover = /** @type {HTMLElement} */ (
      sr.querySelector(".select-popover")
    );
    const trigger = /** @type {HTMLElement} */ (
      sr.querySelector(".select-trigger")
    );
    const searchInput = /** @type {HTMLInputElement} */ (
      sr.querySelector(".search-input")
    );

    if (popover && trigger) {
      popover.style.display = "block";
      popover.setAttribute("data-state", "open");
      trigger.setAttribute("aria-expanded", "true");
      trigger.setAttribute("data-state", "open");
      this.isOpen = true;

      // Focus search input
      setTimeout(() => {
        if (searchInput) {
          searchInput.value = "";
          searchInput.focus();
          this.filterOptions("");
        }
      }, 0);
    }
  }

  /**
   * Toggle popover open/closed state
   */
  togglePopoverState() {
    if (this.isOpen) {
      this.closePopover();
    } else {
      this.openPopover();
    }
  }

  /**
   * @param {string} searchTerm
   */
  filterOptions(searchTerm) {
    const sr = this.shadowRoot;
    if (!sr) return;

    const list = /** @type {HTMLElement} */ (sr.querySelector(".select-list"));
    if (!list) return;

    const term = searchTerm.toLowerCase();
    const currentValue = this.getAttribute("value") || "";
    const filtered = this.optionItems.filter((opt) =>
      `${opt.label} ${opt.value}`.toLowerCase().includes(term),
    );

    list.innerHTML = "";
    this.currentFocus = -1;

    if (filtered.length === 0) {
      const empty = document.createElement("div");
      empty.className = "select-empty";
      empty.textContent = "No results found";
      list.appendChild(empty);
      return;
    }

    filtered.forEach((option) => {
      const isSelected = option.value === currentValue;
      const item = document.createElement("div");
      item.className = "select-item";
      item.setAttribute("role", "option");
      item.setAttribute("data-selected", String(isSelected));
      item.setAttribute("data-value", option.value);

      const textSpan = document.createElement("span");
      textSpan.className = "select-item-text";
      textSpan.textContent = option.label;

      const checkIcon = document.createElement("svg");
      checkIcon.className = `select-check ${isSelected ? "opacity-100" : "opacity-0"}`;
      checkIcon.setAttribute("xmlns", "http://www.w3.org/2000/svg");
      checkIcon.setAttribute("width", "24");
      checkIcon.setAttribute("height", "24");
      checkIcon.setAttribute("viewBox", "0 0 24 24");
      checkIcon.setAttribute("fill", "none");
      checkIcon.setAttribute("stroke", "currentColor");
      checkIcon.setAttribute("stroke-width", "2");
      checkIcon.setAttribute("stroke-linecap", "round");
      checkIcon.setAttribute("stroke-linejoin", "round");
      checkIcon.innerHTML = '<path d="M20 6 9 17l-5-5"></path>';

      item.appendChild(textSpan);
      item.appendChild(checkIcon);

      item.addEventListener("click", () => {
        this.selectOption(option.value);
      });

      item.addEventListener("mouseenter", () => {
        this.currentFocus = Array.from(list.children).indexOf(item);
        this.addActive(list.querySelectorAll(".select-item"));
      });

      list.appendChild(item);
    });
  }

  /**
   * @param {string} value
   */
  selectOption(value) {
    const sr = this.shadowRoot;
    if (!sr) return;

    const trigger = /** @type {HTMLElement} */ (
      sr.querySelector(".select-trigger")
    );
    const hiddenInput = /** @type {HTMLInputElement} */ (
      sr.querySelector('input[type="hidden"]')
    );

    if (trigger && hiddenInput) {
      this.internalChange = true;
      this.setAttribute("value", value);
      const triggerText = trigger.querySelector(".trigger-text");
      if (triggerText) {
        triggerText.textContent = this.getDisplayLabel(value);
      }
      hiddenInput.value = value;

      // Dispatch change event with detail
      const changeEvent = new CustomEvent("change", {
        bubbles: true,
        composed: true,
        detail: { target: { value } },
      });
      this.dispatchEvent(changeEvent);

      // Call onchange handler if set
      if (typeof this.onchange === "function") {
        this.onchange.call(this, changeEvent);
      }

      this.internalChange = false;
      this.closePopover();
    }
  }

  /**
   * @param {string} value
   * @returns {string}
   */
  getDisplayLabel(value) {
    const found = this.optionItems.find((item) => item.value === value);
    return found ? found.label : value;
  }

  /**
   * @returns {Array<{label: string, value: string}>}
   */
  buildOptionItems() {
    const labels = (this.getAttribute("data") || "")
      .split(";")
      .map((s) => s.trim());

    const values = (
      this.getAttribute("dataValue") ||
      this.getAttribute("data-value") ||
      this.getAttribute("datavalue") ||
      this.getAttribute("data") ||
      ""
    )
      .split(";")
      .map((s) => s.trim());

    return labels.map((label, index) => ({
      label,
      value: values[index] ?? label,
    }));
  }

  /**
   * @param {NodeListOf<Element>} items
   */
  addActive(items) {
    if (!items || items.length === 0) return;
    this.removeActive(items);

    if (this.currentFocus >= items.length) this.currentFocus = 0;
    if (this.currentFocus < 0) this.currentFocus = items.length - 1;

    items[this.currentFocus].classList.add("active");
    items[this.currentFocus].scrollIntoView({ block: "nearest" });
  }

  /**
   * @param {NodeListOf<Element>} items
   */
  removeActive(items) {
    if (!items || items.length === 0) return;
    for (let item of items) {
      item.classList.remove("active");
    }
  }

  render() {
    const sr = this.shadowRoot;
    if (!sr) return;

    const id = this.getAttribute("id") || "";
    const value = this.getAttribute("value") || "";
    const label = this.getAttribute("label") || "";
    const placeholder = this.getAttribute("placeholder") || "Select...";
    const note = this.getAttribute("note") || "";
    this.optionItems = this.buildOptionItems();
    this.options = this.optionItems.map((o) => o.label);

    if (!id) {
      sr.innerHTML = `<div style="color: red;">id is required</div>`;
      return;
    }

    if (this.optionItems.length === 0) {
      sr.innerHTML = `<div style="color: red;">data is required, separated by semicolon</div>`;
      return;
    }

    const displayValue = value ? this.getDisplayLabel(value) : placeholder;

    sr.innerHTML = `
      <style>
        :host {
          display: block;
          font-family: inherit;
        }

        * {
          box-sizing: border-box;
        }

        .select-wrapper {
          margin-top:10px;
          display: flex;
          flex-direction: column;
          width: 100%;
        }

        .select-label {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          font-size: .9rem;
          margin-bottom: 10px;
          font-weight: 500;
          color: inherit;
          user-select: none;
        }

        .select-container {
          position: relative;
          width: 100%;
        }

        .select-trigger {
          display: inline-flex;
          align-items: center;
          justify-content: space-between;
          gap: 0.5rem;
          width: 100%;
          height: 2.25rem;
          padding: 0.5rem 1rem;
          font-size: 0.875rem;
          font-weight: 500;
          line-height: 1.25rem;
          color: #111827;
          background-color: #ffffff;
          border: 1px solid #e5e7eb;
          border-radius: 0.375rem;
          box-shadow: 0 1px 2px 0 rgba(0, 0, 0, 0.05);
          cursor: pointer;
          transition: all 0.15s ease;
          outline: none;
        }

        .select-trigger:hover {
          background-color: #f9fafb;
        }

        .select-trigger:focus-visible {
          outline: 2px solid #3b82f6;
          outline-offset: 2px;
        }

        .select-trigger[data-state="open"] {
          background-color: #f9fafb;
        }

        .trigger-text {
          flex: 1;
          text-align: left;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        .trigger-icon {
          flex-shrink: 0;
          width: 1rem;
          height: 1rem;
          color: #6b7280;
          transition: transform 0.15s ease;
        }

        .select-trigger[data-state="open"] .trigger-icon {
          transform: rotate(180deg);
        }

        .select-popover {
          position: absolute;
          top: calc(100% + 0.25rem);
          left: 0;
          right: 0;
          z-index: 50;
          display: none;
          background-color: #ffffff;
          border: 1px solid #e5e7eb;
          border-radius: 0.375rem;
          box-shadow: 0 10px 15px -3px rgba(0, 0, 0, 0.1), 0 4px 6px -2px rgba(0, 0, 0, 0.05);
          animation: popoverIn 0.15s ease;
        }

        @keyframes popoverIn {
          from {
            opacity: 0;
            transform: scale(0.95);
          }
          to {
            opacity: 1;
            transform: scale(1);
          }
        }

        .search-wrapper {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          padding: 0.5rem 0.75rem;
          border-bottom: 1px solid #e5e7eb;
        }

        .search-icon {
          flex-shrink: 0;
          width: 1rem;
          height: 1rem;
          color: #9ca3af;
        }

        .search-input {
          flex: 1;
          height: 2.25rem;
          padding: 0.375rem 0.5rem;
          font-size: 0.875rem;
          color: #111827;
          background-color: transparent;
          border: none;
          border-radius: 0.25rem;
          outline: none;
        }

        .search-input::placeholder {
          color: #9ca3af;
        }

        .select-list {
          max-height: 18.75rem;
          padding: 0.25rem;
          overflow-y: auto;
        }

        .select-list::-webkit-scrollbar {
          width: 0.5rem;
        }

        .select-list::-webkit-scrollbar-track {
          background: transparent;
        }

        .select-list::-webkit-scrollbar-thumb {
          background-color: #d1d5db;
          border-radius: 0.25rem;
        }

        .select-item {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 0.5rem;
          padding: 0.375rem 0.5rem;
          font-size: 0.875rem;
          color: #111827;
          background-color: transparent;
          border-radius: 0.25rem;
          cursor: pointer;
          transition: background-color 0.1s ease;
          outline: none;
          user-select: none;
        }

        .select-item:hover,
        .select-item.active {
          background-color: #f3f4f6;
        }

        .select-item[data-selected="true"] {
          background-color: rgba(59, 130, 246, 0.1);
        }

        .select-item[data-selected="true"]:hover {
          background-color: rgba(59, 130, 246, 0.15);
        }

        .select-item-text {
          flex: 1;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          pointer-events: none;
        }

        .select-check {
          flex-shrink: 0;
          width: 1rem;
          height: 1rem;
          color: #3b82f6;
          transition: opacity 0.1s ease;
          pointer-events: none;
        }

        .select-note {
          margin: 4px 0 0 0;
          font-size: 12px;
          color: #6b7280;
        }

        .dark .select-note {
          color: #9ca3af;
        }

        .select-empty {
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 1rem;
          font-size: 0.875rem;
          color: #9ca3af;
          text-align: center;
        }

        /* Dark mode */
        .dark .select-label {
          color: #e5e7eb;
        }

        .dark .select-trigger {
          background-color: rgba(255, 255, 255, 0.1);
          border-color: #4b5563;
          color: #f9fafb;
        }

        .dark .select-trigger:hover {
          background-color: rgba(255, 255, 255, 0.15);
        }

        .dark .select-trigger[data-state="open"] {
          background-color: rgba(255, 255, 255, 0.15);
        }

        .dark .trigger-icon {
          color: #9ca3af;
        }

        .dark .select-popover {
          background-color: #1f2937;
          border-color: #4b5563;
          box-shadow: 0 10px 15px -3px rgba(0, 0, 0, 0.3), 0 4px 6px -2px rgba(0, 0, 0, 0.2);
        }

        .dark .search-wrapper {
          border-color: #4b5563;
        }

        .dark .search-icon {
          color: #6b7280;
        }

        .dark .search-input {
          color: #f9fafb;
        }

        .dark .search-input::placeholder {
          color: #6b7280;
        }

        .dark .select-item {
          color: #f9fafb;
        }

        .dark .select-item:hover,
        .dark .select-item.active {
          background-color: rgba(255, 255, 255, 0.1);
        }

        .dark .select-item[data-selected="true"] {
          background-color: rgba(59, 130, 246, 0.2);
        }

        .dark .select-check {
          color: #60a5fa;
        }

        .dark .select-empty {
          color: #6b7280;
        }
      </style>

      <div class="select-wrapper">
        ${label ? `<label class="select-label" for="${id}">${label}</label>` : ""}
        <div class="select-container">
          <button
            class="select-trigger"
            type="button"
            role="combobox"
            aria-expanded="false"
            aria-haspopup="dialog"
            aria-controls="${id}-popover"
            data-state="closed"
            id="${id}-trigger"
          >
            <span class="trigger-text">${displayValue}</span>
            <svg
              class="trigger-icon"
              xmlns="http://www.w3.org/2000/svg"
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="m7 15 5 5 5-5"></path>
              <path d="m7 9 5-5 5 5"></path>
            </svg>
          </button>
          <input type="hidden" id="${id}" name="${id}" value="${value}">
          
          <div
            class="select-popover"
            id="${id}-popover"
            role="dialog"
            aria-labelledby="${id}-trigger"
            data-state="closed"
          >
            <div class="search-wrapper">
              <svg
                class="search-icon"
                xmlns="http://www.w3.org/2000/svg"
                width="24"
                height="24"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="8"></circle>
                <path d="m21 21-4.34-4.34"></path>
              </svg>
              <input
                type="text"
                class="search-input"
                placeholder="Search..."
                autocomplete="off"
                autocorrect="off"
                spellcheck="false"
              />
            </div>
            <div class="select-list" role="listbox" aria-label="Options" tabindex="-1"></div>
          </div>
        </div>
        ${note ? `<p class="select-note">${note}</p>` : ""}
      </div>
    `;

    // Attach event listeners
    const trigger = /** @type {HTMLElement} */ (
      sr.querySelector(".select-trigger")
    );
    const searchInput = /** @type {HTMLInputElement} */ (
      sr.querySelector(".search-input")
    );

    if (trigger) {
      trigger.addEventListener("click", () => {
        this.togglePopoverState();
      });
    }

    if (searchInput) {
      searchInput.addEventListener("input", (e) => {
        const target = /** @type {HTMLInputElement} */ (e.target);
        this.filterOptions(target.value);
      });

      searchInput.addEventListener("keydown", (e) => {
        const ke = /** @type {KeyboardEvent} */ (e);
        if (ke.key === "Escape") {
          this.closePopover();
          trigger?.focus();
        }
      });
    }

    // Initial render of options (hidden)
    this.filterOptions("");

    // Ensure value is displayed correctly after render
    if (value) {
      this.updateValue(value, false);
    }
  }
}

customElements.define("cs-select", CustomSelect);
