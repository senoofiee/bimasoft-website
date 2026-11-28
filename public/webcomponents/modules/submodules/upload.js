import { icons } from "./icons.js";

class CustomUpload2 extends HTMLElement {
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

    if (name === "value") {
      const id = this.getAttribute("id");
      const input = /** @type {HTMLInputElement} */ (
        this.shadowRoot?.getElementById(`${id}-input`)
      );
      const fileInfo = this.shadowRoot?.getElementById(`${id}-file-info`);
      const fileNameEl = this.shadowRoot?.getElementById(`${id}-file-name`);
      const fileSizeEl = this.shadowRoot?.getElementById(`${id}-file-size`);
      const progressBar =
        /** @type {HTMLDivElement | undefined | null} */
        (this.shadowRoot?.querySelector(`#progress>.progress-bar`));

      if (input) {
        this.internalChange = true;
        input.value = newValue;
        this.value = newValue;
        input.setAttribute("value", newValue);

        const changeEvent = new CustomEvent("change", {
          detail: { target: input },
          bubbles: true,
          composed: true,
        });

        if (typeof this.onchange === "function") {
          this.onchange.call(this, changeEvent);
        }
        this.internalChange = false;
      }

      // Update file info display
      if (fileInfo && fileNameEl && fileSizeEl) {
        if (newValue) {
          fileNameEl.textContent = newValue.split("/").pop() || "Uploaded file";
          fileSizeEl.textContent = "";
          fileInfo.classList.add("show");
        } else {
          fileInfo.classList.remove("show");
        }
      }

      this.updateFileIcon(newValue);

      if (progressBar) {
        progressBar.style.width = "0%";
      }
    }
  }

  connectedCallback() {
    this.render();
  }

  /**
   * @param {string} value
   */
  updateFileIcon(value) {
    const sr = this.shadowRoot;
    if (!sr) return;

    const url = value;
    const fileIconEl =
      /** @type {HTMLDivElement} */
      (sr.getElementById(`${this.getAttribute("id")}-file-icon`));

    if (!fileIconEl) return;

    const extension = /** @type {string} */ (
      url.split(".").pop()
    ).toLowerCase();

    if (["jpg", "jpeg", "png", "gif", "webp", "svg"].includes(extension)) {
      fileIconEl.innerHTML =
        `<a href="${url}" target="_blank" rel="noopener noreferrer"><img src="${url}" alt="Preview" /></a>`;
    } else if (["pdf"].includes(extension)) {
      fileIconEl.innerHTML = `<a href="${url}" target="_blank" rel="noopener noreferrer">${icons("pdf")}</a>`;
    } else if (["doc", "docx"].includes(extension)) {
      fileIconEl.innerHTML = `<a href="${url}" target="_blank" rel="noopener noreferrer">${icons("word")}</a>`;
    } else if (["xls", "xlsx"].includes(extension)) {
      fileIconEl.innerHTML = `<a href="${url}" target="_blank" rel="noopener noreferrer">${icons("excel")}</a>`;
    } else {
      fileIconEl.innerHTML = `<a href="${url}" target="_blank" rel="noopener noreferrer">${
        icons(
          "document",
        )
      }</a>`;
    }
  }

  render() {
    const sr = this.shadowRoot;
    const id = this.getAttribute("id");
    const value = this.getAttribute("value") || "";
    const label = this.getAttribute("label") || "";
    const note = this.getAttribute("note") || "";
    const mode = this.getAttribute("mode") || "";
    const limit = parseFloat(this.getAttribute("limit") || "0");

    if (!sr) return;

    if (!id) {
      sr.innerHTML = `<div>id is required</div>`;
      return;
    }

    sr.innerHTML = /*html*/ `
    <style>
        input:-webkit-autofill,
        input:-webkit-autofill:hover,
        input:-webkit-autofill:focus,
        input:-webkit-autofill:active{
            -webkit-background-clip: text !important;
        }

        /* Container for the upload field */
        .form-group {
          position: relative;
          margin-top: 10px;
        }

        /* Dropzone - Tailwind style */
        .dropzone {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          min-height: 160px;
          padding: 20px;
          background-color: #f5f5f5;
          border: 2px dashed #d4d4d4;
          border-radius: 8px;
          cursor: pointer;
          transition: all 0.2s ease;
          text-align: center;
        }

        .dropzone:hover {
          background-color: #e5e5e5;
          border-color: #a3a3a3;
        }

        .dropzone.dragover {
          background-color: #e0e7ff;
          border-color: #3b82f6;
          border-style: solid;
        }

        .dropzone-icon {
          width: 48px;
          height: 48px;
          margin-bottom: 16px;
          color: #737373;
        }

        .dropzone-title {
          font-size: 14px;
          color: #404040;
          margin-bottom: 8px;
        }

        .dropzone-note {
          font-size: 12px;
          color: #737373;
          margin-bottom: 16px;
        }

        .dropzone-note strong {
          font-weight: 600;
          color: #404040;
        }

        /* Browse button inside dropzone */
        .browse-btn {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 8px 12px;
          background-color: #3b82f6;
          color: #ffffff;
          font-size: 13px;
          font-weight: 500;
          border: 1px solid transparent;
          border-radius: 6px;
          cursor: pointer;
          transition: all 0.2s ease;
          box-shadow: 0 1px 2px 0 rgba(0, 0, 0, 0.05);
        }

        .browse-btn:hover {
          background-color: #2563eb;
          box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06);
        }

        .browse-btn:active {
          background-color: #1d4ed8;
          transform: scale(0.98);
        }

        .browse-btn .browse-icon {
          width: 16px;
          height: 16px;
        }

        .browse-btn .browse-icon svg {
          width: 100%;
          height: 100%;
        }

        /* Dark mode */
        .form-group.dark .dropzone {
          background-color: #374151;
          border-color: #4b5563;
        }

        .form-group.dark .dropzone:hover {
          background-color: #4b5563;
          border-color: #6b7280;
        }

        .form-group.dark .dropzone.dragover {
          background-color: #1e3a5f;
          border-color: #60a5fa;
        }

        .form-group.dark .dropzone-icon {
          color: #9ca3af;
        }

        .form-group.dark .dropzone-title {
          color: #e5e5e5;
        }

        .form-group.dark .dropzone-note {
          color: #a3a3a3;
        }

        .form-group.dark .dropzone-note strong {
          color: #e5e5e5;
        }

        .form-group.dark .browse-btn {
          background-color: #4b5563;
        }

        .form-group.dark .browse-btn:hover {
          background-color: #6b7280;
        }

        .form-group.dark .browse-btn:active {
          background-color: #374151;
        }

        /* File info display */
        .file-info {
          margin-top: 16px;
          padding: 16px;
          background-color: #f9fafb;
          border: 1px solid #e5e7eb;
          border-radius: 8px;
          display: none;
        }

        .file-info.show {
          display: flex;
          align-items: center;
          gap: 12px;
        }

        .file-info .file-icon {
          flex-shrink: 0;
          width: 40px;
          height: 40px;
          color: #6b7280;
          display: flex;
          align-items: center;
          justify-content: center;
        }

        .file-info .file-icon a {
          width: 100%;
          height: 100%;
        }

        .file-info .file-icon img {
          max-width: 100%;
          max-height: 100%;
          border-radius: 4px;
          object-fit: cover;
          cursor: pointer;
        }

        .file-info .file-icon svg {
          cursor: pointer;
        }

        .file-info .file-details {
          flex: 1;
          min-width: 0;
          overflow: hidden;
        }

        .file-info .file-name {
          font-size: 14px;
          font-weight: 500;
          color: #111827;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          cursor: pointer;
        }

        .file-info .file-name:hover {
          text-decoration: underline;
        }

        .file-info .file-size {
          font-size: 12px;
          color: #6b7280;
          margin-top: 4px;
        }

        .file-info .file-actions {
          display: flex;
          gap: 8px;
        }

        .file-info .file-action-btn {
          padding: 8px 12px;
          font-size: 12px;
          font-weight: 500;
          border-radius: 6px;
          cursor: pointer;
          transition: all 0.2s ease;
          border: 1px solid #e5e7eb;
          background-color: #ffffff;
          color: #374151;
        }

        .file-info .file-action-btn:hover {
          background-color: #f3f4f6;
          border-color: #d1d5db;
        }

        .file-info .file-action-btn.remove {
          color: #dc2626;
          border-color: #fecaca;
        }

        .file-info .file-action-btn.remove:hover {
          background-color: #fef2f2;
        }

        .form-group.dark .file-info {
          background-color: #374151;
          border-color: #4b5563;
        }

        .form-group.dark .file-info .file-name {
          color: #f9fafb;
        }

        .form-group.dark .file-info .file-size {
          color: #9ca3af;
        }

        .form-group.dark .file-info .file-action-btn {
          background-color: #4b5563;
          border-color: #6b7280;
          color: #f9fafb;
        }

        .form-group.dark .file-info .file-action-btn:hover {
          background-color: #6b7280;
        }

        .form-group.dark .file-info .file-action-btn.remove {
          border-color: #991b1b;
        }

        .form-group.dark .file-info .file-action-btn.remove:hover {
          background-color: #7f1d1d;
        }

        /* Hidden file input */
        .d-none {
          display: none;
        }

        /* Progress bar - Tailwind style */
        .progress-container {
          width: 100%;
          background-color: #e5e7eb;
          border-radius: 9999px;
          overflow: hidden;
          margin-top: 16px;
          height: 8px;
        }

        .progress-bar {
          height: 100%;
          background: linear-gradient(90deg, #3b82f6 0%, #2563eb 100%);
          border-radius: 9999px;
          width: 0;
          transition: width 0.3s ease;
        }

        /* Notes */
        .notes {
          margin-top: 8px;
          font-size: 12px;
          color: #6b7280;
        }

        .form-group.dark .notes {
          color: #9ca3af;
        }

        .label {
          font-size: 0.9rem;
          margin-bottom: 0.5rem;
          display: block;
        }
      </style>
      <div class="form-group ${mode}" id="${id}-form-group" style="width:100%">
        ${label ? `<label class="label" for="${id}">${label}</label>` : ""}
        <!-- Dropzone -->
        <div class="dropzone" id="${id}-dropzone">
          <div class="dropzone-icon">${icons("upload")}</div>
          <p class="dropzone-title">Click the button below to upload</p>
          <p class="dropzone-note">Max. File Size: <strong>${limit > 0 ? limit + "MB" : "Unlimited"}</strong></p>
          <button type="button" id="${id}-browse-btn" class="browse-btn">
            <span class="browse-icon">${icons("zoomin")}</span>
            Browse file
          </button>
        </div>
        
        <!-- File Info Display -->
        <div id="${id}-file-info" class="file-info">
          <div class="file-icon" id="${id}-file-icon">${icons("document")}</div>
          <div class="file-details">
            <a class="file-name" id="${id}-file-name" target="_blank" rel="noopener noreferrer"></a>
            <div class="file-size" id="${id}-file-size"></div>
          </div>
          <div class="file-actions">
            <button type="button" class="file-action-btn remove" id="${id}-remove-btn">Remove</button>
          </div>
        </div>

        <!-- Notes -->
        <p class="notes">${note}</p>

        <!-- Progress Bar -->
        <div id="progress" class="progress-container">
          <div class="progress-bar" style="width: 0%;"></div>
        </div>
      </div>

      <!-- Hidden File Input -->
      <div class="d-none">
        <input type="file" accept="image/*,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" id="${id}-filepicker" />
        <input type="hidden" id="${id}-input" name="${id}" value="${value}" />
      </div>
    `;

    if (value) {
      this.updateFileIcon(value);
    }

    const input = /** @type {HTMLInputElement} */ (
      sr.getElementById(`${id}-input`)
    );
    if (!input) return;

    const formGroup =
      /** @type {HTMLElement} */
      (sr.getElementById(`${id}-form-group`));
    const fileInfo = sr.getElementById(`${id}-file-info`);
    const fileNameEl =
      /** @type {HTMLAnchorElement} */
      (sr.getElementById(`${id}-file-name`));
    const fileSizeEl = sr.getElementById(`${id}-file-size`);
    const removeBtn = sr.getElementById(`${id}-remove-btn`);
    const progressBar =
      /** @type {HTMLDivElement} */
      (sr.querySelector(".progress-bar"));
    const dropzone = sr.getElementById(`${id}-dropzone`);
    const browseBtn =
      /** @type {HTMLButtonElement} */
      (sr.getElementById(`${id}-browse-btn`));

    /**
     * Format file size to human-readable format
     * @param {number} bytes - File size in bytes
     */
    const formatFileSize = (bytes) => {
      if (bytes === 0) return "0 Bytes";
      const k = 1024;
      const sizes = ["Bytes", "KB", "MB", "GB"];
      const i = Math.floor(Math.log(bytes) / Math.log(k));
      return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + " " + sizes[i];
    };

    /**
     * Show file info display
     * @param {string} name - File name
     * @param {number} size - File size in bytes
     */
    const showFileInfo = (name, size) => {
      if (!fileNameEl || !fileSizeEl || !fileInfo) return;
      fileNameEl.textContent = name;
      fileSizeEl.textContent = this.formatFileSize(size);
      if (fileNameEl.tagName === "A") {
        fileNameEl.href = input.value;
      }
      fileInfo.classList.add("show");
    };

    /**
     * Hide file info display
     */
    const hideFileInfo = () => {
      if (!fileInfo) return;
      fileInfo.classList.remove("show");
    };

    /**
     * Reset the upload state
     */
    const resetUpload = () => {
      hideFileInfo();
      if (!progressBar) return;
      progressBar.style.width = "0%";
      input.value = "";
      this.setAttribute("value", "");
      this.value = "";
      filepicker.value = "";
      // Reset file icon to default document icon
      const fileIconElem = sr.getElementById(`${id}-file-icon`);
      if (fileIconElem) {
        fileIconElem.innerHTML = `${icons("document")}`;
      }
    };

    /**
     * Handle file selection and upload
     * @param {File} file - The selected file
     */
    const handleFile = async (file) => {
      if (!file) {
        console.error("No file provided");
        return;
      }

      const ext = file.name.split(".").pop();
      const fileSizeInMB = file.size / (1024 * 1024);
      const folder = this.getAttribute("folder") || "default";
      const filename = `${folder}/${id}-${Date.now()}.${ext}`;

      // Check if file size exceeds the limit
      if (limit > 0 && fileSizeInMB > limit) {
        resetUpload();
        alert(`File size exceeds the limit of ${limit} MB`);
        return;
      }

      // Show file info with loading state
      showFileInfo(file.name, file.size);

      if (!fileNameEl) return;
      fileNameEl.textContent = "Uploading...";

      let width = 0;

      /**
       * Update the progress bar.
       *
       * @param {number} filesizeInMB - The file size in MB.
       */
      const updateProgress = (filesizeInMB) => {
        const server = this.getAttribute("server") || `${window.location.origin}/`;
        let increment = (100 / filesizeInMB) * 0.05;
        if (server.includes("drive.next.app.web.id")) {
          increment = (100 / filesizeInMB) * 0.009;
        }

        if (width >= 80) {
          clearInterval(interval);
        } else {
          width += increment;
          progressBar.style.width = width + "%";
        }
      };

      // Set the interval to update every 500ms.
      const interval = setInterval(() => {
        updateProgress(fileSizeInMB);
      }, 500);

      const url = await this.uploadBlob(file, filename, server);

      width = 100;
      progressBar.style.width = "100%";

      this.updateFileIcon(url);

      this.internalChange = true;

      input.value = url;
      this.setAttribute("value", url);
      this.value = url;

      // Update file info with final URL
      showFileInfo(file.name, file.size);

      const changeEvent = new CustomEvent("change", {
        detail: { target: input },
        bubbles: true,
        composed: true,
      });

      if (typeof this.onchange === "function") {
        this.onchange.call(this, changeEvent);
      }

      // Fire onupload callback with detailed file info
      if (typeof this.onupload === "function") {
        /** @type {string} */
        const fileExtension = (file.name.split(".").pop() || "").toLowerCase();
        this.onupload({
          link: url,
          fileName: file.name,
          fileType: file.type,
          extension: fileExtension,
          size: file.size,
          sizeFormatted: this.formatFileSize(file.size),
        });
      }

      this.internalChange = false;
    };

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

    const filepicker =
      /** @type {HTMLInputElement} */
      (sr.getElementById(`${id}-filepicker`));

    const server = this.getAttribute("server") || `${window.location.origin}/`;
    if (!filepicker) {
      console.error("File picker not found");
      return;
    }

    // Handle file picker change
    filepicker.onchange = async () => {
      const files = filepicker.files;
      if (!files || !files[0]) {
        console.error("No files selected");
        return;
      }
      await handleFile(files[0]);
    };

    // Browse button click - trigger file picker
    if (browseBtn) {
      browseBtn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        filepicker.click();
      };
    }

    // Dropzone click - trigger file picker
    if (dropzone) {
      dropzone.onclick = (e) => {
        const target = /** @type {Node | null} */ (e.target);
        // Don't trigger if clicking on the browse button (already handled)
        if (e.target === browseBtn || browseBtn.contains(target)) {
          return;
        }
        filepicker.click();
      };

      // Drag and drop handlers
      dropzone.addEventListener("dragover", (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropzone.classList.add("dragover");
      });

      dropzone.addEventListener("dragleave", (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropzone.classList.remove("dragover");
      });

      dropzone.addEventListener("drop", (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropzone.classList.remove("dragover");

        const dataTransfer = e.dataTransfer;
        if (!dataTransfer) return;

        const files = dataTransfer.files;
        if (files && files[0]) {
          // Set the file to the filepicker input
          filepicker.files = files;
          handleFile(files[0]);
        }
      });
    }

    // Remove button handler
    if (removeBtn) {
      removeBtn.onclick = () => {
        resetUpload();

        const changeEvent = new CustomEvent("change", {
          detail: { target: input },
          bubbles: true,
          composed: true,
        });

        if (typeof this.onchange === "function") {
          this.onchange.call(this, changeEvent);
        }
      };
    }

    // If there's an initial value, show file info and preview
    if (value) {
      showFileInfo("File uploaded", 0);
      fileNameEl.textContent = value.split("/").pop() || "Uploaded file";
      // Show the image/file preview
      this.updateFileIcon(value);
      // Fetch file size for initial value
      this.fetchFileSize(value);
      // Set href on filename link
      if (fileNameEl && fileNameEl.tagName === "A") {
        fileNameEl.href = value;
      }
    }

    // Sync dark mode with body class
    const syncDarkMode = () => {
      const isDark = document.body.classList.contains("dark");
      if (isDark) {
        formGroup.classList.add("dark");
      } else {
        formGroup.classList.remove("dark");
      }
    };

    // Initial sync
    syncDarkMode();

    // Watch for dark mode changes
    const observer = new MutationObserver(syncDarkMode);
    observer.observe(document.body, {
      attributes: true,
      attributeFilter: ["class"],
    });

    // Cleanup observer on disconnect
    this._cleanupObserver = () => observer.disconnect();
  }

  disconnectedCallback() {
    if (this._cleanupObserver) {
      this._cleanupObserver();
    }
  }

  /**
   * Fetch file size for initial value and update display
   * @param {string} url - The file URL
   */
  async fetchFileSize(url) {
    const sr = this.shadowRoot;
    if (!sr) return;

    const id = this.getAttribute("id");
    const fileSizeEl = sr.getElementById(`${id}-file-size`);
    const fileNameEl =
      /** @type {HTMLAnchorElement} */
      (sr.getElementById(`${id}-file-name`));

    if (!fileSizeEl) return;

    try {
      const response = await fetch(url, { method: "HEAD" });
      if (response.ok) {
        const contentLength = response.headers.get("content-length");
        if (contentLength) {
          const size = parseInt(contentLength, 10);
          fileSizeEl.textContent = this.formatFileSize(size);
        } else {
          fileSizeEl.textContent = "";
        }
      } else {
        fileSizeEl.textContent = "";
      }
    } catch (error) {
      console.error("Error fetching file size:", error);
      fileSizeEl.textContent = "";
    }

    // Update filename to be clickable
    if (fileNameEl && fileNameEl.tagName === "A") {
      fileNameEl.href = url;
      fileNameEl.textContent = url.split("/").pop() || "Uploaded file";
    }
  }

  /**
   * Format file size to human-readable format
   * @param {number} bytes - File size in bytes
   */
  formatFileSize(bytes) {
    if (bytes === 0) return "0 Bytes";
    const k = 1024;
    const sizes = ["Bytes", "KB", "MB", "GB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + " " + sizes[i];
  }

  /**
   * @param {*} blob
   * @param {string} filename
   * @param {string} server
   * @return {Promise<string>}
   */
  async uploadBlob(blob, filename, server) {
    // console.log(server);
    return new Promise((resolve, reject) => {
      fetch(`${server}api/files/?filekey=${filename}`, {
        headers: {
          "Content-Type": "application/octet-stream",
          Accept: "application/json",
        },
        method: "POST",
        body: blob,
      })
        .then(async (res) => {
          try {
            const s = await res.json();
            // console.log(s);
            let url = s?.url;
            if (url) {
              // handle cdn

              /** @type {string} */
              if (
                url.startsWith(
                  "https://s3.ap-southeast-1.onidel.cloud/cdn.bimasoft.web.id/",
                )
              ) {
                url = url.replace(
                  "https://s3.ap-southeast-1.onidel.cloud/cdn.bimasoft.web.id/",
                  "https://cdn.bimasoft.web.id/",
                );
              }
              // console.log(url);
              resolve(url);
              return;
            }
          } catch (error) {
            console.error("Error parsing response:", error);
          }
          resolve(`${server}api/files/uploads/${filename}`);
        })
        .catch((err) => {
          console.log(err);
          reject(err);
        });
    });
  }
}

customElements.define("cs-upload", CustomUpload2);
