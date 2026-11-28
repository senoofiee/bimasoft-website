class CustomRadio extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this.internalChange = false;
  }

  static get observedAttributes() {
    return ["value", "data", "dataValue", "data-value", "max-checked"];
  }

  /**
   *
   * @param {string} name
   * @param {string} oldValue
   * @param {string} newValue
   */
  attributeChangedCallback(name, oldValue, newValue) {
    if (oldValue === newValue || this.internalChange) return;

    const sr = this.shadowRoot;
    if (!sr) return;

    if (name === "value") {
      this.internalChange = true;
      const radioButtons = sr.querySelectorAll("input");
      this.value = newValue;
      const value = newValue?.split(";") || [];
      const type = this.getAttribute("type") || "radio";

      if (type === "checkbox") {
        radioButtons.forEach((radio) => {
          radio.checked = value.includes(radio.value);
        });
      } else if (type === "radio") {
        radioButtons.forEach((radio) => {
          radio.checked = false;
        });
      }
      radioButtons.forEach((radio) => {
        if (value.includes(radio.value)) {
          radio.checked = true;
        }
      });
      this.internalChange = false;
      this._updateMaxChecked();
    } else if (name === "data") {
      this.render();
    } else if (name === "dataValue") {
      this.render();
    } else if (name === "data-value") {
      this.render();
    } else if (name === "datavalue") {
      this.render();
    } else if (name === "max-checked") {
      this._updateMaxChecked();
    }
  }

  connectedCallback() {
    this.render();
  }

  _updateMaxChecked() {
    const sr = this.shadowRoot;
    if (!sr) return;
    const type = this.getAttribute("type") || "radio";
    if (type !== "checkbox") return;
    const maxChecked = parseInt(this.getAttribute("max-checked") || "0", 10);
    if (!maxChecked) {
      sr.querySelectorAll("input").forEach((r) => {
        r.disabled = false;
      });
      return;
    }
    const radios = sr.querySelectorAll("input");
    let checkedCount = 0;
    radios.forEach((r) => {
      if (r.checked) checkedCount++;
    });
    radios.forEach((r) => {
      r.disabled = !r.checked && checkedCount >= maxChecked;
    });
  }

  render() {
    const sr = this.shadowRoot;
    if (!sr) return;

    const id = this.getAttribute("id") || "radio";
    const label = this.getAttribute("label") || "";
    /** @type {string[]} */
    const dataValue =
      (
        this.getAttribute("dataValue") ||
        this.getAttribute("data-value") ||
        this.getAttribute("datavalue")
      )?.split(";") || [];
    let data = this.getAttribute("data")?.split(";#;") || [];
    if (data.length <= 1) {
      data = this.getAttribute("data")?.split(";") || [];
    }

    const value = this.getAttribute("value")?.split(";") || [];
    const cols = this.getAttribute("cols") || "1";
    const note = this.getAttribute("note") || "";
    const type =
      /** @type {"radio" | "checkbox"} */
      (this.getAttribute("type")) || "radio";
    const style = this.getAttribute("style") || "";

    sr.innerHTML = /*html*/ `
    <style>
        *,
        *:after,
        *:before {
          box-sizing: border-box;
        }

        .container {
          color: #0a0a0a;
          background: transparent;
          margin-bottom: 20px;
        }

        form {
          display: flex;
          flex-wrap: wrap;
          flex-direction: column;
        }

        label {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          cursor: pointer;
          position: relative;
          margin-bottom: 0.375em;
        }

        label input {
          position: absolute;
          left: -9999px;
        }

        label input:disabled {
          cursor: not-allowed;
        }

        label span {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          padding: 0;
          border-radius: 0;
          background: transparent;
          color: #0a0a0a;
          font-size: 0.875rem;
          font-weight: 400;
          line-height: 1;
          transition: color 0.15s ease;
        }

        label span::before {
          content: ${type === "checkbox" ? '""' : '""'};
          display: inline-flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
          width: 16px;
          height: 16px;
          margin: 0;
          background: transparent;
          border: ${type === "radio" ? "2px solid #18181b" : "1px solid #18181b"};
          border-radius: ${type === "radio" ? "50%" : "4px"};
          box-shadow: none;
          color: transparent;
          font-size: 12px;
          font-weight: 700;
          line-height: 1;
          transition: all 0.15s ease;
        }

        label input:checked + span::before {
          ${
            type === "radio"
              ? "box-shadow: inset 0 0 0 4px #18181b; border-color: #18181b;"
              : "content: '\\2713'; background: #18181b; border-color: #18181b; color: #fff;"
          }
        }

        label input:focus-visible + span::before {
          box-shadow: ${
            type === "radio"
              ? "inset 0 0 0 0 transparent, 0 0 0 3px rgba(161,161,161,0.3)"
              : "0 0 0 3px rgba(161,161,161,0.3)"
          };
        }

        label input:checked:focus-visible + span::before {
          box-shadow: ${
            type === "radio"
              ? "inset 0 0 0 4px #18181b, 0 0 0 3px rgba(161,161,161,0.3)"
              : "0 0 0 3px rgba(161,161,161,0.3)"
          };
        }

        label input:disabled + span {
          opacity: 0.5;
          cursor: not-allowed;
        }

        label input:disabled + span::before {
          opacity: 0.5;
        }

        .radio-wraper {
          display: grid;
          grid-template-columns: repeat(${cols}, 1fr);
          gap: 10px;
        }        

        ${style}
    </style>
    <div class="container">
      <p style="margin:0px;">${label}</p>
      <p style="margin:0;font-size:12px">${note}</p>
      <div style="height:5px"></div>
      <div class="radio-wraper">
      ${data
        .map((item, index) => {
          const val = dataValue[index] || item;
          return /*html*/ `
          <label>
            <input type="${type}" name="${id}" value="${val}" 
            ${value.includes(val) ? "checked" : ""}/>
            <span><div>${item}</div></span>
          </label>
        `;
        })
        .join("")}
      </div>
    </div>    
    `;

    const radioButtons = sr.querySelectorAll(
      "input[type=radio], input[type=checkbox]",
    );
    radioButtons.forEach((radio) => {
      radio.addEventListener("change", (e) => {
        this.internalChange = true;
        const input = /** @type {HTMLInputElement} */ (e.target);

        /** @type {string[]} */
        const values = [];
        const radios = sr.querySelectorAll(`input`);

        radios.forEach((radio) => {
          if (radio.checked) {
            values.push(radio.value);
          }
        });

        this._updateMaxChecked();

        this.setAttribute("value", values.join(";"));
        this.value = values.join(";");
        if (typeof this.onchange === "function") {
          const changeEvent = new CustomEvent("change", {
            detail: { target: input },
            bubbles: true,
            composed: true,
          });

          this.onchange.call(this, changeEvent);
        }
        this.internalChange = false;
      });
    });

    this._updateMaxChecked();
  }
}

customElements.define("cs-radio", CustomRadio);
