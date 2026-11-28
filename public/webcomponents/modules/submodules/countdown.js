class CSCountdown extends HTMLElement {
  /** @type {number | null} */
  #intervalId = null;

  static get observedAttributes() {
    return ["date", "time", "label", "expired-text"];
  }

  constructor() {
    super();
    this.attachShadow({ mode: "open" });
  }

  connectedCallback() {
    this.render();
    this.#start();
  }

  disconnectedCallback() {
    this.#stop();
  }

  /**
   * @param {string} name
   * @param {string} oldVal
   * @param {string} newVal
   */
  attributeChangedCallback(name, oldVal, newVal) {
    if (oldVal === newVal) return;
    if (!this.shadowRoot || !this.shadowRoot.innerHTML) return;

    if (name === "label") {
      // Patch label text without re-rendering
      const labelEl = /** @type {HTMLElement | null} */ (
        this.shadowRoot.querySelector(".label")
      );
      if (labelEl) {
        labelEl.textContent = newVal || "";
      }
      return;
    }

    if (name === "expired-text") {
      // Patch expired fallback text without re-rendering
      const expiredFallbackEl = /** @type {HTMLElement | null} */ (
        this.shadowRoot.querySelector(".expired-text-fallback")
      );
      if (expiredFallbackEl) {
        expiredFallbackEl.textContent = newVal || "Countdown finished!";
      }
      return;
    }

    // date or time changed — restart timer
    this.render();
    this.#start();
  }

  /** @returns {Date | null} */
  #getTargetDate() {
    const date = this.getAttribute("date") || "";
    if (!date) return null;
    const time = this.getAttribute("time") || "00:00:00";
    return new Date(`${date}T${time}`);
  }

  /**
   * @returns {{ days: number; hours: number; minutes: number; seconds: number; expired: boolean } | null}
   */
  #getRemaining() {
    const target = this.#getTargetDate();
    if (!target || isNaN(target.getTime())) return null;

    const diff = target.getTime() - Date.now();

    if (diff <= 0) {
      return { days: 0, hours: 0, minutes: 0, seconds: 0, expired: true };
    }

    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
    const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
    const seconds = Math.floor((diff % (1000 * 60)) / 1000);

    return { days, hours, minutes, seconds, expired: false };
  }

  #start() {
    this.#stop();
    const target = this.#getTargetDate();
    if (!target) return;

    const remaining = this.#getRemaining();

    // Apply initial state immediately
    this.#tick();

    // Only schedule interval if not already expired
    if (remaining && !remaining.expired) {
      this.#intervalId = window.setInterval(() => this.#tick(), 1000);
    }
  }

  #stop() {
    if (this.#intervalId !== null) {
      clearInterval(this.#intervalId);
      this.#intervalId = null;
    }
  }

  #tick() {
    const sr = this.shadowRoot;
    if (!sr) return;

    const remaining = this.#getRemaining();
    if (!remaining) return;

    const daysEl = /** @type {HTMLElement | null} */ (
      sr.querySelector('[data-unit="days"]')
    );
    const hoursEl = /** @type {HTMLElement | null} */ (
      sr.querySelector('[data-unit="hours"]')
    );
    const minutesEl = /** @type {HTMLElement | null} */ (
      sr.querySelector('[data-unit="minutes"]')
    );
    const secondsEl = /** @type {HTMLElement | null} */ (
      sr.querySelector('[data-unit="seconds"]')
    );
    const expiredEl = /** @type {HTMLElement | null} */ (
      sr.querySelector(".expired-message")
    );
    const timerEl = /** @type {HTMLElement | null} */ (
      sr.querySelector(".timer-grid")
    );

    if (remaining.expired) {
      this.#stop();
      if (timerEl) timerEl.style.display = "none";
      if (expiredEl) expiredEl.style.display = "block";

      // Inject text into live region at expiry moment for AT announcement.
      // Prefer slotted content text; fall back to the expired-text attribute.
      const liveEl = /** @type {HTMLElement | null} */ (
        sr.querySelector(".sr-announce")
      );
      const slotEl = /** @type {HTMLSlotElement | null} */ (
        sr.querySelector("slot")
      );
      const fallbackEl = /** @type {HTMLElement | null} */ (
        sr.querySelector(".expired-text-fallback")
      );
      if (liveEl) {
        const slottedText = slotEl
          ? slotEl
              .assignedNodes()
              .map((n) => n.textContent)
              .join("")
              .trim()
          : "";
        liveEl.textContent =
          slottedText ||
          (fallbackEl && fallbackEl.textContent) ||
          "Countdown finished!";
      }

      this.dispatchEvent(
        new CustomEvent("cs-expired", {
          bubbles: true,
          composed: true,
        }),
      );
      return;
    }

    if (timerEl) timerEl.style.display = "";
    if (expiredEl) expiredEl.style.display = "none";

    if (daysEl) daysEl.textContent = CSCountdown.#pad(remaining.days);
    if (hoursEl) hoursEl.textContent = CSCountdown.#pad(remaining.hours);
    if (minutesEl) minutesEl.textContent = CSCountdown.#pad(remaining.minutes);
    if (secondsEl) secondsEl.textContent = CSCountdown.#pad(remaining.seconds);
  }

  /** @param {number} n */
  static #pad(n) {
    return String(n).padStart(2, "0");
  }

  render() {
    const sr = this.shadowRoot;
    if (!sr) return;

    sr.innerHTML = /*html*/ `
      <style>
        :host {
          display: inline-block;
          font-family: "Segoe UI", Tahoma, Geneva, Verdana, sans-serif;
        }

        .wrapper {
          text-align: center;
          position: relative;
        }

        .label {
          font-size: 1.1rem;
          font-weight: 600;
          color: #374151;
          margin-bottom: 12px;
        }

        .label:empty {
          display: none;
        }

        .timer-grid {
          display: flex;
          gap: 10px;
          justify-content: center;
          align-items: flex-start;
          flex-wrap: wrap;
        }

        .unit-block {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 4px;
        }

        .unit-value {
          display: flex;
          align-items: center;
          justify-content: center;
          min-width: 60px;
          min-height: 60px;
          background: #0f766e;
          color: #ffffff;
          border-radius: 12px;
          font-size: 1.8rem;
          font-weight: 700;
          font-variant-numeric: tabular-nums;
          letter-spacing: 2px;
          box-shadow: 0 4px 14px rgba(15, 118, 110, 0.35);
          transition: background 0.2s;
        }

        .unit-label {
          font-size: 0.72rem;
          font-weight: 600;
          text-transform: uppercase;
          letter-spacing: 1px;
          color: #6b7280;
        }

        .separator {
          font-size: 2.2rem;
          font-weight: 700;
          color: #9ca3af;
          line-height: 70px;
          user-select: none;
        }

        .expired-message {
          display: none;
          font-size: 1.1rem;
          font-weight: 600;
          color: #6b7280;
          padding: 16px 24px;
          background: #f3f4f6;
          border-radius: 12px;
        }

        .sr-announce {
          position: absolute;
          width: 1px;
          height: 1px;
          padding: 0;
          margin: -1px;
          overflow: hidden;
          clip-path: inset(50%);
          white-space: nowrap;
          border: 0;
        }
      </style>

      <div class="wrapper">
        <div class="label"></div>

        <div class="timer-grid">
          <div class="unit-block">
            <div class="unit-value" data-unit="days">00</div>
            <div class="unit-label">Days</div>
          </div>

          <div class="separator">:</div>

          <div class="unit-block">
            <div class="unit-value" data-unit="hours">00</div>
            <div class="unit-label">Hours</div>
          </div>

          <div class="separator">:</div>

          <div class="unit-block">
            <div class="unit-value" data-unit="minutes">00</div>
            <div class="unit-label">Minutes</div>
          </div>

          <div class="separator">:</div>

          <div class="unit-block">
            <div class="unit-value" data-unit="seconds">00</div>
            <div class="unit-label">Seconds</div>
          </div>
        </div>

        <div class="expired-message">
          <span class="expired-text-fallback" aria-hidden="true"></span>
          <slot></slot>
        </div>
        <span class="sr-announce" aria-live="polite" aria-atomic="true"></span>
      </div>
    `;

    // Assign text via textContent to prevent XSS
    const labelEl = /** @type {HTMLElement} */ (sr.querySelector(".label"));
    const expiredFallbackEl = /** @type {HTMLElement} */ (
      sr.querySelector(".expired-text-fallback")
    );
    labelEl.textContent = this.getAttribute("label") || "";
    expiredFallbackEl.textContent =
      this.getAttribute("expired-text") || "Countdown finished!";

    // Use slotchange to detect whether meaningful (non-whitespace) children
    // are assigned so the expired-text fallback is shown correctly even when
    // pretty-printed HTML introduces whitespace-only text nodes.
    const slot = /** @type {HTMLSlotElement} */ (sr.querySelector("slot"));
    slot.addEventListener("slotchange", () => this.#updateExpiredFallback());
    this.#updateExpiredFallback();
  }

  #updateExpiredFallback() {
    const sr = this.shadowRoot;
    if (!sr) return;
    const slot = /** @type {HTMLSlotElement | null} */ (
      sr.querySelector("slot")
    );
    const fallback = /** @type {HTMLElement | null} */ (
      sr.querySelector(".expired-text-fallback")
    );
    if (!slot || !fallback) return;
    const hasRealContent = slot
      .assignedNodes()
      .some(
        (n) =>
          n.nodeType === Node.ELEMENT_NODE ||
          (n.nodeType === Node.TEXT_NODE &&
            /** @type {Text} */ (n).data.trim() !== ""),
      );
    fallback.style.display = hasRealContent ? "none" : "";
  }
}

customElements.define("cs-countdown", CSCountdown);
