/** @typedef {"top-right" | "top-left" | "bottom-right" | "bottom-left"} ToastPosition */
/** @typedef {"primary" | "secondary" | "success" | "danger" | "info" | "warning"} ToastType */

import { icons } from "./icons.js";

class BimasoftToast extends HTMLElement {
  // Global reference (for demo) so we can remove the loading toast
  loadingToastRef = null;

  /** @type {ShadowRoot | null} */
  sr = null;

  constructor() {
    super();
    this.attachShadow({ mode: "open" });
  }

  static get observedAttributes() {
    return ["value"];
  }

  /**
   *
   * @param {string} oldValue
   * @param {string} newValue
   */
  attributeChangedCallback(oldValue, newValue) {
    if (oldValue === newValue) return;
  }

  connectedCallback() {
    this.render();
  }

  /**
   * Gets (or creates) the toast container for the given position.
   * @param {ToastPosition} position - The position of the toast container.
   */
  getToastContainer(position) {
    if (!this.sr) return null;

    const containerId = `toast-container-${position}`;
    let container = this.sr.getElementById(containerId);

    // If no container for this position, create one
    if (!container) {
      container = document.createElement("div");
      container.id = containerId;
      container.classList.add("toast-container");
      container.classList.add(position);
      this.sr.appendChild(container);
    }
    return container;
  }

  /**
   * Show a dismissible toast notification.
   * @param {string} message - Text to display.
   * @param {ToastType} type
   * @param {ToastPosition} position
   * @param {number} durationMs - Duration in ms (default 3000) before automatically hiding.
   */
  showToast(
    message,
    type = "primary",
    position = "bottom-right",
    durationMs = 3000,
  ) {
    const container = this.getToastContainer(position);
    if (!container) return;

    let icon = "";

    if (type === "primary") {
      icon = icons("info");
    } else if (type === "secondary") {
      icon = icons("info");
    } else if (type === "success") {
      icon = icons("check");
    } else if (type === "danger") {
      icon = icons("error");
    } else if (type === "info") {
      icon = icons("info");
    } else if (type === "warning") {
      icon = icons("warning");
    }

    // Create toast element
    const toast = document.createElement("div");
    toast.classList.add("toast", `toast-${type}`);
    toast.innerHTML = /*html*/ `
      <div style="display: grid; grid-template-columns: auto 1fr; align-items: center; gap: 8px;">
        <div class="check-icon">${icon}</div>
        <div>${message}</div>
      </div>

    `;

    // Add to container
    container.appendChild(toast);

    // Animate in
    requestAnimationFrame(() => toast.classList.add("show"));

    // Auto-remove after duration
    setTimeout(() => {
      toast.classList.remove("show");
      toast.addEventListener("transitionend", () => {
        if (toast.parentNode) {
          toast.parentNode.removeChild(toast);
        }
      });
    }, durationMs);
  }

  /**
   * Show a loading toast indefinitely (until manually removed).
   * @param {string} message  - The loading message to display.
   * @param {ToastPosition} position - The position of the toast container.
   * @returns {HTMLElement | null}   - The toast element created, so you can remove it later.
   */
  showLoadingToast(message = "Loading...", position = "bottom-right") {
    const container = this.getToastContainer(position);

    if (!container) return null;

    // Create a toast for loading
    const toast = document.createElement("div");
    toast.classList.add("toast", "toast-loading");
    toast.innerHTML = `
        <div class="spinner"></div>
        <span>${message}</span>
      `;

    // Add to container
    container.appendChild(toast);

    // Animate in
    requestAnimationFrame(() => toast.classList.add("show"));

    // Return the toast so we can remove it manually
    return toast;
  }

  /**
   * Remove a toast (including a loading toast) from the screen.
   * @param {HTMLElement} toastEl - The toast DOM element to remove.
   */
  removeToast(toastEl) {
    if (!toastEl) {
      // Remove all toasts
      const allToasts = this.sr?.querySelectorAll(".toast");
      if (!allToasts) return;

      for (const toast of allToasts) {
        toast.remove();
        // toast.classList.remove("show");
        // toast.addEventListener("transitionend", () => {
        //   if (toast.parentNode) {
        //     toast.parentNode.removeChild(toast);
        //   }
        // });
      }

      return;
    } // In case it's null

    toastEl.classList.remove("show");
    toastEl.addEventListener("transitionend", () => {
      if (toastEl.parentNode) {
        toastEl.parentNode.removeChild(toastEl);
      }
    });
  }

  render() {
    this.sr = this.shadowRoot;
    if (!this.sr) return;

    // @ts-ignore
    window.showToast = this.showToast.bind(this);
    // @ts-ignore
    window.showLoadingToast = this.showLoadingToast.bind(this);
    // @ts-ignore
    window.removeToast = this.removeToast.bind(this);

    const globalToast = {
      /**
       *
       * @param {string} message
       * @param {number} duration
       * @param {ToastPosition} position
       * @returns
       */
      success: (message, duration = 3000, position = "top-right") =>
        this.showToast(message, "success", position, duration),

      /**
       *
       * @param {string} message
       * @param {number} duration
       * @param {ToastPosition} position
       * @returns
       */
      push: (message, duration = 3000, position = "top-right") =>
        this.showToast(message, "primary", position, duration),

      /**
       *
       * @param {string} message
       * @param {ToastPosition} position
       * @param {number} duration
       * @returns
       */
      warn: (message, duration = 3000, position = "top-right") =>
        this.showToast(message, "warning", position, duration),

      /**
       *
       * @param {string} message
       * @param {ToastPosition} position
       * @param {number} duration
       * @returns
       */
      error: (message, duration = 3000, position = "top-right") =>
        this.showToast(message, "danger", position, duration),

      /**
       *
       * @param {string} message
       * @param {ToastPosition} position
       * @param {number} duration
       * @returns
       */
      info: (message, duration = 3000, position = "top-right") =>
        this.showToast(message, "info", position, duration),

      /**
       *
       * @param {string} message
       * @param {ToastPosition} position
       * @param {number} duration
       * @returns
       */
      warning: (message, duration = 3000, position = "top-right") =>
        this.showToast(message, "warning", position, duration),

      /**
       *
       * @param {string} message
       * @param {ToastPosition} position
       * @returns
       */
      loading: (message, position = "top-right") =>
        this.showLoadingToast(message, position),

      hide: this.removeToast.bind(this),
      dismiss: this.removeToast.bind(this),
    };

    // @ts-ignore
    window.toast = globalToast;

    this.sr.innerHTML = /*html*/ `
    <style>
      /* ------------------------------
       TOAST CONTAINER BASE STYLES
       ------------------------------ */
      .toast-container {
        position: fixed;
        z-index: 9999;
        display: flex;
        flex-direction: column;
        gap: 0.5rem;
      }

      /* Position classes: top/bottom & left/right */
      .top-right {
        top: 1rem;
        right: 1rem;
        align-items: flex-end;
      }

      .top-left {
        top: 1rem;
        left: 1rem;
        align-items: flex-start;
      }

      .bottom-right {
        bottom: 1rem;
        right: 1rem;
        align-items: flex-end;
      }

      .bottom-left {
        bottom: 1rem;
        left: 1rem;
        align-items: flex-start;
      }

      /* ------------------------------
       TOAST BASE STYLES
       ------------------------------ */
      .toast {
        min-width: 200px;
        color: #fff;
        padding: .7rem 1rem;
        border-radius: 4px;
        font-family: Arial, sans-serif;
        font-size: 12px;
        opacity: 0;
        transform: translateY(20px);
        transition: opacity 0.3s, transform 0.3s;
      }

      .toast.show {
        opacity: 1;
        transform: translateY(0);
      }

      /* ------------------------------
       TOAST TYPE STYLES
       (Using approximate Bootstrap-like colors)
       ------------------------------ */
      .toast-primary {
        background-color: #007bff;
      }

      .toast-secondary {
        background-color: #6c757d;
      }

      .toast-success {
        background-color: #28a745;
      }

      .toast-danger {
        background-color: #dc3545;
      }

      .toast-info {
        background-color: #17a2b8;
      }

      .toast-warning {
        background-color: #ffc107;
        color: #212529; /* Ensure text is readable on a light background */
      }

      /* ------------------------------
       TOAST LOADING STYLE
       ------------------------------ */
      .toast-loading {
        background-color: #6c757d; /* Gray-ish background */
        display: flex;
        align-items: center;
        gap: 0.5rem; /* Space between spinner and text */
      }

      /* Simple CSS spinner */
      .toast-loading .spinner {
        width: 1rem;
        height: 1rem;
        border: 2px solid #fff; /* Outer color */
        border-top: 2px solid rgba(255, 255, 255, 0.3); /* Lighter top to create the spin effect */
        border-radius: 50%;
        animation: spin 0.6s linear infinite;
      }

      /* icon */
      .check-icon{
        width: 15px;
        height: 15px;
      }

      @keyframes spin {
        to {
          transform: rotate(360deg);
        }
      }      
    </style>
    `;

    const aaabtn = this.sr.getElementById("aaa");
    if (!aaabtn) return;

    aaabtn.onclick = () => {
      this.showToast("Success - Bottom Right", "success", "bottom-right");
    };
  }
}

customElements.define("cs-toast", BimasoftToast);
