class InfoCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this.internalChange = false;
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
    if (oldValue === newValue || this.internalChange) return;
  }

  connectedCallback() {
    this.render();
  }

  render() {
    const sr = this.shadowRoot;
    if (!sr) return;

    const title = this.getAttribute("title") || "";
    const btnTitle = this.getAttribute("btn-title") || "";
    const value = this.getAttribute("value") || "";
    const unit = this.getAttribute("unit") || "";
    const link = this.getAttribute("link") || "";
    const background = this.getAttribute("background") || "";

    sr.innerHTML = /*html*/ `
      <div style="background: ${background}; padding: 20px; border-radius: 10px; color:#fff">
        <div
          style="
            margin-bottom: 10px;
            display: flex;
            justify-content: space-between;
            align-items: center;
          "
        >
          <div style="font-weight: bold">${title}</div>
          ${
            link
              ? /*html*/ `
            <a href="${link}" 
              style="
              background: none;
              border-radius: 10px;
              background: #fff;
              padding: 5px 15px;
              text-decoration: none;
              color : #000;
              font-size : 0.8em;
              font-weight: bold;">
              ${btnTitle}
            </a>          
            `
              : ""
          }
        </div>
        <div
          style="font-size: 3em; display: flex; justify-content: space-between"
        >
          <div>${value}
            <span style="font-size: 0.3em; vertical-align: top;position:relative; top:10px;">${unit}</span>
          </div>
          <div>
            <slot name="icon">slot-icon</slot>
          </div>
        </div>
      </div>
    `;
  }
}

customElements.define("cs-infocard", InfoCard);
