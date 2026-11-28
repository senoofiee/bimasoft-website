// @ts-check

const GOOGLE_MAPS_BASE_URL = "https://maps.googleapis.com/maps/api/js";
const DEFAULT_LOCATION = { lat: 0, lng: 0 };

/** @type {Promise<void> | null} */
let googleMapsLoaderPromise = null;

/**
 * @param {string} apiKey
 * @returns {Promise<void>}
 */
const loadGoogleMapsApi = (apiKey) => {
  if (globalThis.google?.maps) {
    return Promise.resolve();
  }

  if (googleMapsLoaderPromise) {
    return googleMapsLoaderPromise;
  }

  googleMapsLoaderPromise = new Promise((resolve, reject) => {
    const existingScript = document.querySelector(
      'script[data-cs-map-google-api="true"]',
    );

    if (existingScript) {
      if (globalThis.google?.maps) {
        resolve();
        return;
      }

      if (existingScript.dataset.loaded === "true") {
        reject(new Error("Google Maps API loaded but unavailable"));
        return;
      }

      existingScript.addEventListener("load", () => resolve(), { once: true });
      existingScript.addEventListener(
        "error",
        () => reject(new Error("Failed to load Google Maps API")),
        { once: true },
      );
      return;
    }

    const script = document.createElement("script");
    script.src = `${GOOGLE_MAPS_BASE_URL}?key=${encodeURIComponent(apiKey)}`;
    script.async = true;
    script.defer = true;
    script.dataset.csMapGoogleApi = "true";
    script.addEventListener(
      "load",
      () => {
        script.dataset.loaded = "true";
        if (!globalThis.google?.maps) {
          reject(new Error("Google Maps API loaded without maps namespace"));
          return;
        }
        resolve();
      },
      { once: true },
    );
    script.addEventListener(
      "error",
      () => reject(new Error("Failed to load Google Maps API")),
      { once: true },
    );
    document.head.appendChild(script);
  });

  return googleMapsLoaderPromise.catch((error) => {
    googleMapsLoaderPromise = null;
    throw error;
  });
};

class CSMap extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this.internalChange = false;
    this.map = null;
    this.marker = null;
  }

  static get observedAttributes() {
    return ["value", "height", "zoom", "readonly", "disabled", "api-key"];
  }

  connectedCallback() {
    this.render();
    this.initialize();
  }

  /**
   * @param {string} name
   * @param {string | null} oldValue
   * @param {string | null} newValue
   */
  attributeChangedCallback(name, oldValue, newValue) {
    if (oldValue === newValue) return;

    if (name === "value" && !this.internalChange) {
      const coords = this.parseValue(newValue || "");
      if (coords) {
        this.setMapPosition(coords, false);
      }
    }

    if (name === "height") {
      const mapNode = this.shadowRoot?.getElementById("map");
      if (mapNode) {
        mapNode.style.height = this.getMapHeight();
      }
    }

    if (name === "zoom" && this.map) {
      this.map.setZoom(this.getZoom());
    }

    if ((name === "readonly" || name === "disabled") && this.marker) {
      this.marker.setDraggable(!this.isReadOnly());
    }

    if (name === "api-key" && this.isConnected) {
      this.initialize();
    }
  }

  render() {
    if (!this.shadowRoot) return;

    const label = this.getAttribute("label") || "";

    this.shadowRoot.innerHTML = `
      <style>
        :host {
          display: block;
          width: 100%;
          font-family: inherit;
        }

        .container {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }

        label {
          font-size: 0.95rem;
          color: inherit;
        }

        #map {
          width: 100%;
          height: ${this.getMapHeight()};
          border-radius: 8px;
          border: 1px solid #d1d5db;
          overflow: hidden;
          background: #f3f4f6;
        }

        input {
          width: 100%;
          box-sizing: border-box;
          border: 1px solid #d1d5db;
          border-radius: 8px;
          padding: 10px 12px;
          font-size: 0.95rem;
          color: inherit;
          background: #fff;
        }

        .help {
          margin: 0;
          font-size: 0.8rem;
          color: #6b7280;
        }

        .error {
          margin: 0;
          font-size: 0.85rem;
          color: #b91c1c;
          min-height: 1.2em;
        }
      </style>

      <div class="container">
        ${label ? `<label>${label}</label>` : ""}
        <input id="coord-input" type="text" readonly />
        <div id="map" part="map"></div>
        <p class="help">Drag marker or click map to set coordinates.</p>
        <p class="error" id="error"></p>
      </div>
    `;

    this.syncInputValue(this.getAttribute("value") || "");
  }

  async initialize() {
    this.showError("");

    const apiKey =
      this.getAttribute("api-key") || "AIzaSyACrQUuVDVEYk39JnLx77Go9kYZ9vZYqxM";
    if (!apiKey) {
      this.showError("Missing api-key attribute for Google Maps.");
      return;
    }

    try {
      await loadGoogleMapsApi(apiKey);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to load map";
      this.showError(message);
      return;
    }

    const mapNode = this.shadowRoot?.getElementById("map");
    if (!mapNode || !globalThis.google?.maps) return;

    const valuePosition = this.parseValue(this.getAttribute("value") || "");
    const currentPosition =
      valuePosition || (await this.getCurrentPosition()) || DEFAULT_LOCATION;

    this.map = new globalThis.google.maps.Map(mapNode, {
      center: currentPosition,
      zoom: this.getZoom(),
      mapTypeControl: true,
      fullscreenControl: false,
      streetViewControl: false,
    });

    this.marker = new globalThis.google.maps.Marker({
      map: this.map,
      position: currentPosition,
      draggable: !this.isReadOnly(),
    });

    this.map.addListener("click", (event) => {
      if (this.isReadOnly()) return;
      const latLng = event.latLng?.toJSON();
      if (!latLng) return;
      this.setMapPosition(latLng, true);
    });

    this.marker.addListener("dragend", (event) => {
      const latLng = event.latLng?.toJSON();
      if (!latLng) return;
      this.setMapPosition(latLng, true);
    });

    this.setMapPosition(currentPosition, !valuePosition);
  }

  /**
   * @param {string} value
   * @returns {{ lat: number; lng: number } | null}
   */
  parseValue(value) {
    if (!value) return null;
    const [latRaw, lngRaw] = value.split(",");
    const lat = Number(latRaw?.trim());
    const lng = Number(lngRaw?.trim());
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return null;
    }
    return { lat, lng };
  }

  /**
   * @param {{ lat: number; lng: number }} coords
   * @returns {string}
   */
  formatValue(coords) {
    return `${coords.lat.toFixed(6)},${coords.lng.toFixed(6)}`;
  }

  /**
   * @param {{ lat: number; lng: number }} coords
   * @param {boolean} emitChange
   */
  setMapPosition(coords, emitChange) {
    const value = this.formatValue(coords);

    if (this.marker) {
      this.marker.setPosition(coords);
    }

    if (this.map) {
      this.map.panTo(coords);
    }

    this.syncInputValue(value);

    this.internalChange = true;
    this.setAttribute("value", value);
    this.internalChange = false;

    if (emitChange) {
      const event = new CustomEvent("change", {
        detail: {
          value,
          lat: coords.lat,
          lng: coords.lng,
        },
        bubbles: true,
        composed: true,
      });
      this.dispatchEvent(event);

      if (typeof this.onchange === "function") {
        this.onchange.call(this, event);
      }
    }
  }

  /**
   * @param {string} value
   */
  syncInputValue(value) {
    const input = this.shadowRoot?.getElementById("coord-input");
    if (input instanceof HTMLInputElement) {
      input.value = value;
    }
  }

  /**
   * @returns {number}
   */
  getZoom() {
    const parsed = Number.parseInt(this.getAttribute("zoom") || "15", 10);
    if (!Number.isFinite(parsed)) return 15;
    return Math.max(0, parsed);
  }

  /**
   * @returns {string}
   */
  getMapHeight() {
    return this.getAttribute("height") || "480px";
  }

  /**
   * @returns {boolean}
   */
  isReadOnly() {
    const readonly = this.getAttribute("readonly");
    const disabled = this.getAttribute("disabled");
    return (
      readonly === "" ||
      readonly === "true" ||
      disabled === "" ||
      disabled === "true"
    );
  }

  /**
   * @param {string} message
   */
  showError(message) {
    const errorNode = this.shadowRoot?.getElementById("error");
    if (errorNode) {
      errorNode.textContent = message;
    }
  }

  /**
   * @returns {Promise<{ lat: number; lng: number } | null>}
   */
  getCurrentPosition() {
    return new Promise((resolve) => {
      if (!navigator.geolocation) {
        resolve(null);
        return;
      }

      navigator.geolocation.getCurrentPosition(
        (position) => {
          resolve({
            lat: position.coords.latitude,
            lng: position.coords.longitude,
          });
        },
        () => resolve(null),
        {
          enableHighAccuracy: true,
          timeout: 10000,
          maximumAge: 60000,
        },
      );
    });
  }
}

customElements.define("cs-map", CSMap);
