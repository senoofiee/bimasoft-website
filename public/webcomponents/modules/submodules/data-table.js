/**
 * @typedef {"text" | "number" | "password" | "date" | "time" | "timestamp" | "select" | "radio" | "checkbox" | "upload" | "gdrive" | "rtf" | "grid"} DataTableFieldType
 */

/**
 * @typedef {"normal" | "regex"} DataTableFilterMode
 */

/**
 * @typedef {Object} DataTableColumn
 * @property {string} key
 * @property {string} title
 * @property {DataTableFieldType} [type]
 * @property {string | string[]} [data]
 * @property {string | string[]} [dataValue]
 * @property {(value: any, row: Record<string, any>, rowIndex: number, column: DataTableColumn) => string} [renderer]
 * @property {boolean} [isHTML]
 * @property {boolean} [readonly]
 * @property {string} [placeholder]
 * @property {string} [note]
 * @property {boolean} [hidden]
 * @property {boolean} [hideColumn]
 * @property {string} [gridHeaders]
 * @property {string} [gridTypes]
 * @property {number | string} [cols]
 */

class CustomDataTable extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._skipNextAttrChange = new Set();

    /** @type {DataTableColumn[]} */
    this._columns = [];
    /** @type {Array<Record<string, any>>} */
    this._data = [];
    /** @type {Array<Record<string, any>>} */
    this._filteredData = [];
    /** @type {number} */
    this._page = 1;
    /** @type {number} */
    this._pageSize = 10;
    /** @type {number[]} */
    this._pageSizeOptions = [5, 10, 20, 50];
    /** @type {string} */
    this._filterText = "";
    /** @type {DataTableFilterMode | null} */
    this._legacyFilterMode = null;
    /** @type {string} */
    this._filterRegexError = "";
    /** @type {boolean} */
    this._enableDownload = false;
    /** @type {boolean} */
    this._enableImport = false;
    /** @type {"excel" | "clipboard"} */
    this._importMethod = "excel";
    /** @type {string} */
    this._sortKey = "";
    /** @type {"asc" | "desc" | ""} */
    this._sortDir = "";

    /** @type {null | ((payload: Record<string, any>) => any)} */
    this._onAdd = null;
    /** @type {null | ((payload: Record<string, any>, row: Record<string, any>, rowIndex: number) => any)} */
    this._onEdit = null;
    /** @type {null | ((row: Record<string, any>, rowIndex: number) => any)} */
    this._onDelete = null;
    /** @type {null | (() => any)} */
    this._onStartImport = null;
    /** @type {null | ((result: {successCount: number, skippedCount: number}) => any)} */
    this._onEndImport = null;
    /** @type {null | ((rows: Array<{row: Record<string, any>, rowIndex: number}>) => any)} */
    this._onStartDelete = null;
    /** @type {null | ((deleted: Array<{row: Record<string, any>, rowIndex: number}>) => any)} */
    this._onEndDelete = null;

    /**
     * Custom per-row action buttons appended after the native Edit/Delete actions.
     * Each entry: { label, icon?, iconColor?, color?, onClick, hidden? }
     * Can also be a function (row, rowIndex) => ActionDef[]
     * @type {null | Array<{label:string,icon?:string,iconColor?:string,color?:string,onClick:(row:Record<string,any>,rowIndex:number)=>any,hidden?:(row:Record<string,any>,rowIndex:number)=>boolean}> | ((row:Record<string,any>,rowIndex:number)=>Array<{label:string,icon?:string,iconColor?:string,color?:string,onClick:(row:Record<string,any>,rowIndex:number)=>any,hidden?:(row:Record<string,any>,rowIndex:number)=>boolean}>)}
     */
    this._customActions = null;

    /** @type {Set<string>} */
    this._selectedRowKeys = new Set();

    this._activeEditorIndex = -1;
    this._draggedIndex = -1;
    this._rowActionMode = "add";
    this._formIdPrefix = `cs-dt-${Math.random().toString(36).slice(2, 9)}`;

    /** @type {{title: string, message: string, actionLabel: string, onConfirm: null | (() => Promise<void> | void)}} */
    this._confirmDialog = {
      title: "Confirm Action",
      message: "Are you sure?",
      actionLabel: "Confirm",
      onConfirm: null,
    };

    /** @type {null | File} */
    this._importFile = null;
    /** @type {string} */
    this._importStatus = "";
    /** @type {Promise<any> | null} */
    this._xlsxModulePromise = null;
    /** @type {number} */
    this._draggedIndex = -1;
  }

  static get observedAttributes() {
    return [
      "columns",
      "data",
      "page-size",
      "page-size-options",
      "title",
      "download",
      "import",
      "import-method",
      "filter-mode",
      "sortable",
      "sortable-col-id",
      "folder",
    ];
  }

  /**
   * @param {string} name
   * @param {string | null} oldValue
   * @param {string | null} newValue
   */
  attributeChangedCallback(name, oldValue, newValue) {
    if (oldValue === newValue) return;
    if (this._skipNextAttrChange.has(name)) {
      this._skipNextAttrChange.delete(name);
      return;
    }

    if (name === "columns") {
      this._columns = this._parseJsonArray(newValue);
      this._clearSortIfStale();
      this._applyFilterAndRender();
      return;
    }

    if (name === "data") {
      this._data = this._parseJsonArray(newValue);
      this._applyFilterAndRender();
      return;
    }

    if (name === "page-size") {
      const n = Number(newValue);
      if (Number.isFinite(n) && n > 0) {
        this._pageSize = n;
        this._page = 1;
      }
      this._applyFilterAndRender();
      return;
    }

    if (name === "page-size-options") {
      this._pageSizeOptions = this._parseNumberList(newValue);
      if (!this._pageSizeOptions.includes(this._pageSize)) {
        this._pageSize = this._pageSizeOptions[0] || 10;
      }
      this._page = 1;
      this._applyFilterAndRender();
      return;
    }

    if (name === "title") {
      this._render();
      return;
    }

    if (name === "download") {
      this._enableDownload = this._parseBooleanAttribute(newValue);
      this._render();
      return;
    }

    if (name === "import") {
      this._enableImport = this._parseBooleanAttribute(newValue);
      this._render();
      return;
    }

    if (name === "import-method") {
      this._importMethod = this._parseImportMethod(newValue);
      this._render();
      return;
    }

    if (name === "filter-mode") {
      this._legacyFilterMode = this._parseFilterMode(newValue);
      this._page = 1;
      this._applyFilterAndRender();
      return;
    }

    if (name === "sortable" || name === "sortable-col-id") {
      this._applyFilterAndRender();
      return;
    }

    if (name === "folder") {
      this._applyFilterAndRender();
      return;
    }
  }

  connectedCallback() {
    this._upgradeProperty("columns");
    this._upgradeProperty("data");
    this._upgradeProperty("filterMode");
    this._upgradeProperty("onAdd");
    this._upgradeProperty("onEdit");
    this._upgradeProperty("onDelete");
    this._upgradeProperty("sortable");
    this._upgradeProperty("sortableColId");

    this._columns = this._parseJsonArray(this.getAttribute("columns"));
    this._data = this._parseJsonArray(this.getAttribute("data"));

    const ps = Number(this.getAttribute("page-size") || "10");
    this._pageSize = Number.isFinite(ps) && ps > 0 ? ps : 10;

    this._pageSizeOptions = this._parseNumberList(
      this.getAttribute("page-size-options"),
    );
    if (!this._pageSizeOptions.includes(this._pageSize)) {
      this._pageSize = this._pageSizeOptions[0] || 10;
    }

    this._enableDownload = this._parseBooleanAttribute(
      this.getAttribute("download"),
    );
    this._enableImport = this._parseBooleanAttribute(
      this.getAttribute("import"),
    );
    this._importMethod = this._parseImportMethod(
      this.getAttribute("import-method"),
    );
    this._legacyFilterMode = this._parseFilterMode(
      this.getAttribute("filter-mode"),
    );

    this._applyFilterAndRender();
  }

  /** @param {string} prop */
  _upgradeProperty(prop) {
    if (Object.prototype.hasOwnProperty.call(this, prop)) {
      const self = /** @type {Record<string, any>} */ (this);
      const value = self[prop];
      delete self[prop];
      self[prop] = value;
    }
  }

  /** @returns {boolean} */
  get sortable() {
    const val = this.getAttribute("sortable");
    return val === "" || val === "true";
  }

  /** @param {boolean | string} value */
  set sortable(value) {
    if (value === true || value === "true" || value === "") {
      this.setAttribute("sortable", "true");
    } else {
      this.removeAttribute("sortable");
    }
  }

  /** @returns {string} */
  get sortableColId() {
    return this.getAttribute("sortable-col-id") || "order";
  }

  /** @param {string} value */
  set sortableColId(value) {
    if (value) {
      this.setAttribute("sortable-col-id", value);
    } else {
      this.removeAttribute("sortable-col-id");
    }
  }

  /** @returns {string} */
  get folder() {
    return this.getAttribute("folder") || "";
  }

  /** @param {string} value */
  set folder(value) {
    if (value) {
      this.setAttribute("folder", value);
    } else {
      this.removeAttribute("folder");
    }
  }

  /** @returns {DataTableColumn[]} */
  get columns() {
    return this._columns;
  }

  /** @param {DataTableColumn[]} value */
  set columns(value) {
    this._columns = Array.isArray(value) ? value : [];
    this._clearSortIfStale();
    this._setJsonAttr("columns", this._columns);
    this._applyFilterAndRender();
  }

  _clearSortIfStale() {
    if (this._sortKey) {
      const sortCol = this._columns.find((c) => c.key === this._sortKey);
      if (!sortCol || sortCol.hidden || sortCol.hideColumn) {
        this._sortKey = "";
        this._sortDir = "";
      }
    }
  }

  /** @returns {Array<Record<string, any>>} */
  get data() {
    return this._data;
  }

  /** @param {Array<Record<string, any>>} value */
  set data(value) {
    this._data = Array.isArray(value) ? value : [];
    this._setJsonAttr("data", this._data);
    this._applyFilterAndRender();
  }

  /** @returns {DataTableFilterMode | null} */
  get filterMode() {
    return this._legacyFilterMode;
  }

  /** @param {DataTableFilterMode | null | undefined} value */
  set filterMode(value) {
    this._legacyFilterMode = this._parseFilterMode(value);
    this._skipNextAttrChange.add("filter-mode");
    if (this._legacyFilterMode == null) {
      this.removeAttribute("filter-mode");
    } else {
      this.setAttribute("filter-mode", this._legacyFilterMode);
    }
    this._page = 1;
    this._applyFilterAndRender();
  }

  /** @param {(payload: Record<string, any>) => any} callback */
  set onAdd(callback) {
    this._onAdd = typeof callback === "function" ? callback : null;
    this._render();
  }

  /** @param {(payload: Record<string, any>, row: Record<string, any>, rowIndex: number) => any} callback */
  set onEdit(callback) {
    this._onEdit = typeof callback === "function" ? callback : null;
    this._render();
  }

  /** @param {(row: Record<string, any>, rowIndex: number) => any} callback */
  set onDelete(callback) {
    this._onDelete = typeof callback === "function" ? callback : null;
    this._render();
  }

  /** @param {(() => any) | null} callback */
  set onStartImport(callback) {
    this._onStartImport = typeof callback === "function" ? callback : null;
  }

  /** @param {((result: {successCount: number, skippedCount: number}) => any) | null} callback */
  set onEndImport(callback) {
    this._onEndImport = typeof callback === "function" ? callback : null;
  }

  /**
   * Called before the bulk-delete row loop starts.
   * Receives the array of rows about to be deleted.
   * Return `false` to cancel the entire bulk delete.
   * @param {((rows: Array<{row: Record<string, any>, rowIndex: number}>) => any) | null} callback
   */
  set onStartDelete(callback) {
    this._onStartDelete = typeof callback === "function" ? callback : null;
  }

  /**
   * Called after all selected rows have been deleted.
   * Receives the array of rows that were actually removed.
   * @param {((deleted: Array<{row: Record<string, any>, rowIndex: number}>) => any) | null} callback
   */
  set onEndDelete(callback) {
    this._onEndDelete = typeof callback === "function" ? callback : null;
  }

  /**
   * Custom per-row action buttons appended after the native Edit/Delete buttons.
   * Accepts an array of ActionDef objects, or a function (row, rowIndex) => ActionDef[].
   * ActionDef: { label: string, icon?: string, iconColor?: string, color?: string, onClick: (row, rowIndex) => void, hidden?: (row, rowIndex) => boolean }
   * @param {null | Array<any> | ((row: Record<string, any>, rowIndex: number) => Array<any>)} value
   */
  set customActions(value) {
    this._customActions = typeof value === "function" || Array.isArray(value) ? value : null;
    this._render();
  }

  _applyFilterAndRender() {
    const text = this._filterText.trim();
    this._filterRegexError = "";

    if (!text) {
      this._filteredData = [...this._data];
    } else if (this._legacyFilterMode === "regex") {
      this._filteredData = this._filterDataRegex(text);
    } else if (this._legacyFilterMode === "normal") {
      this._filteredData = this._filterDataNormal(text);
    } else if (this._isRegexFilter(text)) {
      this._filteredData = this._filterDataRegex(text);
    } else {
      this._filteredData = this._filterDataNormal(text);
    }

    this._applySort();

    const existingKeys = new Set(
      this._data.map((row, index) => this._getRowKey(row, index)),
    );
    this._selectedRowKeys.forEach((key) => {
      if (!existingKeys.has(key)) {
        this._selectedRowKeys.delete(key);
      }
    });

    const totalPages = this._getTotalPages();
    if (this._page > totalPages) {
      this._page = totalPages;
    }
    if (this._page < 1) {
      this._page = 1;
    }

    this._render();
  }

  /** @param {string} text */
  _filterDataNormal(text) {
    const textLower = text.toLowerCase();
    const filterableCols = this._columns.filter(
      (c) => !c.hidden && !c.hideColumn,
    );

    return this._data.filter((row, rowIndex) => {
      return filterableCols.some((col) => {
        const searchable = this._getFilterText(col, row, rowIndex, true);
        return searchable.includes(textLower);
      });
    });
  }

  /** @param {string} text */
  _filterDataRegex(text) {
    const filterableCols = this._columns.filter(
      (c) => !c.hidden && !c.hideColumn,
    );

    /** @type {RegExp} */
    let regex;
    try {
      regex = this._buildRegexFromFilterText(text);
    } catch (e) {
      this._filterRegexError = `Invalid regex: ${e instanceof Error ? e.message : String(e)}`;
      return [];
    }

    return this._data.filter((row, rowIndex) => {
      return filterableCols.some((col) => {
        const searchable = this._getFilterText(col, row, rowIndex, false);
        regex.lastIndex = 0;
        return regex.test(searchable);
      });
    });
  }

  /** @param {string} text */
  _buildRegexFromFilterText(text) {
    const slashPattern = /^\/((?:\\.|[^\\/])*)\/([dgimsuvy]*)$/;
    const match = text.match(slashPattern);

    if (match) {
      return new RegExp(match[1], match[2]);
    }

    return new RegExp(text);
  }

  /** @param {string} text */
  _isRegexFilter(text) {
    const slashPattern = /^\/((?:\\.|[^\\/])*)\/([dgimsuvy]*)$/;
    return slashPattern.test(text);
  }

  /**
   * @param {string | null | undefined} mode
   * @returns {DataTableFilterMode | null}
   */
  _parseFilterMode(mode) {
    if (mode == null) return null;
    const normalized = String(mode).trim().toLowerCase();
    if (normalized === "regex") return "regex";
    if (normalized === "normal") return "normal";
    return null;
  }

  /**
   * @param {DataTableColumn} col
   * @param {Record<string, any>} row
   * @param {number} rowIndex
   * @param {boolean} lowercase
   */
  _getFilterText(col, row, rowIndex, lowercase = true) {
    const rawText = String(row?.[col.key] ?? "");
    const baseText = col.isHTML ? this._htmlToText(rawText) : rawText;

    if (typeof col.renderer !== "function") {
      return lowercase ? baseText.toLowerCase() : baseText;
    }

    try {
      const rendered = col.renderer(row?.[col.key], row, rowIndex, col);
      const renderedText = this._htmlToText(String(rendered ?? ""));
      const combined = `${baseText} ${renderedText}`;
      return lowercase ? combined.toLowerCase() : combined;
    } catch (_e) {
      return lowercase ? baseText.toLowerCase() : baseText;
    }
  }

  /** @param {string} html */
  _htmlToText(html) {
    const template = document.createElement("template");
    template.innerHTML = html;
    return template.content.textContent || "";
  }

  _applySort() {
    if (this.sortable) {
      const key = this.sortableColId;
      this._filteredData.sort((a, b) => {
        const av = this._normalizeSortValue(a?.[key]);
        const bv = this._normalizeSortValue(b?.[key]);

        if (av < bv) return -1;
        if (av > bv) return 1;
        return 0;
      });
      return;
    }

    if (!this._sortKey || !this._sortDir) {
      return;
    }

    const direction = this._sortDir === "asc" ? 1 : -1;
    const key = this._sortKey;

    this._filteredData.sort((a, b) => {
      const av = this._normalizeSortValue(a?.[key]);
      const bv = this._normalizeSortValue(b?.[key]);

      if (av < bv) return -1 * direction;
      if (av > bv) return 1 * direction;
      return 0;
    });
  }

  /** @param {any} value */
  _normalizeSortValue(value) {
    if (value == null) return "";
    if (typeof value === "number") return value;
    const n = Number(value);
    if (Number.isFinite(n) && String(value).trim() !== "") {
      return n;
    }
    return String(value).toLowerCase();
  }

  /** @param {string} key */
  _toggleSort(key) {
    if (this._sortKey !== key) {
      this._sortKey = key;
      this._sortDir = "asc";
    } else if (this._sortDir === "asc") {
      this._sortDir = "desc";
    } else if (this._sortDir === "desc") {
      this._sortKey = "";
      this._sortDir = "";
    } else {
      this._sortDir = "asc";
    }

    this._page = 1;
    this._applyFilterAndRender();
  }

  /** @param {string | null} raw */
  _parseJsonArray(raw) {
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (_e) {
      return [];
    }
  }

  /** @param {string | null} raw */
  _parseNumberList(raw) {
    if (!raw) return [5, 10, 20, 50];

    const list = raw
      .split(",")
      .map((x) => Number(x.trim()))
      .filter((x) => Number.isFinite(x) && x > 0);

    return list.length ? list : [5, 10, 20, 50];
  }

  /** @param {string | null} raw */
  _parseBooleanAttribute(raw) {
    if (raw == null) return false;
    const normalized = String(raw).trim().toLowerCase();
    if (normalized === "" || normalized === "true" || normalized === "1") {
      return true;
    }
    if (normalized === "false" || normalized === "0") {
      return false;
    }
    return false;
  }

  /**
   * @param {string | null | undefined} raw
   * @returns {"excel" | "clipboard"}
   */
  _parseImportMethod(raw) {
    if (raw == null) return "excel";
    const normalized = String(raw).trim().toLowerCase();
    if (normalized === "clipboard") return "clipboard";
    return "excel";
  }

  /** @returns {number} */
  _getTotalPages() {
    return Math.max(1, Math.ceil(this._filteredData.length / this._pageSize));
  }

  /** @returns {Array<Record<string, any>>} */
  _getCurrentPageRows() {
    const start = (this._page - 1) * this._pageSize;
    return this._filteredData.slice(start, start + this._pageSize);
  }

  /** @param {string} name @param {any} value */
  _setJsonAttr(name, value) {
    this._skipNextAttrChange.add(name);
    this.setAttribute(name, JSON.stringify(value));
  }

  /**
   * @param {Record<string, any>} row
   * @param {number} index
   */
  _getRowKey(row, index) {
    if (row && (row.id || row._id || row.uuid)) {
      return String(row.id || row._id || row.uuid);
    }
    return `row-${index}`;
  }

  /**
   * @param {{title: string, message: string, actionLabel?: string, onConfirm: () => Promise<void> | void}} payload
   */
  _openConfirmDialog(payload) {
    this._confirmDialog = {
      title: payload.title,
      message: payload.message,
      actionLabel: payload.actionLabel || "Confirm",
      onConfirm: payload.onConfirm,
    };

    const modal = /** @type {any} */ (
      this.shadowRoot?.querySelector("#confirm-modal")
    );
    if (modal) {
      modal.setAttribute("title", this._confirmDialog.title);
      modal.show();
    }
  }

  async _loadXlsxModule() {
    if (!this._xlsxModulePromise) {
      this._xlsxModulePromise =
        // @ts-ignore
        import("https://cdn.jsdelivr.net/npm/xlsx@0.18.5/+esm");
    }

    return this._xlsxModulePromise;
  }

  /** @param {Array<Record<string, any>>} rows @param {string} [filename] */
  _downloadRowsAsXlsx(rows, filename) {
    return this._loadXlsxModule().then((xlsx) => {
      const XLSX = xlsx.default || xlsx;
      const normalizedRows = rows.map((row) => {
        /** @type {Record<string,string>} */
        const result = {};
        this._columns.forEach((col) => {
          result[col.key] = row?.[col.key] ?? "";
        });
        return result;
      });

      const sheetData = normalizedRows.length
        ? normalizedRows
        : [
          this._columns.reduce((acc, col) => {
            acc[col.key] = "";
            return acc;
          }, /** @type {Record<string,string>} */ ({})),
        ];

      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.json_to_sheet(sheetData, {
        header: this._columns.map((col) => col.key),
      });
      XLSX.utils.book_append_sheet(wb, ws, "Data");
      const output = XLSX.write(wb, { type: "array", bookType: "xlsx" });

      const blob = new Blob([output], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });

      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      const filenameBase = (
        filename
        || this.getAttribute("title")
        || "data-table"
      )
        .trim()
        .toLowerCase()
        .replace(/\s+/g, "-");

      anchor.href = url;
      anchor.download = `${filenameBase || "data-table"}.xlsx`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    });
  }

  async _downloadExampleFile() {
    const example = this._columns.reduce((acc, col) => {
      acc[col.key] = col.placeholder || "";
      return acc;
    }, /** @type {Record<string,string>} */ ({}));

    await this._downloadRowsAsXlsx([example], "data-table-example");
  }

  async _importFromSelectedFile() {
    if (typeof this._onAdd !== "function") {
      this._importStatus = "Import requires onAdd callback to be set.";
      this._render();
      const modal = /** @type {any} */ (
        this.shadowRoot?.querySelector("#import-modal")
      );
      modal?.show();
      return;
    }

    if (!this._importFile) {
      this._importStatus = "Select an .xlsx file first.";
      this._render();
      const modal = /** @type {any} */ (
        this.shadowRoot?.querySelector("#import-modal")
      );
      modal?.show();
      return;
    }

    // onStartImport — return false to cancel
    if (typeof this._onStartImport === "function") {
      const guard = await this._onStartImport();
      if (guard === false) return;
    } else {
      if (toast) toast.loading("Menambahkan data ...");
    }

    const xlsx = await this._loadXlsxModule();
    const XLSX = xlsx.default || xlsx;
    const buffer = await this._importFile.arrayBuffer();
    const wb = XLSX.read(buffer, { type: "array" });
    const firstSheetName = wb.SheetNames[0];

    if (!firstSheetName) {
      this._importStatus = "The uploaded workbook has no sheets.";
      return;
    }

    const sheet = wb.Sheets[firstSheetName];
    const rows = XLSX.utils.sheet_to_json(sheet, { defval: "" });

    let successCount = 0;
    let skippedCount = 0;

    for (const row of rows) {
      const payload = this._columns.reduce((acc, col) => {
        acc[col.key] = row?.[col.key] ?? "";
        return acc;
      }, /** @type {Record<string,string>} */ ({}));

      const result = await this._onAdd(payload);
      if (result === false) {
        skippedCount += 1;
        continue;
      }

      if (result && typeof result === "object") {
        this._data.push(result);
      } else {
        this._data.push(payload);
      }
      successCount += 1;
    }

    this._setJsonAttr("data", this._data);
    this._applyFilterAndRender();

    // onEndImport
    if (typeof this._onEndImport === "function") {
      await this._onEndImport({ successCount, skippedCount });
    } else {
      if (toast) toast.dismiss();
    }

    this._importStatus = `Import completed. Success: ${successCount}, Skipped: ${skippedCount}.`;
    this._importFile = null;
    this._render();
    const importModal = /** @type {any} */ (
      this.shadowRoot?.querySelector("#import-modal")
    );
    importModal?.show();
    this.dispatchEvent(
      new CustomEvent("import", {
        detail: { successCount, skippedCount },
        bubbles: true,
        composed: true,
      }),
    );
  }

  async _importFromClipboard() {
    if (typeof this._onAdd !== "function") {
      this._importStatus = "Import requires onAdd callback to be set.";
      this._render();
      const modal = /** @type {any} */ (
        this.shadowRoot?.querySelector("#import-modal")
      );
      modal?.show();
      return;
    }

    const sr = this.shadowRoot;
    const gridEl = /** @type {any} */ (sr?.querySelector("#dt-import-grid"));
    if (!gridEl) {
      this._importStatus = "Grid element not found.";
      return;
    }

    // cs-grid stores its data as a JSON string in the value attribute.
    let gridRows = [];
    try {
      const rawValue = gridEl.getAttribute("value") || "[]";
      gridRows = JSON.parse(rawValue);
      if (!Array.isArray(gridRows)) gridRows = [];
    } catch (_e) {
      gridRows = [];
    }

    if (gridRows.length === 0) {
      this._importStatus = "No rows found in the grid.";
      this._render();
      const importModal = /** @type {any} */ (
        sr?.querySelector("#import-modal")
      );
      importModal?.show();
      return;
    }

    // onStartImport — return false to cancel
    if (typeof this._onStartImport === "function") {
      const guard = await this._onStartImport();
      if (guard === false) return;
    } else {
      if (toast) toast.loading("Menambahkan Data ...");
    }

    let successCount = 0;
    let skippedCount = 0;

    // cs-grid rows are arrays of cell values ordered by visible (non-hidden) headers.
    const headers = this._columns
      .filter((col) => !col.hidden)
      .map((col) => col.key);

    for (const gridRow of gridRows) {
      /** @type {Record<string, any>} */
      const payload = {};
      if (Array.isArray(gridRow)) {
        headers.forEach((key, i) => {
          payload[key] = gridRow[i] ?? "";
        });
      } else if (gridRow && typeof gridRow === "object") {
        const values = Object.values(gridRow);

        for (const [i, key] of headers.entries()) {
          payload[key] = values[i];
        }
      } else {
        skippedCount += 1;
        continue;
      }

      const result = await this._onAdd(payload);
      if (result === false) {
        skippedCount += 1;
        continue;
      }

      if (result && typeof result === "object") {
        this._data.push(result);
      } else {
        this._data.push(payload);
      }
      successCount += 1;
    }

    this._setJsonAttr("data", this._data);
    this._applyFilterAndRender();

    // onEndImport
    if (typeof this._onEndImport === "function") {
      await this._onEndImport({ successCount, skippedCount });
    } else {
      if (toast) toast.dismiss();
    }

    this._importStatus = `Import completed. Success: ${successCount}, Skipped: ${skippedCount}.`;
    this._render();
    const importModal = /** @type {any} */ (sr?.querySelector("#import-modal"));
    importModal?.show();
    this.dispatchEvent(
      new CustomEvent("import", {
        detail: { successCount, skippedCount },
        bubbles: true,
        composed: true,
      }),
    );
  }

  async _deleteCheckedRows() {
    if (!this._selectedRowKeys.size) return;

    this._openConfirmDialog({
      title: "Delete Selected Rows",
      message: `Delete ${this._selectedRowKeys.size} selected row(s)?`,
      actionLabel: "Delete",
      onConfirm: async () => {
        await this._performDeleteCheckedRows();
      },
    });
  }

  async _performDeleteCheckedRows() {
    if (!this._selectedRowKeys.size) return;

    const entries = this._data
      .map((row, index) => ({ row, index, key: this._getRowKey(row, index) }))
      .filter((item) => this._selectedRowKeys.has(item.key))
      .sort((a, b) => b.index - a.index);

    // onStartDelete — build the pending list and allow cancellation
    const pendingRows = entries.map((item) => ({
      row: item.row,
      rowIndex: item.index,
    }));
    if (typeof this._onStartDelete === "function") {
      const guard = await this._onStartDelete(pendingRows);
      if (guard === false) return;
    } else {
      if (toast) toast.loading("Menghapus Data...");
    }

    /** @type {Array<{row: Record<string, any>, rowIndex: number}>} */
    const deleted = [];

    for (const item of entries) {
      if (typeof this._onDelete === "function") {
        const result = await this._onDelete(item.row, item.index);
        if (result === false) {
          continue;
        }
      }

      this._data.splice(item.index, 1);
      deleted.push({ row: item.row, rowIndex: item.index });
    }

    this._selectedRowKeys.clear();
    this._setJsonAttr("data", this._data);
    this._applyFilterAndRender();

    // onEndDelete
    if (typeof this._onEndDelete === "function") {
      await this._onEndDelete(deleted);
    } else {
      if (toast) toast.dismiss();
    }

    this.dispatchEvent(
      new CustomEvent("delete-checked", {
        detail: { deleted },
        bubbles: true,
        composed: true,
      }),
    );
  }

  _bindEvents() {
    const sr = this.shadowRoot;
    if (!sr) return;

    const filterInput = /** @type {HTMLInputElement | null} */ (
      sr.querySelector("#dt-filter")
    );

    if (filterInput) {
      filterInput.value = this._filterText;
      filterInput.oninput = () => {
        this._filterText = filterInput.value || "";
        this._page = 1;
        this._applyFilterAndRender();
      };
    }

    const pageSizeSelect = /** @type {HTMLSelectElement | null} */ (
      sr.querySelector("#dt-page-size")
    );

    if (pageSizeSelect) {
      pageSizeSelect.value = String(this._pageSize);
      pageSizeSelect.onchange = () => {
        const val = Number(pageSizeSelect.value);
        if (Number.isFinite(val) && val > 0) {
          this._pageSize = val;
          this._page = 1;
          this._applyFilterAndRender();
        }
      };
    }

    const canAdd = typeof this._onAdd === "function";
    const canEdit = typeof this._onEdit === "function";
    const canDelete = typeof this._onDelete === "function";

    const addBtn = sr.querySelector("#dt-add");
    if (addBtn && canAdd) {
      addBtn.addEventListener("click", () => {
        this._openEditor("add", -1);
      });
    }

    const deleteCheckedBtn = sr.querySelector("#dt-delete-checked");
    if (deleteCheckedBtn && canDelete) {
      deleteCheckedBtn.addEventListener("click", async () => {
        await this._deleteCheckedRows();
      });
    }

    const checkAll = /** @type {HTMLInputElement | null} */ (
      sr.querySelector("#dt-check-all")
    );
    if (checkAll && canDelete) {
      checkAll.addEventListener("change", () => {
        const visibleRows = this._getCurrentPageRows();
        visibleRows.forEach((row) => {
          const idx = this._data.indexOf(row);
          const key = this._getRowKey(row, idx);
          if (checkAll.checked) {
            this._selectedRowKeys.add(key);
          } else {
            this._selectedRowKeys.delete(key);
          }
        });
        this._render();
      });
    }

    sr.querySelectorAll("[data-select-index]").forEach((node) => {
      if (!canDelete) return;
      node.addEventListener("change", (/** @type {{ target: *; }} */ ev) => {
        const idx = Number(node.getAttribute("data-select-index") || "-1");
        if (idx < 0 || idx >= this._data.length) return;
        const row = this._data[idx];
        const key = this._getRowKey(row, idx);
        const checked = /** @type {HTMLInputElement} */ (ev.target).checked;

        if (checked) {
          this._selectedRowKeys.add(key);
        } else {
          this._selectedRowKeys.delete(key);
        }

        this._render();
      });
    });

    sr.querySelectorAll("[data-edit-index]").forEach((btn) => {
      if (!canEdit) return;
      btn.addEventListener("click", () => {
        const idx = Number(btn.getAttribute("data-edit-index") || "-1");
        if (idx >= 0) this._openEditor("edit", idx);
      });
    });

    sr.querySelectorAll("[data-delete-index]").forEach((btn) => {
      if (!canDelete) return;
      btn.addEventListener("click", async () => {
        const idx = Number(btn.getAttribute("data-delete-index") || "-1");
        if (idx < 0) return;

        const row = this._data[idx];
        this._openConfirmDialog({
          title: "Delete Row",
          message: "Delete this row?",
          actionLabel: "Delete",
          onConfirm: async () => {
            if (typeof this._onDelete === "function") {
              const result = await this._onDelete(row, idx);
              if (result === false) {
                return;
              }
            }

            this._data.splice(idx, 1);
            this._setJsonAttr("data", this._data);
            this._applyFilterAndRender();
            this.dispatchEvent(
              new CustomEvent("delete", {
                detail: { row, rowIndex: idx },
                bubbles: true,
                composed: true,
              }),
            );
          },
        });
      });
    });

    sr.querySelectorAll("[data-custom-action]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const actionIdx = Number(
          btn.getAttribute("data-custom-action") ?? "-1",
        );
        const rowIdx = Number(btn.getAttribute("data-custom-row") ?? "-1");
        if (actionIdx < 0 || rowIdx < 0 || rowIdx >= this._data.length) return;
        const row = this._data[rowIdx];
        const actions = typeof this._customActions === "function"
          ? this._customActions(row, rowIdx)
          : this._customActions;
        const action = Array.isArray(actions) ? actions[actionIdx] : null;
        if (action && typeof action.onClick === "function") {
          await action.onClick(row, rowIdx);
        }
      });
    });

    sr.querySelectorAll("[data-page]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const page = Number(btn.getAttribute("data-page") || "1");
        this._page = page;
        this._render();
      });
    });

    sr.querySelectorAll("[data-sort-key]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.getAttribute("data-sort-key") || "";
        if (!key) return;
        this._toggleSort(key);
      });
    });

    const downloadBtn = sr.querySelector("#dt-download");
    if (downloadBtn && this._enableDownload) {
      downloadBtn.addEventListener("click", async () => {
        await this._downloadRowsAsXlsx(this._data);
      });
    }

    const importBtn = sr.querySelector("#dt-import");
    if (importBtn && this._enableImport) {
      importBtn.addEventListener("click", () => {
        this._importStatus = "";
        const importModal = /** @type {any} */ (
          sr.querySelector("#import-modal")
        );
        importModal?.show();
      });
    }

    const importFileInput = /** @type {HTMLInputElement | null} */ (
      sr.querySelector("#dt-import-file")
    );
    if (importFileInput) {
      importFileInput.addEventListener("change", () => {
        this._importFile = importFileInput.files?.[0] || null;
      });
    }

    const importExampleBtn = sr.querySelector("#dt-import-example");
    if (importExampleBtn) {
      importExampleBtn.addEventListener("click", async () => {
        await this._downloadExampleFile();
      });
    }

    const prev = sr.querySelector("#dt-prev");
    const next = sr.querySelector("#dt-next");

    if (prev) {
      prev.addEventListener("click", () => {
        this._page = Math.max(1, this._page - 1);
        this._render();
      });
    }

    if (next) {
      next.addEventListener("click", () => {
        this._page = Math.min(this._getTotalPages(), this._page + 1);
        this._render();
      });
    }

    const editorModal = /** @type {any} */ (sr.querySelector("#editor-modal"));
    if (editorModal) {
      editorModal.addEventListener("confirm", () => {
        this._submitEditor();
      });
    }

    const confirmModal = /** @type {any} */ (
      sr.querySelector("#confirm-modal")
    );
    if (confirmModal) {
      confirmModal.addEventListener("confirm", async () => {
        const action = this._confirmDialog.onConfirm;
        this._confirmDialog.onConfirm = null;
        if (typeof action === "function") {
          await action();
        }
        confirmModal.hide();
      });
    }

    const importModal = /** @type {any} */ (sr.querySelector("#import-modal"));
    if (importModal) {
      importModal.addEventListener("confirm", async () => {
        if (this._importMethod === "clipboard") {
          await this._importFromClipboard();
        } else {
          await this._importFromSelectedFile();
        }
      });
    }

    if (this.sortable) {
      const rows = /** @type {NodeListOf<HTMLElement>} */ (
        /** @type {any} */ (sr.querySelectorAll("tbody tr[data-row-index]"))
      );
      rows.forEach((rowEl) => {
        const handle = /** @type {HTMLElement | null} */ (
          rowEl.querySelector(".drag-handle")
        );
        if (handle) {
          // Enable dragging only when mousedown is on the handle
          handle.addEventListener("mousedown", () => {
            rowEl.draggable = true;
          });
          handle.addEventListener("mouseup", () => {
            rowEl.draggable = false;
          });
          handle.addEventListener("mouseleave", () => {
            rowEl.draggable = false;
          });
        }

        rowEl.addEventListener("dragstart", (/** @type {any} */ ev) => {
          const idxAttr = rowEl.getAttribute("data-row-index");
          if (idxAttr === null) return;
          const idx = Number(idxAttr);
          this._draggedIndex = idx;
          rowEl.classList.add("dragging");
          if (ev.dataTransfer) {
            ev.dataTransfer.effectAllowed = "move";
            ev.dataTransfer.setData("text/plain", String(idx));
          }
        });

        rowEl.addEventListener("dragend", () => {
          rowEl.classList.remove("dragging");
          rowEl.draggable = false;
          this._draggedIndex = -1;
          // Clear any drag-over classes on any rows
          rows.forEach((r) => r.classList.remove("drag-over"));
        });

        rowEl.addEventListener("dragover", (/** @type {any} */ ev) => {
          ev.preventDefault();
          if (ev.dataTransfer) {
            ev.dataTransfer.dropEffect = "move";
          }
        });

        rowEl.addEventListener("dragenter", () => {
          const idxAttr = rowEl.getAttribute("data-row-index");
          if (idxAttr === null) return;
          const idx = Number(idxAttr);
          if (this._draggedIndex !== -1 && this._draggedIndex !== idx) {
            rowEl.classList.add("drag-over");
          }
        });

        rowEl.addEventListener("dragleave", () => {
          rowEl.classList.remove("drag-over");
        });

        rowEl.addEventListener("drop", (/** @type {any} */ ev) => {
          ev.preventDefault();
          rowEl.classList.remove("drag-over");
          const idxAttr = rowEl.getAttribute("data-row-index");
          if (idxAttr === null) return;
          const toIdx = Number(idxAttr);
          const fromIdx = this._draggedIndex;

          if (
            fromIdx !== -1
            && fromIdx !== toIdx
            && fromIdx >= 0
            && fromIdx < this._data.length
            && toIdx >= 0
            && toIdx < this._data.length
          ) {
            // Reorder the underlying data array
            const draggedItem = this._data[fromIdx];
            this._data.splice(fromIdx, 1);
            this._data.splice(toIdx, 0, draggedItem);

            // Sequential re-indexing for sortable-col-id field
            const key = this.sortableColId;
            /** @type {Array<{ row: Record<string, any>, prevRow: Record<string, any>, index: number }>} */
            const changes = [];
            this._data = this._data.map((item, index) => {
              const newOrder = index + 1;
              const prevOrder = item[key];
              if (prevOrder !== newOrder) {
                const prevRow = { ...item };
                const updatedRow = { ...item, [key]: newOrder };
                changes.push({ row: updatedRow, prevRow, index });
                return updatedRow;
              }
              return item;
            });

            // Set the new data attribute and render
            this._setJsonAttr("data", this._data);
            this._applyFilterAndRender();

            // Fire onEdit callbacks and edit events asynchronously for any changed rows
            const onEditCallback = this._onEdit;
            changes.forEach(({ row, prevRow, index }) => {
              if (typeof onEditCallback === "function") {
                setTimeout(async () => {
                  try {
                    await onEditCallback(row, prevRow, index);
                  } catch (e) {
                    console.error(
                      "Error in onEdit callback for drag-and-drop sort:",
                      e,
                    );
                  }
                }, 0);
              }
              this.dispatchEvent(
                new CustomEvent("edit", {
                  detail: { row, previous: prevRow, rowIndex: index },
                  bubbles: true,
                  composed: true,
                }),
              );
            });
          }
        });
      });
    }
  }

  /** @param {"add" | "edit"} mode @param {number} rowIndex */
  _openEditor(mode, rowIndex) {
    this._rowActionMode = mode;
    this._activeEditorIndex = rowIndex;

    const sr = this.shadowRoot;
    if (!sr) return;

    const formWrap = sr.querySelector("#dt-editor-fields");
    const modal = /** @type {any} */ (sr.querySelector("#editor-modal"));

    if (!formWrap || !modal) return;

    const rowData = mode === "edit" && rowIndex >= 0 ? (this._data[rowIndex] ?? {}) : {};

    formWrap.innerHTML = this._buildEditorFields(rowData);
    modal.setAttribute("title", mode === "add" ? "Add Row" : "Edit Row");
    modal.show();
  }

  /** @param {Record<string, any>} rowData */
  _buildEditorFields(rowData) {
    return this._columns
      .filter((col) => !col.hidden)
      .map((col) => {
        const type = col.type || "text";
        const id = `${this._formIdPrefix}-${col.key}`;
        const value = rowData?.[col.key] ?? "";
        const label = col.title || col.key;
        const readonly = col.readonly ? "readonly" : "";
        const placeholder = col.placeholder || "";
        const note = col.note || "";
        const data = Array.isArray(col.data)
          ? col.data.join(";")
          : (col.data ?? "");
        const dataValue = Array.isArray(col.dataValue)
          ? col.dataValue.join(";")
          : (col.dataValue ?? "");
        const dataValueAttr = dataValue
          ? ` data-value="${this._escapeHtml(dataValue)}"`
          : "";

        if (type === "select") {
          return `<cs-select id="${id}" label="${this._escapeHtml(label)}" data="${
            this._escapeHtml(
              data,
            )
          }"${dataValueAttr} value="${this._escapeHtml(String(value))}" placeholder="${
            this._escapeHtml(
              placeholder,
            )
          }" note="${this._escapeHtml(note)}"></cs-select>`;
        }

        if (type === "radio" || type === "checkbox") {
          const cols = col.cols != null ? String(col.cols) : "1";
          return `<cs-radio id="${id}" type="${type}" label="${this._escapeHtml(label)}" data="${
            this._escapeHtml(
              data,
            )
          }"${dataValueAttr} value="${this._escapeHtml(String(value))}" cols="${this._escapeHtml(cols)}" note="${
            this._escapeHtml(
              note,
            )
          }"></cs-radio>`;
        }

        const folder = this.folder || "/public";

        if (type === "upload") {
          return `<cs-upload folder="${folder}" id="${id}" label="${this._escapeHtml(label)}" value="${
            this._escapeHtml(
              String(value),
            )
          }" note="${this._escapeHtml(note)}"></cs-upload>`;
        }

        if (type === "gdrive") {
          return `<cs-upload folder="${folder}" id="${id}" label="${this._escapeHtml(label)}" value="${
            this._escapeHtml(
              String(value),
            )
          }" note="${this._escapeHtml(note)}" server="https://drive.next.app.web.id/"></cs-upload>`;
        }

        if (type === "rtf") {
          return `<cs-rtf id="${id}" label="${this._escapeHtml(label)}" value="${
            this._escapeHtml(
              String(value),
            )
          }" rows="8" note="${this._escapeHtml(note)}"></cs-rtf>`;
        }

        if (type === "grid") {
          const gridHeaders = col.gridHeaders || "";
          const gridTypes = col.gridTypes || "";
          return `
          <div>${this._escapeHtml(String(label))}</div>
          <cs-grid
            id="${id}"
            headers="${this._escapeHtml(gridHeaders)}"
            types="${this._escapeHtml(gridTypes)}"
            value="${this._escapeHtml(String(value))}"
          ></cs-grid>`;
        }

        const inputType = type === "timestamp"
          ? "datetime-local"
          : [
              "text",
              "number",
              "password",
              "date",
              "time",
            ].includes(type)
          ? type
          : "text";

        return `<cs-input id="${id}" type="${inputType}" label="${this._escapeHtml(label)}" value="${
          this._escapeHtml(
            String(value),
          )
        }" placeholder="${this._escapeHtml(placeholder)}" note="${
          this._escapeHtml(note)
        }" ${readonly} theme=""></cs-input>`;
      })
      .join("\n");
  }

  async _submitEditor() {
    /** @type {Record<string, any>} */
    const payload = {};

    for (const col of this._columns.filter((c) => !c.hidden)) {
      // Exclude hidden columns: they have no editor field, so their value would
      // read as "" and clobber existing data in edit mode via { ...prev, ...payload }.
      const id = `${this._formIdPrefix}-${col.key}`;
      /** @type {any} */
      let val = this._readEditorFieldValue(id, col.type || "text");

      if (col.type === "number") {
        const n = Number(val);
        val = Number.isFinite(n) ? n : 0;
      }

      payload[col.key] = val;
    }

    if (this._rowActionMode === "add") {
      if (typeof this._onAdd === "function") {
        const result = await this._onAdd(payload);
        if (result === false) {
          return;
        }
        if (result && typeof result === "object") {
          this._data.push(result);
        } else {
          this._data.push(payload);
        }
      } else {
        this._data.push(payload);
      }

      this.dispatchEvent(
        new CustomEvent("add", {
          detail: { row: payload },
          bubbles: true,
          composed: true,
        }),
      );
    } else {
      const idx = this._activeEditorIndex;
      if (idx < 0 || idx >= this._data.length) {
        return;
      }

      const prev = this._data[idx];

      if (typeof this._onEdit === "function") {
        const result = await this._onEdit(payload, prev, idx);
        if (result === false) {
          return;
        }
        if (result && typeof result === "object") {
          this._data[idx] = { ...prev, ...result };
        } else {
          this._data[idx] = { ...prev, ...payload };
        }
      } else {
        this._data[idx] = { ...prev, ...payload };
      }

      this.dispatchEvent(
        new CustomEvent("edit", {
          detail: { row: this._data[idx], previous: prev, rowIndex: idx },
          bubbles: true,
          composed: true,
        }),
      );
    }

    this._setJsonAttr("data", this._data);
    this._applyFilterAndRender();
  }

  /**
   * @param {string} id
   * @param {DataTableFieldType} type
   */
  _readEditorFieldValue(id, type) {
    const sr = this.shadowRoot;
    const host = sr?.querySelector(`#dt-editor-fields #${CSS.escape(id)}`);
    if (!host) return "";

    // Prefer custom element value attribute/state.
    const attrVal = host.getAttribute("value");
    if (attrVal !== null) {
      return attrVal;
    }

    if (type === "rtf") {
      return host.getAttribute("value") || "";
    }

    return "";
  }

  /** @param {string} value */
  _escapeHtml(value) {
    return String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll("\"", "&quot;");
  }

  _render() {
    const sr = this.shadowRoot;
    if (!sr) return;

    const prevFilterInput = /** @type {HTMLInputElement | null} */ (
      sr.querySelector("#dt-filter")
    );
    const shouldRestoreFilterFocus = !!prevFilterInput && sr.activeElement === prevFilterInput;
    const filterSelectionStart = prevFilterInput?.selectionStart ?? null;
    const filterSelectionEnd = prevFilterInput?.selectionEnd ?? null;

    const rows = this._getCurrentPageRows();
    const start = this._filteredData.length
      ? (this._page - 1) * this._pageSize + 1
      : 0;
    const end = Math.min(
      this._page * this._pageSize,
      this._filteredData.length,
    );
    const title = this.getAttribute("title") || "Data Table";
    const totalPages = this._getTotalPages();
    const canAdd = typeof this._onAdd === "function";
    const canEdit = typeof this._onEdit === "function";
    const canDelete = typeof this._onDelete === "function";
    const hasCustomActions = !!this._customActions;
    const showSelection = canDelete;
    const showActions = canEdit || canDelete || hasCustomActions;
    const isSortableActive = this.sortable;

    const pageNumbers = this._buildPageNumbers(totalPages, this._page);
    const visibleColumns = this._columns.filter(
      (col) => !col.hidden && !col.hideColumn,
    );
    const selectedVisibleCount = rows.filter((row) => {
      const idx = this._data.indexOf(row);
      return this._selectedRowKeys.has(this._getRowKey(row, idx));
    }).length;
    const allVisibleSelected = rows.length > 0 && selectedVisibleCount === rows.length;
    const hasAnySelected = this._selectedRowKeys.size > 0;

    sr.innerHTML = `
      <style>
        :host {
          --background: #ffffff;
          --foreground: #0a0a0a;
          --muted-foreground: #71717a;
          --border: #e4e4e7;
          --primary: #18181b;
          --primary-foreground: #fafafa;
          display: block;
          font-family: Arial, sans-serif;
          color: var(--foreground);
        }

        * {
          box-sizing: border-box;
        }

        .wrap {
          border: 1px solid var(--border);
          border-radius: 0.75rem;
          background: var(--background);
          box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04);
          overflow: hidden;
        }

        cs-upload {
          width : 750px;
          max-width: 90vw;
        }

        .topbar {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          justify-content: space-between;
          gap: 0.75rem;
          padding: 1rem;
          border-bottom: 1px solid var(--border);
        }

        .title {
          margin: 0;
          font-size: 0.95rem;
          font-weight: 600;
        }

        .actions {
          display: flex;
          gap: 0.5rem;
          flex-wrap: wrap;
          align-items: center;
        }

        .filter-error {
          width: 100%;
          margin: 0;
          color: #b91c1c;
          font-size: 0.8rem;
          line-height: 1.35;
        }

        .input {
          height: 2rem;
          padding: 0 0.625rem;
          border-radius: 0.5rem;
          border: 1px solid var(--border);
          outline: none;
          font-size: 0.875rem;
        }

        .input:focus-visible,
        .btn:focus-visible,
        .page-btn:focus-visible,
        .select:focus-visible {
          box-shadow: 0 0 0 3px rgba(161, 161, 170, 0.35);
          border-color: #a1a1aa;
          outline: none;
        }

        .btn {
          height: 2rem;
          padding: 0 0.75rem;
          border-radius: 0.5rem;
          border: 1px solid var(--border);
          background: #fff;
          color: var(--foreground);
          cursor: pointer;
          font-size: 0.875rem;
          font-weight: 500;
        }

        .btn:hover {
          background: #f4f4f5;
        }

        .btn:disabled {
          background: #f4f4f5;
          border-color: #d4d4d8;
          color: #9ca3af;
          cursor: not-allowed;
          opacity: 1;
        }

        .btn.primary {
          background: var(--primary);
          border-color: transparent;
          color: var(--primary-foreground);
        }

        .btn.primary:hover {
          opacity: 0.88;
        }

        .btn.has-icon {
          display: inline-flex;
          align-items: center;
          gap: 0.35rem;
        }

        .import-help {
          margin: 0;
          color: var(--muted-foreground);
          font-size: 0.85rem;
          line-height: 1.4;
        }

        .import-list {
          margin: 0;
          padding-left: 1.25rem;
          display: grid;
          gap: 0.35rem;
          font-size: 0.85rem;
        }

        .import-status {
          margin: 0.35rem 0 0;
          font-size: 0.85rem;
          color: #0f766e;
        }

        .icon-btn {
          width: 2rem;
          min-width: 2rem;
          padding: 0;
          display: inline-flex;
          align-items: center;
          justify-content: center;
        }

        .icon-btn i-c {
          pointer-events: none;
        }

        .table-wrap {
          overflow: auto;
        }

        table {
          width: 100%;
          border-collapse: collapse;
        }

        th,
        td {
          border-bottom: 1px solid var(--border);
          text-align: left;
          padding: 0.75rem;
          vertical-align: top;
          font-size: 0.875rem;
        }

        th {
          font-size: 0.78rem;
          color: var(--muted-foreground);
          text-transform: uppercase;
          letter-spacing: 0.03em;
          font-weight: 600;
          background: #fafafa;
        }

        .sort-btn {
          border: 0;
          background: transparent;
          color: inherit;
          padding: 0;
          margin: 0;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          gap: 0.35rem;
          font: inherit;
          text-transform: inherit;
          letter-spacing: inherit;
          font-weight: inherit;
        }

        .sort-btn:hover {
          color: #111827;
        }

        .sort-btn:focus-visible {
          outline: none;
          box-shadow: 0 0 0 3px rgba(161, 161, 170, 0.35);
          border-radius: 0.35rem;
        }

        .sort-indicator {
          font-size: 0.7rem;
          line-height: 1;
          color: #9ca3af;
          min-width: 0.75rem;
          text-align: center;
        }

        .sort-indicator.active {
          color: #18181b;
        }

        tbody tr:hover {
          background: #fafafa;
        }

        tbody tr:hover td.action-col {
          background: #fafafa;
        }

        .empty {
          color: var(--muted-foreground);
          text-align: center;
          padding: 2rem;
          font-size: 0.9rem;
        }

        .pagination {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          justify-content: space-between;
          gap: 0.75rem;
          padding: 0.875rem 1rem;
        }

        .muted {
          color: var(--muted-foreground);
          font-size: 0.82rem;
        }

        .page-actions {
          display: flex;
          align-items: center;
          gap: 0.375rem;
          flex-wrap: wrap;
        }

        .page-btn {
          min-width: 2rem;
          height: 2rem;
          border-radius: 0.5rem;
          border: 1px solid var(--border);
          background: #fff;
          color: var(--foreground);
          cursor: pointer;
          font-size: 0.8rem;
          font-weight: 500;
        }

        .page-btn.active {
          background: var(--primary);
          border-color: var(--primary);
          color: var(--primary-foreground);
        }

        .page-btn:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }

        .select {
          height: 2rem;
          border-radius: 0.5rem;
          border: 1px solid var(--border);
          background: #fff;
          font-size: 0.875rem;
          padding: 0 0.5rem;
        }

        .editor-fields {
          display: grid;
          gap: 0.875rem;
        }

        .select-col {
          width: 40px;
          text-align: center;
        }

        .grip-col {
          width: 40px;
          text-align: center;
        }

        tbody tr.dragging {
          opacity: 0.5;
        }

        tbody tr.drag-over {
          border-top: 2px solid var(--primary);
        }

        th.action-col,
        td.action-col {
          position: sticky;
          right: 0;
          background: var(--background);
          box-shadow: -2px 0 4px rgba(0, 0, 0, 0.06);
          z-index: 1;
        }

        thead th.action-col {
          background: #fafafa;
          z-index: 2;
        }

        .row-check,
        .head-check {
          width: 1rem;
          height: 1rem;
          accent-color: #18181b;
          cursor: pointer;
        }

        .sr-only {
          position: absolute;
          width: 1px;
          height: 1px;
          padding: 0;
          margin: -1px;
          overflow: hidden;
          clip: rect(0, 0, 0, 0);
          white-space: nowrap;
          border: 0;
        }

        .dt-grid-badge {
          display: inline-block;
          padding: 2px 8px;
          border-radius: 9999px;
          font-size: 0.75rem;
          font-weight: 500;
          background: var(--muted, #f4f4f5);
          color: var(--muted-foreground, #71717a);
        }
      </style>

      <div class="wrap">
        <div class="topbar">
          <h3 class="title">${this._escapeHtml(title)}</h3>
          <div class="actions">
            <input id="dt-filter" class="input" type="text" placeholder="Filter table..." />
            ${
      this._enableImport
        ? `<button id="dt-import" class="btn has-icon" type="button"><i-c icon="upload"></i-c><span>Import</span></button>`
        : ""
    }
            ${
      this._enableDownload
        ? `<button id="dt-download" class="btn has-icon" type="button"><i-c icon="download"></i-c><span>Download</span></button>`
        : ""
    }
            ${
      canDelete
        ? `<button id="dt-delete-checked" class="btn has-icon" type="button" ${
          hasAnySelected
            ? "style=\"background:#e91e63\";color:#FFF"
            : "disabled"
        }><i-c icon="delete" ${hasAnySelected ? "color=\"#FFF\"" : ""}></i-c><span ${
          hasAnySelected ? "style=\"color:#FFF\"" : ""
        }>Delete Checked</span></button>`
        : ""
    }
            ${
      canAdd
        ? `<button id="dt-add" class="btn primary has-icon" type="button"><i-c icon="add"></i-c><span>Add</span></button>`
        : ""
    }
            ${this._filterRegexError ? `<p class="filter-error">${this._escapeHtml(this._filterRegexError)}</p>` : ""}
          </div>
        </div>

        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                ${isSortableActive ? `<th class="grip-col"><span class="sr-only">Drag</span></th>` : ""}
                ${
      showSelection
        ? `<th class="select-col"><input id="dt-check-all" class="head-check" type="checkbox" ${
          allVisibleSelected ? "checked" : ""
        }></th>`
        : ""
    }
                ${
      visibleColumns
        .map((col) => {
          if (isSortableActive) {
            return `<th><span>${this._escapeHtml(col.title || col.key)}</span></th>`;
          }
          const isActive = this._sortKey === col.key;
          const arrow = isActive
            ? this._sortDir === "asc"
              ? "▲"
              : this._sortDir === "desc"
              ? "▼"
              : "↕"
            : "↕";

          return `<th><button class="sort-btn" type="button" data-sort-key="${
            this._escapeHtml(
              col.key,
            )
          }" aria-label="Sort by ${this._escapeHtml(col.title || col.key)}"><span>${
            this._escapeHtml(
              col.title || col.key,
            )
          }</span><span class="sort-indicator ${isActive ? "active" : ""}">${arrow}</span></button></th>`;
        })
        .join("")
    }
                ${showActions ? `<th class="action-col">Actions</th>` : ""}
              </tr>
            </thead>
            <tbody>
              ${
      rows.length
        ? rows
          .map((row) => {
            const idx = this._data.indexOf(row);
            const key = this._getRowKey(row, idx);
            const selected = this._selectedRowKeys.has(key);
            return `<tr ${isSortableActive ? `data-row-index="${idx}"` : ""}>
                        ${
              isSortableActive
                ? `<td class="grip-col drag-handle" style="cursor: grab; text-align: center; vertical-align: middle;"><i-c icon="drag_handle" style="opacity: 0.5;"></i-c></td>`
                : ""
            }
                        ${
              showSelection
                ? `<td class="select-col"><input class="row-check" data-select-index="${idx}" type="checkbox" ${
                  selected ? "checked" : ""
                }></td>`
                : ""
            }
                        ${
              visibleColumns
                .map((col) => {
                  return `<td>${this._renderCell(col, row, idx)}</td>`;
                })
                .join("")
            }
                        ${
              showActions
                ? `<td class="action-col">
                          <div class="page-actions">
                            ${
                  canEdit
                    ? `<button class="btn icon-btn" type="button" data-edit-index="${idx}" aria-label="Edit" title="Edit"><i-c icon="edit"></i-c><span class="sr-only">Edit</span></button>`
                    : ""
                }
                            ${
                  canDelete
                    ? `<button class="btn icon-btn" type="button" data-delete-index="${idx}" aria-label="Delete" title="Delete" style="background:#e91e63"><i-c icon="delete" color="#FFF"></i-c><span class="sr-only">Delete</span></button>`
                    : ""
                }
                            ${
                  (() => {
                    if (!this._customActions) return "";
                    const actions = typeof this._customActions === "function"
                      ? this._customActions(row, idx)
                      : this._customActions;
                    if (!Array.isArray(actions)) return "";
                    return actions
                      .map((action, actionIdx) => {
                        if (
                          typeof action.hidden === "function"
                          && action.hidden(row, idx)
                        ) {
                          return "";
                        }
                        const iconColor = action.iconColor || action.color;
                        const colorAttr = iconColor
                          ? ` color="${this._escapeHtml(iconColor)}"`
                          : "";
                        const styleAttr = iconColor
                          ? ` style="color: ${this._escapeHtml(iconColor)};"`
                          : "";
                        const iconHtml = action.icon
                          ? `<i-c icon="${this._escapeHtml(action.icon)}"${colorAttr}${styleAttr}></i-c>`
                          : "";
                        const label = this._escapeHtml(
                          action.label || "",
                        );
                        return `<button class="btn icon-btn" type="button" data-custom-action="${actionIdx}" data-custom-row="${idx}" aria-label="${label}" title="${label}">${iconHtml}<span class="sr-only">${label}</span></button>`;
                      })
                      .join("");
                  })()
                }
                          </div>
                        </td>`
                : ""
            }
                      </tr>`;
          })
          .join("")
        : `<tr><td colspan="${
          Math.max(
            1,
            visibleColumns.length
              + (showSelection ? 1 : 0)
              + (showActions ? 1 : 0)
              + (isSortableActive ? 1 : 0),
          )
        }"><div class="empty">No data found.</div></td></tr>`
    }
            </tbody>
          </table>
        </div>

        <div class="pagination">
          <div class="page-actions">
            <span class="muted">Rows per page</span>
            <select id="dt-page-size" class="select">
              ${
      this._pageSizeOptions
        .map(
          (n) => `<option value="${n}" ${n === this._pageSize ? "selected" : ""}>${n}</option>`,
        )
        .join("")
    }
            </select>
          </div>

          <div class="muted">${start}-${end} of ${this._filteredData.length}</div>

          <div class="page-actions">
            <button id="dt-prev" class="page-btn" type="button" ${this._page <= 1 ? "disabled" : ""}>Prev</button>
            ${
      pageNumbers
        .map(
          (p) =>
            `<button class="page-btn ${p === this._page ? "active" : ""}" data-page="${p}" type="button">${p}</button>`,
        )
        .join("")
    }
            <button id="dt-next" class="page-btn" type="button" ${
      this._page >= totalPages ? "disabled" : ""
    }>Next</button>
          </div>
        </div>
      </div>

      <cs-modal id="editor-modal" width="760px">
        <div class="editor-fields" id="dt-editor-fields"></div>
      </cs-modal>

      <cs-modal id="confirm-modal" title="${
      this._escapeHtml(
        this._confirmDialog.title,
      )
    }" confirm-text="Delete" width="420px">
        <div class="editor-fields">
          <p>${this._escapeHtml(this._confirmDialog.message)}</p>
        </div>
      </cs-modal>

      <cs-modal id="import-modal" title="${
      this._importMethod === "clipboard" ? "Import from Clipboard (Grid)" : "Import XLSX"
    }" confirm-text="Import" width="${this._importMethod === "clipboard" ? "900px" : "640px"}">
        <div class="editor-fields">
          ${
      this._importMethod === "clipboard"
        ? (() => {
          const visibleCols = this._columns.filter(
            (col) => !col.hidden,
          );
          const gridHeaders = visibleCols
            .map((col) => this._escapeHtml(col.title || col.key))
            .join(",");
          const gridTypes = visibleCols.map(() => "text").join(",");
          return `
                    <p class="import-help">Paste or type data into the grid below. Columns: <strong>${
            visibleCols.map((col) => this._escapeHtml(col.title || col.key)).join(", ")
          }</strong></p>
                    <cs-grid
                      id="dt-import-grid"
                      headers="${gridHeaders}"
                      types="${gridTypes}"
                      value="[]"
                    ></cs-grid>
                  `;
        })()
        : `
                  <p class="import-help">Upload an XLSX file with columns matching these keys:</p>
                  <ul class="import-list">
                    ${
          this._columns
            .map(
              (col) =>
                `<li><strong>${this._escapeHtml(col.key)}</strong> (${this._escapeHtml(col.title || col.key)})</li>`,
            )
            .join("")
        }
                  </ul>
                  <div class="page-actions">
                    <button id="dt-import-example" class="btn has-icon" type="button">
                      <i-c icon="download"></i-c>
                      <span>Download Example File</span>
                    </button>
                  </div>
                  <input id="dt-import-file" class="input" type="file" accept=".xlsx,.xls" />
                `
    }
          ${this._importStatus ? `<p class="import-status">${this._escapeHtml(this._importStatus)}</p>` : ""}
          ${
      typeof this._onAdd !== "function"
        ? `<p class="import-help">Set <strong>onAdd</strong> callback before importing.</p>`
        : ""
    }
        </div>
      </cs-modal>
    `;

    this._bindEvents();

    if (shouldRestoreFilterFocus) {
      const nextFilterInput = /** @type {HTMLInputElement | null} */ (
        sr.querySelector("#dt-filter")
      );

      if (nextFilterInput) {
        nextFilterInput.focus();
        if (filterSelectionStart != null && filterSelectionEnd != null) {
          nextFilterInput.setSelectionRange(
            filterSelectionStart,
            filterSelectionEnd,
          );
        }
      }
    }
  }

  /** @param {number} totalPages @param {number} current */
  _buildPageNumbers(totalPages, current) {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }

    const pages = new Set([1, totalPages, current - 1, current, current + 1]);
    const valid = [...pages].filter((x) => x >= 1 && x <= totalPages);
    valid.sort((a, b) => a - b);

    return valid;
  }

  /**
   * @param {DataTableColumn} col
   * @param {Record<string, any>} row
   * @param {number} rowIndex
   */
  _renderCell(col, row, rowIndex) {
    const value = row?.[col.key];
    if (typeof col.renderer === "function") {
      try {
        const rendered = col.renderer(value, row, rowIndex, col);
        return rendered == null ? "" : String(rendered);
      } catch (_e) {
        return this._escapeHtml(String(value ?? ""));
      }
    }
    if (col.type === "grid") {
      let count = 0;
      try {
        count = JSON.parse(value || "[]").length;
      } catch (_e) {}
      return `<span class="dt-grid-badge">${count} row${count !== 1 ? "s" : ""}</span>`;
    }
    if (col.isHTML) {
      return String(value ?? "");
    }
    return this._escapeHtml(String(value ?? ""));
  }
}

customElements.define("cs-data-table", CustomDataTable);
