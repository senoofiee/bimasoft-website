class CustomModal extends HTMLElement {
  titleMargin = "0";

  set confirm(/** @type {()=>void} */ callback) {
    this._confirm = callback;
  }

  set close(/** @type {()=>void} */ callback) {
    this._close = callback;
  }

  static get observedAttributes() {
    return ["open", "title", "width", "confirm-text"];
  }

  constructor() {
    super();
    this._shadowRoot = this.attachShadow({ mode: "closed" });
    this._defaultConfirmText = "Save changes";
    this._handleDocumentKeydown = (/** @type {{ key: string; }} */ event) => {
      if (event.key === "Escape" && this.hasAttribute("open")) {
        this.hide();
      }
    };
    this._isKeydownListening = false;

    // Create overlay and content
    this._modalOverlay = document.createElement("div");
    this._modalOverlay.classList.add("modal-overlay");

    this._modalContent = document.createElement("div");
    this._modalContent.classList.add("modal-content");
    this._title = this.getAttribute("title") || "";
    this._width = this.getAttribute("width") || "600px";

    // Header close (×) button
    this._closeIconBtn = document.createElement("button");
    this._closeIconBtn.classList.add("close-button");
    this._closeIconBtn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"></path><path d="m6 6 12 12"></path></svg>`;
    this._closeIconBtn.addEventListener("click", () => {
      this.hide();
    });

    // Slot for user content
    const slot = document.createElement("slot");
    const slotwraper = document.createElement("div");

    const titleElement = document.createElement("h2");
    titleElement.id = "modal-title";
    titleElement.textContent = this._title;
    titleElement.style.margin = "0";

    if (this._title) {
      titleElement.style.margin = this.titleMargin;
    }

    slotwraper.classList.add("modal-body");
    slotwraper.appendChild(titleElement);
    slotwraper.appendChild(slot);

    // Footer container
    this._footer = document.createElement("div");
    this._footer.classList.add("modal-footer");

    // Confirm button
    this._confirmButton = document.createElement("button");
    this._confirmButton.classList.add("confirm-button");
    this._confirmButton.textContent = this._defaultConfirmText;
    this._confirmButton.addEventListener("click", () => {
      if (typeof this._confirm === "function") {
        this._confirm.call(this);
      }

      const event = new CustomEvent("confirm", {
        detail: { target: this },
        bubbles: true,
        composed: true,
      });

      this.dispatchEvent(event);

      this.hide();
    });

    // Close button (in footer)
    this._closeButton = document.createElement("button");
    this._closeButton.classList.add("footer-close-button");
    this._closeButton.textContent = "Cancel";
    this._closeButton.addEventListener("click", () => {
      if (typeof this._close === "function") {
        this._close.call(this);
      }
      this.hide();
    });

    // Append buttons to footer
    this._footer.appendChild(this._confirmButton);
    this._footer.appendChild(this._closeButton);

    // Build modal structure
    this._modalContent.appendChild(this._closeIconBtn);
    this._modalContent.appendChild(slotwraper);
    this._modalContent.appendChild(this._footer);

    this._modalOverlay.appendChild(this._modalContent);
    this._shadowRoot.appendChild(this._modalOverlay);

    // Add styles
    const style = document.createElement("style");
    style.textContent = `
          :host {
            position: relative;
            color: #0a0a0a;
            font-family: inherit;
          }
          .modal-overlay {
            position: fixed;
            display: none; /* Hidden by default */
            inset: 0;
            width: 100vw;
            height: 100vh;
            background: rgba(0, 0, 0, 0.5);
            justify-content: center;
            align-items: center;
            z-index: 9999;
            animation: overlay-in 0.1s ease-out;
          }
          .modal-overlay.show {
            display: flex;
          }
          .modal-content {
            position: fixed;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%) scale(0.95);
            background: #fff;
            padding: 1rem;
            border-radius: 0.75rem;
            width: var(--cs-modal-width, 600px);
            max-width: 90%;
            max-height: 90vh;
            font-size: 0.875rem;
            box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.1), 0 24px 48px rgba(0, 0, 0, 0.18);
            animation: dialog-in 0.1s ease-out forwards;
            display: flex;
            flex-direction: column;
          }
          .modal-body {
            display: grid;
            gap: 1rem;
            overscroll-behavior: contain;
            overflow-y: auto;
            flex: 1 1 auto;
            min-height: 0;
            padding-right:20px;
          }
          ::slotted(*) {
            margin: 0;
          }
          .close-button {
            position: absolute;
            top: 0.5rem;
            right: 0.5rem;
            width: 1.75rem;
            height: 1.75rem;
            padding: 0;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            background: transparent;
            border: none;
            cursor: pointer;
            line-height: 1;
            color: #71717a;
            border-radius: min(0.375rem, 12px);
            transition: background-color 0.1s ease, color 0.1s ease, transform 0.1s ease;
          }
          .close-button:hover {
            background: rgba(0, 0, 0, 0.05);
            color: #0a0a0a;
          }
          .close-button:active {
            transform: translateY(1px);
          }
          .close-button:focus-visible,
          .confirm-button:focus-visible,
          .footer-close-button:focus-visible {
            outline: none;
            box-shadow: 0 0 0 3px rgba(161, 161, 161, 0.5);
          }
          .close-button svg {
            width: 1rem;
            height: 1rem;
            pointer-events: none;
          }
          .modal-footer {
            display: flex;
            flex-direction: column-reverse;
            justify-content: flex-end;
            gap: 0.5rem;
            margin: 1rem -1rem -1rem;
            padding: 1rem;
            background: rgba(0, 0, 0, 0.025);
            border-top: 1px solid #e5e5e5;
            border-radius: 0 0 0.75rem 0.75rem;
          }
          .modal-footer button {
            height: 2rem;
            padding: 0 0.625rem;
            border-radius: 0.5rem;
            cursor: pointer;
            font-size: 0.875rem;
            font-weight: 500;
            transition: background-color 0.1s ease, color 0.1s ease, opacity 0.1s ease,
              transform 0.1s ease, border-color 0.1s ease, box-shadow 0.1s ease;
            width: 100%;
          }
          .confirm-button {
            background-color: #18181b;
            color: #fff;
            border: 1px solid transparent;
          }
          .confirm-button:hover {
            opacity: 0.8;
          }
          .confirm-button:active {
            transform: translateY(1px);
          }
          .confirm-button:focus-visible {
            border-color: rgba(161, 161, 161, 0.75);
          }
          .modal-footer button.footer-close-button {
            background-color: #fff;
            border: 1px solid #e5e5e5;
            color: #0a0a0a;
          }
          .modal-footer button.footer-close-button:hover {
            background-color: rgba(0, 0, 0, 0.05);
            color: #0a0a0a;
          }
          .modal-footer button.footer-close-button:active {
            transform: translateY(1px);
          }
          @media (min-width: 640px) {
            .modal-footer {
              flex-direction: row;
            }
            .modal-footer button {
              width: auto;
            }
          }
          @media (prefers-reduced-motion: reduce) {
            .modal-overlay,
            .modal-content,
            .close-button,
            .modal-footer button {
              animation: none;
              transition: none;
            }
          }
          @keyframes overlay-in {
            from {
              opacity: 0;
            }
            to {
              opacity: 1;
            }
          }
          @keyframes dialog-in {
            from {
              opacity: 0;
              transform: translate(-50%, -50%) scale(0.95);
            }
            to {
              opacity: 1;
              transform: translate(-50%, -50%) scale(1);
            }
          }
        `;
    this._shadowRoot.appendChild(style);

    // Close modal when clicking outside the content
    this._modalOverlay.addEventListener("click", (event) => {
      if (event.target === this._modalOverlay) {
        this.hide();
      }
    });

    this._applyConfirmText();
  }

  connectedCallback() {
    this._applyWidth();
    if (this.hasAttribute("open")) {
      this._showModal();
    }
  }

  disconnectedCallback() {
    this._removeKeydownListener();
  }

  /**
   * @param {string} name
   **/
  attributeChangedCallback(name) {
    if (name === "open") {
      if (this.hasAttribute("open")) {
        this._showModal();
      } else {
        this._hideModal();
      }
    } else if (name === "title") {
      this._title = this.getAttribute("title") || "";
      const sr = this._shadowRoot;
      if (!sr) return;

      const elem = sr.getElementById("modal-title");
      if (!elem) return;

      elem.textContent = this._title;
      elem.style.margin = this._title ? this.titleMargin : "0";
    } else if (name === "width") {
      this._width = this.getAttribute("width") || "600px";
      this._applyWidth();
    } else if (name === "confirm-text") {
      this._applyConfirmText();
    }
  }

  _applyConfirmText() {
    if (!this._confirmButton) return;

    this._confirmButton.textContent =
      this.getAttribute("confirm-text") || this._defaultConfirmText;
  }

  _applyWidth() {
    this.style.setProperty("--cs-modal-width", this._width || "600px");
  }

  show() {
    this.setAttribute("open", "");
  }

  hide() {
    this.removeAttribute("open");
  }

  _showModal() {
    this._modalOverlay.classList.add("show");
    this._addKeydownListener();
  }

  _hideModal() {
    this._modalOverlay.classList.remove("show");
    this._removeKeydownListener();
    // Dispatch a "close" event whenever the modal is hidden
    this.dispatchEvent(
      new CustomEvent("close", {
        bubbles: true,
        composed: true,
      }),
    );
  }

  _addKeydownListener() {
    if (this._isKeydownListening) return;

    this.ownerDocument.addEventListener("keydown", this._handleDocumentKeydown);
    this._isKeydownListening = true;
  }

  _removeKeydownListener() {
    if (!this._isKeydownListening) return;

    this.ownerDocument.removeEventListener(
      "keydown",
      this._handleDocumentKeydown,
    );
    this._isKeydownListening = false;
  }
}

// Define the custom element
customElements.define("cs-modal", CustomModal);

/**
 * @typedef {{
 *   confirmText?: string;
 *   width?: string;
 *   isNotification?: boolean;
 * }} AlertModalOptions
 */

class CSModalWrapper extends HTMLElement {
  connectedCallback() {
    // @ts-ignore
    window.alertModal = this.alertModal.bind(this);

    // @ts-ignore
    window.csModal = {
      /** @type {CSModalWrapper["alertModal"]} */
      alert: this.alertModal.bind(this),
    };
  }

  /**
   * Programmatically creates and shows a modal. The element is auto-removed
   * from the DOM when it closes.
   *
   * NOTE: `content` is injected as innerHTML — only pass trusted, developer-
   * controlled HTML strings (never raw user input).
   *
   * @param {string} title - Modal title text.
   * @param {string} content - Trusted HTML string for the modal body.
   * @param {()=>void} [callback] - Called when the confirm button is clicked.
   * @param {AlertModalOptions} [options]
   * @returns {CustomModal}
   */
  alertModal(title, content, callback, options = {}) {
    const modal = /** @type {any} */ (document.createElement("cs-modal"));
    modal.setAttribute("title", title);

    if (options.width) {
      modal.setAttribute("width", options.width);
    }
    if (options.confirmText) {
      modal.setAttribute("confirm-text", options.confirmText);
    }

    // Wrap content so it occupies a single slot child
    const wrapper = document.createElement("div");
    wrapper.innerHTML = content;
    modal.appendChild(wrapper);

    const isNotification =
      options.isNotification ?? typeof callback !== "function";

    if (typeof callback === "function") {
      modal.confirm = callback;
    }

    if (isNotification) {
      modal._confirmButton.style.display = "none";
      modal._closeButton.textContent = "Close";
    }

    document.body.appendChild(modal);
    modal.show();

    modal.addEventListener(
      "close",
      () => {
        modal.remove();
      },
      { once: true },
    );

    return modal;
  }
}

customElements.define("cs-modal-wrapper", CSModalWrapper);
