import { w } from "./fn.js";

// @ts-ignore
try {
  await import("https://cdn.jsdelivr.net/npm/hugerte@1.0.4/hugerte.min.js");
  hugerte.baseURL = "https://cdn.jsdelivr.net/npm/hugerte@1.0.4";
  hugerte.documentBaseURL = "https://cdn.jsdelivr.net/npm/hugerte@1.0.4";
  hugerte.baseURI.source = "https://cdn.jsdelivr.net/npm/hugerte@1.0.4";
} catch {
  // Optional editor script may be unavailable offline
}

class CustomRTF extends HTMLElement {
  constructor() {
    super();
    this.internalChange = false;
    this.editorReady = false;
    this.attachShadow({ mode: "open" });
  }

  static get observedAttributes() {
    return ["value"];
  }

  /**
   *
   * @param {string} name
   * @param {string} oldValue
   * @param {string} newValue
   */
  attributeChangedCallback(name, oldValue, newValue) {
    const id = this.getAttribute("id");
    const sr = this.shadowRoot;
    if (!sr) return;

    if (oldValue === newValue || this.internalChange) return;

    if (name === "value") {
      const editor = w[`editor_${id}`];
      if (!editor) return;
      editor.setContent(newValue);
      const node = sr.getElementById(`${id}-input`);
      if (node) {
        node.innerHTML = newValue;
      }
      if (typeof this.onchange === "function") {
        const changeEvent = new CustomEvent("change", {
          detail: { target: editor },
          bubbles: true,
          composed: true,
        });
        this.onchange.call(this, changeEvent);
      }
    }
  }

  connectedCallback() {
    this.render();
  }

  disconnectedCallback() {
    this.remove();
  }

  /**
   *
   * @param {*} blob
   * @param {string} filename
   * @param {string} server
   * @return {Promise<string>}
   */
  async uploadBlob(blob, filename, server) {
    const s = await (
      await fetch(`${server}api/files/?filekey=rtf/${filename}`, {
        headers: {
          "Content-Type": "application/octet-stream",
          Accept: "application/json",
        },
        method: "POST",
        body: blob,
      })
    ).json();

    if (server.includes("s3.next.app.web.id") && s.file) {
      return `https://cdn.bimasoft.web.id/${s.file}`;
    } else if (s.url) {
      return s.url;
    } else {
      return `${server}api/files/uploads/${filename}`;
    }
  }

  render() {
    const sr = this.shadowRoot;
    if (!sr) return;

    let id = this.getAttribute("id");
    const value = this.getAttribute("value") || "";
    const rows = parseInt(this.getAttribute("rows") || "10");
    const label = this.getAttribute("label") || "";
    const placeholder = this.getAttribute("placeholder") || "";
    const note = this.getAttribute("note") || "";
    const toolbar =
      this.getAttribute("toolbar") ||
      "blocks | bold italic backcolor | alignleft aligncenter alignright alignjustify | bullist numlist | table | image";
    const server =
      this.getAttribute("server") || `${window.location.origin}/`;
    const mode = this.getAttribute("mode") || "";

    if (!id) {
      const randomID = Math.random().toString(36).substring(2, 15);
      id = `${randomID}-${Date.now()}`;
      this.setAttribute("id", id);
    }

    const node = document.createElement("textarea");
    node.id = `${id}-input`;
    node.name = id;
    node.innerHTML = value;
    node.placeholder = placeholder;
    node.style = "width:100%; height:150px;";

    const labeldiv = document.createElement("div");
    labeldiv.innerHTML = `<label for="${id}-input">${label}</label>`;
    if (mode === "dark") {
      labeldiv.style.color = "#fff";
    }
    labeldiv.style.marginLeft = "5px";
    labeldiv.style.marginBottom = "5px";

    const notediv = document.createElement("div");
    notediv.innerHTML = note;
    notediv.style.fontSize = "12px";
    notediv.style.marginLeft = "5px";

    const margindiv = document.createElement("div");
    margindiv.style.height = "20px";

    sr.appendChild(labeldiv);
    sr.appendChild(node);
    sr.appendChild(notediv);
    sr.appendChild(margindiv);

    w.hugerte.init({
      menubar: false,
      statusbar: false,
      target: node,
      height: 150 + 20 * rows,
      plugins:
        "advlist autolink lists link image charmap preview anchor searchreplace visualblocks code fullscreen insertdatetime media table code help wordcount",
      toolbar,
      content_style: `
          .options {
            width : 50px;
            height : 22px;
            border : solid 2px #000;
          }
          span.option {
            color : #000 !important;
          }
          span.option:after {
            content : attr(data-nomor-asli);
          }
        `,
      images_upload_handler:
        /**
         *
         * @param {{ filename: () => any; blob: () => any; }}   blobInfo
         * @returns
         */
        async (blobInfo) => {
          // generate filekey
          const filekey = `${new Date().getTime().toString()}-${Math.random()
            .toString(36)
            .substring(7)}-${blobInfo.filename()}`;

          const url = await this.uploadBlob(blobInfo.blob(), filekey, server);
          return url;
        },

      /**
       *
       * @param {*} editor
       */
      setup: (editor) => {
        /** @type {*} */ (w)[`editor_${id}`] = editor;
        editor.on("change", () => {
          this.internalChange = true;
          const content = editor.getContent();
          node.innerHTML = content;

          this.setAttribute("value", content);
          if (typeof this.onchange === "function") {
            const changeEvent = new CustomEvent("change", {
              detail: { target: editor },
              bubbles: true,
              composed: true,
            });

            this.onchange.call(this, changeEvent);
          }

          this.internalChange = false;
        });

        editor.on("init", () => {
          this.editorReady = true;
          this.dispatchEvent(
            new CustomEvent("ready", {
              detail: { editor, id },
            }),
          );
        });
      },
    });
  }

  /**
   * Removes the TinyMCE editor instance and cleans up the DOM elements.
   */
  remove() {
    const id = this.getAttribute("id");
    if (!id) return;

    // Remove the TinyMCE editor instance
    const editor = /** @type {*} */ (w)[`editor_${id}`];
    if (editor) {
      editor.remove();
      delete (/** @type {*} */ (w)[`editor_${id}`]);
    }

    // Reset state
    this.editorReady = false;

    // Remove the component's shadow DOM content
    const sr = this.shadowRoot;
    if (sr) {
      sr.innerHTML = "";
    }
  }
}

customElements.define("cs-rtf", CustomRTF);
