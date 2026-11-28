import { icons } from "./icons.js";

/** @param {string} str */
const escape = (str) =>
  String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/**
 * @typedef {Object} DropdownButtonItem
 * @property {string} label - Display text for the item
 * @property {string} [value] - Optional value identifier (defaults to label)
 * @property {string} [icon] - Optional icon name from icons.js
 * @property {boolean} [disabled] - Whether the item is disabled
 * @property {boolean} [danger] - Whether to render the item in danger/red style
 * @property {string} [divider] - Set to "before" or "after" to add a divider
 */

/**
 * cs-dropdown-button — A trigger button that opens a dropdown menu of clickable items.
 *
 * Attributes:
 *  label        — Text shown on the trigger button (default: "Actions")
 *  icon         — Icon name shown on the trigger button (optional)
 *  items        — JSON string array of DropdownButtonItem objects
 *  placement    — "bottom-left" | "bottom-right" | "top-left" | "top-right" (default: "bottom-left")
 *  disabled     — When present, disables the trigger button
 *  variant      — "primary" | "secondary" | "ghost" | "danger" (default: "primary")
 *  size         — "sm" | "md" | "lg" (default: "md")
 *
 * Events:
 *  cs-click     — Fired when an item is clicked: detail = { label, value, index, item }
 */
class CSDropdownButton extends HTMLElement {
  constructor() {
    super();
    /** @type {ShadowRoot} */
    this.attachShadow({ mode: "open" });
    /** @type {boolean} */
    this.isOpen = false;
    /** @type {DropdownButtonItem[]} */
    this._items = [];
    this._handleClickOutside = this._handleClickOutside.bind(this);
    this._handleKeydown = this._handleKeydown.bind(this);
  }

  static get observedAttributes() {
    return [
      "label",
      "icon",
      "items",
      "placement",
      "disabled",
      "variant",
      "size",
    ];
  }

  /**
   * @param {string} name
   * @param {string|null} oldValue
   * @param {string|null} newValue
   */
  attributeChangedCallback(name, oldValue, newValue) {
    if (oldValue === newValue) return;
    if (name === "items") {
      try {
        this._items = newValue ? JSON.parse(newValue) : [];
      } catch {
        this._items = [];
      }
    }
    // If disabled is being added while the menu is open, force-close it
    // Force-close when any attribute changes while open to avoid stranded/destroyed focus
    if (this.isOpen) {
      this.isOpen = false;
    }
    this._render();
  }

  /**
   * @param {DropdownButtonItem[]} value
   */
  setItems(value) {
    this._items = value;
    this._render();
  }

  connectedCallback() {
    try {
      const raw = this.getAttribute("items");
      this._items = raw ? JSON.parse(raw) : [];
    } catch {
      this._items = [];
    }
    this._render();
    document.addEventListener("mousedown", this._handleClickOutside);
    document.addEventListener("keydown", this._handleKeydown);
  }

  disconnectedCallback() {
    document.removeEventListener("mousedown", this._handleClickOutside);
    document.removeEventListener("keydown", this._handleKeydown);
  }

  /**
   * @param {MouseEvent} event
   */
  _handleClickOutside(event) {
    const sr = this.shadowRoot;
    if (!sr) return;
    const path = event.composedPath();
    const wrapper = sr.querySelector(".cs-dropdown-wrapper");
    const clickedInside = path.some(
      (el) => el === wrapper || (el instanceof Node && wrapper?.contains(el)),
    );
    if (!clickedInside) {
      this._close();
    }
  }

  /**
   * @param {KeyboardEvent} event
   */
  _handleKeydown(event) {
    const sr = this.shadowRoot;
    if (!sr) return;

    if (event.key === "Escape" && this.isOpen && sr.activeElement !== null) {
      this._close();
      /** @type {HTMLButtonElement|null} */ (
        sr.querySelector(".cs-dropdown-trigger")
      )?.focus();
      return;
    }

    // When closed, ArrowDown/ArrowUp/Enter/Space on the trigger should open and focus first/last item
    if (!this.isOpen) {
      const trigger = /** @type {HTMLButtonElement|null} */ (
        sr.querySelector(".cs-dropdown-trigger")
      );
      if (sr.activeElement === trigger) {
        if (
          event.key === "ArrowDown" ||
          event.key === "Enter" ||
          event.key === " "
        ) {
          event.preventDefault();
          this._open(false);
        } else if (event.key === "ArrowUp") {
          event.preventDefault();
          this._open(true);
        }
      }
      return;
    }

    const items = /** @type {NodeListOf<HTMLButtonElement>} */ (
      sr.querySelectorAll(".cs-dropdown-item:not([disabled])")
    );
    if (items.length === 0) return;

    const focused = sr.activeElement;
    // Only handle navigation keys when focus is actually inside this shadow root
    if (!focused) return;
    const currentIndex = Array.from(items).indexOf(
      /** @type {HTMLButtonElement} */ (focused),
    );

    if (event.key === "ArrowDown") {
      event.preventDefault();
      const next = currentIndex < items.length - 1 ? currentIndex + 1 : 0;
      items[next]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      const prev = currentIndex > 0 ? currentIndex - 1 : items.length - 1;
      items[prev]?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      items[0]?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      items[items.length - 1]?.focus();
    } else if (event.key === "Tab") {
      this._close();
    }
  }

  /**
   * @param {boolean} [focusLast]
   */
  _open(focusLast = false) {
    if (this.hasAttribute("disabled")) return;
    this.isOpen = true;
    const sr = this.shadowRoot;
    if (!sr) return;
    const menu = /** @type {HTMLElement|null} */ (
      sr.querySelector(".cs-dropdown-menu")
    );
    const trigger = /** @type {HTMLButtonElement|null} */ (
      sr.querySelector(".cs-dropdown-trigger")
    );
    if (menu) menu.removeAttribute("hidden");
    if (trigger) trigger.setAttribute("aria-expanded", "true");
    const allItems = /** @type {NodeListOf<HTMLButtonElement>} */ (
      sr.querySelectorAll(".cs-dropdown-item:not([disabled])")
    );
    if (focusLast) {
      allItems[allItems.length - 1]?.focus();
    } else {
      allItems[0]?.focus();
    }
  }

  _close() {
    this.isOpen = false;
    const sr = this.shadowRoot;
    if (!sr) return;
    const menu = /** @type {HTMLElement|null} */ (
      sr.querySelector(".cs-dropdown-menu")
    );
    const trigger = /** @type {HTMLButtonElement|null} */ (
      sr.querySelector(".cs-dropdown-trigger")
    );
    if (menu) menu.setAttribute("hidden", "");
    if (trigger) trigger.setAttribute("aria-expanded", "false");
  }

  _toggle() {
    if (this.isOpen) {
      this._close();
    } else {
      this._open();
    }
  }

  /**
   * @param {DropdownButtonItem} item
   * @param {number} index
   */
  _onItemClick(item, index) {
    if (item.disabled) return;
    if (this.hasAttribute("disabled")) return;
    this._close();
    /** @type {HTMLSelectElement} */
    (this.shadowRoot?.querySelector(".cs-dropdown-trigger")).focus();
    this.dispatchEvent(
      new CustomEvent("cs-click", {
        detail: {
          label: item.label,
          value: item.value ?? item.label,
          index,
          item,
        },
        bubbles: true,
        composed: true,
      }),
    );
  }

  _getVariantStyles() {
    const variant = this.getAttribute("variant") || "primary";
    /** @type {Record<string, string>} */
    const variantMap = {
      primary: `
        background: #0f766e;
        color: #fff;
        border: 1.5px solid #0f766e;
      `,
      secondary: `
        background: #f1f5f9;
        color: #1e293b;
        border: 1.5px solid #cbd5e1;
      `,
      ghost: `
        background: transparent;
        color: #1e293b;
        border: 1.5px solid #cbd5e1;
      `,
      danger: `
        background: #dc2626;
        color: #fff;
        border: 1.5px solid #dc2626;
      `,
    };
    return variantMap[variant] || variantMap["primary"];
  }

  _getSizeStyles() {
    const size = this.getAttribute("size") || "md";
    /** @type {Record<string, { padding: string; fontSize: string; iconSize: string; gap: string }>} */
    const sizeMap = {
      sm: {
        padding: "4px 10px",
        fontSize: "0.78rem",
        iconSize: "14px",
        gap: "5px",
      },
      md: {
        padding: "8px 14px",
        fontSize: "0.875rem",
        iconSize: "16px",
        gap: "6px",
      },
      lg: {
        padding: "12px 20px",
        fontSize: "1rem",
        iconSize: "20px",
        gap: "8px",
      },
    };
    return sizeMap[size] || sizeMap["md"];
  }

  _render() {
    const sr = this.shadowRoot;
    if (!sr) return;

    const label = this.getAttribute("label") || "Actions";
    const iconName = this.getAttribute("icon") || "";
    const placement = this.getAttribute("placement") || "bottom-left";
    const isDisabled = this.hasAttribute("disabled");
    const variantStyles = this._getVariantStyles();
    const sizeStyles = this._getSizeStyles();

    const iconHtml = iconName
      ? `<span class="trigger-icon" aria-hidden="true" style="width:${sizeStyles.iconSize};height:${sizeStyles.iconSize};display:inline-flex;align-items:center;flex-shrink:0;">${icons(iconName)}</span>`
      : "";

    const chevronSvg = `<svg width="${sizeStyles.iconSize}" height="${sizeStyles.iconSize}" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style="flex-shrink:0;transition:transform 0.2s;"><path d="M6 9l6 6 6-6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

    // Determine menu position
    let menuPositionStyle = "";
    if (placement === "bottom-left") {
      menuPositionStyle = "top: calc(100% + 6px); left: 0;";
    } else if (placement === "bottom-right") {
      menuPositionStyle = "top: calc(100% + 6px); right: 0;";
    } else if (placement === "top-left") {
      menuPositionStyle = "bottom: calc(100% + 6px); left: 0;";
    } else if (placement === "top-right") {
      menuPositionStyle = "bottom: calc(100% + 6px); right: 0;";
    }

    const itemsHtml = this._items
      .map((item, idx) => {
        const itemIcon = item.icon
          ? `<span class="item-icon" aria-hidden="true" style="width:16px;height:16px;display:inline-flex;align-items:center;flex-shrink:0;">${icons(item.icon)}</span>`
          : "";
        const disabledAttr = item.disabled ? "disabled" : "";
        const dangerClass = item.danger ? " danger" : "";
        const dividerBefore =
          item.divider === "before"
            ? `<div class="divider" role="separator"></div>`
            : "";
        const dividerAfter =
          item.divider === "after"
            ? `<div class="divider" role="separator"></div>`
            : "";
        return `${dividerBefore}<button
          class="cs-dropdown-item${dangerClass}"
          role="menuitem"
          ${disabledAttr}
        >${itemIcon}<span class="item-label">${escape(item.label)}</span></button>${dividerAfter}`;
      })
      .join("");

    sr.innerHTML = /*html*/ `
      <style>
        *, *::before, *::after { box-sizing: border-box; }

        .cs-dropdown-wrapper {
          position: relative;
          display: inline-block;
        }

        .cs-dropdown-trigger {
          display: inline-flex;
          align-items: center;
          gap: ${sizeStyles.gap};
          padding: ${sizeStyles.padding};
          font-size: ${sizeStyles.fontSize};
          font-family: inherit;
          font-weight: 500;
          border-radius: 8px;
          cursor: pointer;
          ${variantStyles}
          transition: filter 0.15s, box-shadow 0.15s;
          white-space: nowrap;
          line-height: 1.4;
        }

        .cs-dropdown-trigger:hover:not(:disabled) {
          filter: brightness(0.92);
          box-shadow: 0 2px 8px rgba(0,0,0,0.12);
        }

        .cs-dropdown-trigger:focus-visible {
          outline: 2px solid #3b82f6;
          outline-offset: 2px;
        }

        .cs-dropdown-trigger:disabled {
          opacity: 0.48;
          cursor: not-allowed;
        }

        .cs-dropdown-trigger[aria-expanded="true"] .chevron {
          transform: rotate(180deg);
        }

        .cs-dropdown-menu {
          position: absolute;
          ${menuPositionStyle}
          min-width: 180px;
          background: #fff;
          border: 1px solid #e2e8f0;
          border-radius: 10px;
          box-shadow: 0 8px 24px rgba(15,23,42,0.12);
          z-index: 1000;
          padding: 4px;
          display: flex;
          flex-direction: column;
        }

        .cs-dropdown-menu[hidden] {
          display: none;
        }

        .cs-dropdown-item {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 8px 12px;
          background: transparent;
          border: none;
          border-radius: 7px;
          font-size: 0.875rem;
          font-family: inherit;
          font-weight: 400;
          color: #1e293b;
          cursor: pointer;
          text-align: left;
          width: 100%;
          transition: background 0.12s;
        }

        .cs-dropdown-item:hover:not(:disabled) {
          background: #f1f5f9;
        }

        .cs-dropdown-item:focus-visible {
          outline: none;
          background: #e0f2fe;
        }

        .cs-dropdown-item:disabled {
          opacity: 0.42;
          cursor: not-allowed;
        }

        .cs-dropdown-item.danger {
          color: #dc2626;
        }

        .cs-dropdown-item.danger:hover:not(:disabled) {
          background: #fee2e2;
        }

        .divider {
          height: 1px;
          background: #e2e8f0;
          margin: 3px 8px;
        }

        .item-label {
          flex: 1;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
      </style>

      <div class="cs-dropdown-wrapper" role="none">
        <button
          class="cs-dropdown-trigger"
          aria-haspopup="menu"
          aria-expanded="${this.isOpen ? "true" : "false"}"
          aria-controls="cs-dropdown-menu-inner"
          ${isDisabled ? "disabled" : ""}
        >
          ${iconHtml}
          <span class="trigger-label">${escape(label)}</span>
          <span class="chevron" aria-hidden="true">${chevronSvg}</span>
        </button>
        <div
          id="cs-dropdown-menu-inner"
          class="cs-dropdown-menu"
          role="menu"
          aria-label="${escape(label)}"
          ${this.isOpen ? "" : "hidden"}
        >${itemsHtml}</div>
      </div>
    `;

    // Attach events
    const trigger = /** @type {HTMLButtonElement|null} */ (
      sr.querySelector(".cs-dropdown-trigger")
    );
    trigger?.addEventListener("click", () => this._toggle());

    sr.querySelectorAll(".cs-dropdown-item").forEach((btn, idx) => {
      btn.addEventListener("click", () => {
        const item = this._items[idx];
        if (item) this._onItemClick(item, idx);
      });
    });
  }

  /** Programmatically open the dropdown */
  open() {
    this._open();
  }

  /** Programmatically close the dropdown */
  close() {
    this._close();
  }
}

customElements.define("cs-dropdown-button", CSDropdownButton);
