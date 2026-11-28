export const w = /** @type {*} */ (window);

/**
 *
 * @param {string} id
 * @returns
 */
w.getVal = (id) => {
  if (typeof document === "undefined" || typeof window === "undefined")
    return "";

  const elem = /** @type {HTMLInputElement} */ (document.getElementById(id));

  if (!elem) return "";

  if (elem.tagName === "CS-RTF") {
    return elem.getAttribute("value");
  }

  const valueattr = elem.getAttribute("value");
  if (valueattr) {
    return valueattr;
  }

  if (elem.value) {
    return elem.value;
  }

  // check if eleminput is textarea
  if (elem.tagName === "TEXTAREA") {
    return elem.innerHTML;
  }

  return "";
};

/**
 *
 * @param {string} id
 * @param {string} value
 * @returns
 */
w.setVal = (id, value) => {
  // check apakah tinymce
  const tinymceobject = w?.tinymce?.get(`${id}-input`);
  if (tinymceobject) {
    return tinymceobject.setContent(value);
  }

  if (typeof document === "undefined" || typeof window === "undefined") return;

  const elem = /** @type {HTMLInputElement} */ (document.getElementById(id));
  if (typeof elem === "undefined" || elem === null) return;

  elem.setAttribute("value", value);
  switch (elem.dataset.type) {
    case "select":
      elem.value = value;
      elem.dispatchEvent(new Event("change"));
      break;
    default:
      elem.value = value;
      break;
  }
};

/**
 *
 * @param {string} id
 * @returns
 */
export const getVal = (id) => {
  return w.getVal(id);
};

/**
 *
 * @param {string} id
 * @param {string} value
 */
export const setVal = (id, value) => {
  w.setVal(id, value);
};

function handleShadowDomFormSubmissions() {
  const forms = document.querySelectorAll("form");

  forms.forEach((form) => {
    form.addEventListener("submit", function (event) {
      // Prevent the default form submission
      event.preventDefault();

      // Get all shadow hosts within the form
      const shadowHosts = [
        ...form.querySelectorAll("cs-input"),
        ...form.querySelectorAll("cs-rtf"),
        ...form.querySelectorAll("cs-select"),
        ...form.querySelectorAll("cs-radio"),
        ...form.querySelectorAll("cs-upload"),
      ];

      shadowHosts.forEach((shadowHost) => {
        // Get the shadow root
        const id = shadowHost.getAttribute("id");
        if (!id) return;

        const hiddenInput = document.createElement("input");
        hiddenInput.type = "hidden";
        hiddenInput.name = id;
        hiddenInput.value = getVal(id);
        form.appendChild(hiddenInput);
      });

      // Submit the form
      form.submit();
    });
  });
}

document.addEventListener("DOMContentLoaded", function () {
  handleShadowDomFormSubmissions();
});
