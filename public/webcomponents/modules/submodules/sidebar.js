class CustomSidebar extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this.internalChange = false;
    this.boundOutsideClick = this.handleOutsideClick.bind(this);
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

  render() {
    const sr = this.shadowRoot;
    if (!sr) return;

    const id = this.getAttribute("id");
    if (!id) {
      this.innerHTML = `<div>id is required</div>`;
      return;
    }

    const title = this.getAttribute("title") || "";
    const description = this.getAttribute("description") || "";
    const links = (this.getAttribute("links") || "").split(";");
    const urls = (this.getAttribute("urls") || "").split(";");
    const logo = this.getAttribute("logo") || "";
    const show = this.getAttribute("show") || "";

    sr.innerHTML = /*html*/ `
    <style>
      /* Hide sidebar offscreen by default and animate its transform */
      #${id}-sidebar {
        position: fixed; /* Changed from absolute to fixed */
        top: 0;
        right: 0;
        transform: translateX(100%);
        transition: transform 0.3s ease;
        width: 300px;
        box-sizing: border-box;
      }
      /* When the sidebar has the "show" class, slide it in */
      #${id}-sidebar.show {
        transform: translateX(0);
      }
    </style>
    <div class="content" style="background:#37474f; color:#fff;display:flex; justify-content:space-between;align-items:center;padding:0px 10px; position:relative;">
      <div id="${id}-logo" style="padding:5px 0; height:60px; font-size:20px; font-weight:bold;display:flex; gap:10px; align-items:center;">      
      ${
        logo.startsWith("/") || logo.startsWith("http")
          ? `<img src="${logo}" style="height:100%;" />`
          : logo
      }
      <div>${title}</div>
      </div>
      <button style="cursor:pointer;font-size:25px;background:none;border:none;color:#fff;">&#9776;</button>
      <div id="${id}-sidebar" style="background:#37474f; border:solid 3px #607D8B; padding:10px;z-index:999;height:100vh;display:flex;flex-direction:column" class="${show}">
        <button style="cursor:pointer;position:absolute;right:0; top:0; font-size:25px;background:none;border:none;color:#fff;">&#9776;</button>        
        <div style="text-align:center; flex: 0 0 auto;">
          <div style="margin-bottom:10px">
            ${
              logo.startsWith("/") || logo.startsWith("http")
                ? `<img src="${logo}" style="max-height:75px;max-width:100%" />`
                : logo
            }
          </div>
          <div style="font-size:1.5rem; font-weight:bold;">${title}</div>
          <div style="color: #bebebe;">${description}</div>
          <hr style="border-color:#bebebe"/>
        </div>
        <div style="flex: 1 0 auto;text-align:center;overflow:auto; scrollbar-width: thin; scrollbar-color: #607D8B #37474f;">
          <slot></slot>
          <div>
            ${links
              .map(
                (link, index) => `
            <a style="display:block;color:#fff;text-decoration:none;padding-left: 25px; padding-top:7px; padding-bottom:7px; text-align:left;font-weight:bold" href="${urls[index]}">${link}</a>
            `,
              )
              .join("")}
          </div>
        </div>
        <div style="flex: 0 0 auto;text-align:center;color:#ccc;font-size:0.8rem">
          <slot name="footer">&lt;div slot="footer"&gt;&lt;/div&gt;</slot>
        </div>
      </div>
    </div>
    `;

    sr.querySelectorAll("button").forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const sidebar = /** @type {HTMLDivElement} */ (
          sr.querySelector(`#${id}-sidebar`)
        );
        if (sidebar) {
          sidebar.classList.toggle("show");
          if (sidebar.classList.contains("show")) {
            document.addEventListener("click", this.boundOutsideClick);
          } else {
            document.removeEventListener("click", this.boundOutsideClick);
          }
        }
      };
    });
  }

  /**
   *
   * @param {MouseEvent} e
   */
  handleOutsideClick(e) {
    // If the click is outside the custom element, hide the sidebar.
    if (!e.composedPath().includes(this)) {
      const id = this.getAttribute("id");
      const sr = this.shadowRoot;
      if (!sr) return;

      const sidebar = sr.querySelector(`#${id}-sidebar`);
      if (sidebar && sidebar.classList.contains("show")) {
        sidebar.classList.remove("show");
      }
      document.removeEventListener("click", this.boundOutsideClick);
    }
  }
}

customElements.define("cs-sidebar", CustomSidebar);
