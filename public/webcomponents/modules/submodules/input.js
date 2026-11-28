import { icons } from "./icons.js";
import { renderSecureInput } from "./secure-input.js";

class CustomInput2 extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this.internalChange = false;
  }

  static get observedAttributes() {
    return ["value"];
  }

  /**
   * @param {string} name
   * @param {string} oldValue
   * @param {string} newValue
   */
  attributeChangedCallback(name, oldValue, newValue) {
    if (oldValue === newValue || this.internalChange) return;

    if (name === "value" && this._secure) {
      this._secureSetValue?.(newValue);
      return;
    }

    if (name === "value") {
      const input = this.shadowRoot?.querySelector(`input`);
      if (input) {
        this.internalChange = true;
        input.value = newValue;
        this.value = newValue;
        input.setAttribute("value", newValue);
        if (typeof this.onchange === "function") {
          const changeEvent = new CustomEvent("change", {
            detail: { target: input },
            bubbles: true,
            composed: true,
          });

          this.onchange.call(this, changeEvent);
        }
        this.internalChange = false;
      }
    }
  }

  connectedCallback() {
    this.render();
  }

  /**
   *
   * @param {string} s
   * @returns {string}
   */
  chooseStyle(s) {
    const styles = {
      mui: () => {
        const s = {
          innerHTML: "",
        };
        s.innerHTML = `
          <style>
            input:-webkit-autofill,
            input:-webkit-autofill:hover,
            input:-webkit-autofill:focus,
            input:-webkit-autofill:active{
                -webkit-background-clip: text !important;
            }

            .form-group {
              margin-bottom: 10px;
            }

            /* Style the input field */
            .form-group input {
              color:inherit;
              width:100%;
              padding:10px 0px;
              padding-left: 3px;
              padding-bottom: 5px;
              font-size: inherit;
              border: 1px solid #ccc;
              outline: none;
              font-family: inherit;
              box-sizing: border-box;
              border-radius: 0px;
              border:none;
              border-bottom: 1px solid #ccc;
            }
            .form-group input {
              background: inherit;
            }

            /* Style the label */
            .form-group label {
              position: absolute;
              top: 9px;
              left: 3px;
              color: color-mix(in srgb, currentcolor 40%, white 5%);
              font-size: inherit;
              pointer-events: none;
              transition: 0.2s ease all;
              padding: 0 0px; /* Add horizontal padding */
            }

            /* When the input is focused or not empty */
            .form-group input:-webkit-autofill ~ label,
            .form-group input:focus + label,
            .form-group input:not(:placeholder-shown) + label,
            .form-group input[value]:not([value=""]) + label {
              top: -10px;
              left: 3px;
              font-size: 12px;
              color: inherit;
              padding: 0 0px;
            }

            .form-group.dark label {
              color: #cbcbcb;
            }
            
            .form-group.dark input:-webkit-autofill ~ label,
            .form-group.dark input:focus + label,
            .form-group.dark input:not(:placeholder-shown) + label,
            .form-group.dark input[value]:not([value=""]) + label {
              color: #fff;
            }

            .form-group.dark input {
              color : #fff;
            }
          </style>`;

        return s.innerHTML;
      },
      tailwind: () => {
        const s = {
          innerHTML: "",
        };

        s.innerHTML = `
          <style>
            :host {
              --radius: .625rem;
              --spacing: .25rem;

              --foreground: #0a0a0a;
              --border: #e5e5e5;
              --input: #e5e5e5;
              --ring: #a1a1a1;
              --card-foreground: #0a0a0a;

              --text-base: 1rem;
              --text-base-line-height: 1.5;

              display: inline-block;
              width: 100%;
            }

            input {
              box-sizing: border-box;

              width: 100%;
              min-width: 0;
              height: calc(var(--spacing) * 9);

              padding-inline: calc(var(--spacing) * 3);
              padding-block: calc(var(--spacing) * 1);

              font-size: var(--text-base);
              line-height: var(--text-base-line-height);
              color:inherit;

              background: transparent;

              border: 1px solid var(--input);
              border-radius: calc(var(--radius) - 2px);

              box-shadow: 0 1px 2px 0 #0000000d;

              outline: none;

              transition-property: color, box-shadow;
              transition-duration: .15s;
              transition-timing-function: cubic-bezier(.4,0,.2,1);
            }

            label {
              font-size: .9rem;
            }

            input:focus-visible {
              box-shadow: 0 0 0 3px color-mix(in oklab, var(--ring) 40%, transparent);
            }

            input::placeholder {
              color: #9ca3af;
            }
          </style>`;

        return s.innerHTML;
      },
    };

    switch (s) {
      case "mui":
        return styles.mui();

      case "tailwind":
        return styles.tailwind();

      default:
        return "";
    }
  }

  render() {
    const sr = this.shadowRoot;
    const id = this.getAttribute("id");
    const value = this.getAttribute("value") || "";
    const label = this.getAttribute("label") || "";
    const icon = this.getAttribute("icon") || "";
    const type = this.getAttribute("type") || "text";
    const note = this.getAttribute("note") || "";
    const mode = this.getAttribute("mode") || "";
    const readonly =
      /** @type {string | Boolean} */
      (this.getAttribute("readonly") || "false");
    const placeholder = this.getAttribute("placeholder") || "";
    const min = this.getAttribute("min") || "";
    const max = this.getAttribute("max") || "";
    const style = this.getAttribute("theme") || "mui";
    const s = { innerHTML: "" };

    if (!sr) return;

    if (!id) {
      sr.innerHTML = `<div>id is required</div>`;
      return;
    }

    if (this.getAttribute("secure") === "true") {
      this._secure = true;
      renderSecureInput(this, {
        id,
        value,
        label,
        note,
        mode,
        placeholder,
        readonly: readonly === "true" || readonly === true,
        theme: style,
        maxlength: parseInt(this.getAttribute("maxlength") || "0", 10) || 0,
      });
      return;
    }
    this._secure = false;

    sr.innerHTML = "";
    sr.innerHTML += this.chooseStyle(style);

    const basePaddingTop = 12;
    let iconPaddingTop =
      style === "tailwind" ? basePaddingTop + -4 : basePaddingTop;

    iconPaddingTop = iconPaddingTop + (label && style === "tailwind" ? 33 : 0);

    const iconPaddingRight = style === "tailwind" ? 8 : 0;

    s.innerHTML = /*html*/ `
      <style>
        /* Container for the input and label */
        .form-group {
          position: relative;
          margin-top: 10px;
        }

        /* Style for the SVG icon */
        .form-group .input-icon {
          position: absolute;
          top: ${iconPaddingTop}px;
          right: ${iconPaddingRight}px;
          width: 20px;
          height: 20px;
          pointer-events: none; /* Ensure icon doesn't block input interaction */
        }

        .form-group.dark .input-icon {
          filter: invert(1);
        }
      </style>
      <div class="form-group ${mode}" style="width:100%">
        ${style === "tailwind" ? `<label for="${id}-input" style="margin-bottom:10px;display:block">${label}</label>` : ""}
        <input autocomplete="off" type="${type}" id="${id}-input" name="${id}" value="${value}" placeholder="${placeholder}" ${min ? `min="${min}"` : ""} ${max ? `max="${max}"` : ""} ${
          readonly === "true" || readonly === true ? "readonly" : ""
        }>
        ${style === "mui" ? `<label for="${id}-input">${label}</label>` : ``}
        
        <!-- SVG Icon with no fill -->
         ${
           icon
             ? `<div class="input-icon">${icons(icon)}</div>`
             : `<div class="input-icon"><slot name="icon"></slot></div>`
         }
         
         <p class="notes" style="margin:0 0 0 2px; font-size:12px">${note}</p>
      </div>
    `;

    sr.innerHTML += s.innerHTML;

    const input = sr.querySelector("input");
    if (input) {
      if (type === "number") {
        input.oninput = () => {
          let targetValue = parseFloat(input.value) || 0;
          const minVal = parseFloat(min);
          const maxVal = parseFloat(max);
          if (!isNaN(minVal)) targetValue = Math.max(minVal, targetValue);
          if (!isNaN(maxVal)) targetValue = Math.min(maxVal, targetValue);
          this.setAttribute("value", targetValue.toString());
          input.setAttribute("value", targetValue.toString());
          this.value = targetValue.toString();
          input.value = targetValue.toString();
        };
      }

      input.onchange = (e) => {
        this.internalChange = true;
        const targetValue =
          /** @type {HTMLInputElement} */
          (e.target).value || "";

        this.setAttribute("value", targetValue);
        input.setAttribute("value", targetValue);
        this.value = targetValue;

        if (typeof this.onchange === "function") {
          this.onchange.call(this, e);
        }
        this.internalChange = false;
      };
    }
  }
}

customElements.define("cs-input", CustomInput2);
