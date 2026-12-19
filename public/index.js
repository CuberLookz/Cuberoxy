
"use strict";

// Cuberoxy frontend elements
const form = document.getElementById("sj-form");
const address = document.getElementById("sj-address");
const searchEngine = document.getElementById("sj-search-engine");
const error = document.getElementById("sj-error");
const errorCode = document.getElementById("sj-error-code");

// Initialize Scramjet
const { ScramjetController } = $scramjetLoadController();

const scramjet = new ScramjetController({
  files: {
    wasm: "/scram/scramjet.wasm.wasm",
    all: "/scram/scramjet.all.js",
    sync: "/scram/scramjet.sync.js",
  },
});

scramjet.init();

// Initialize proxy connection
const connection = new BareMux.BareMuxConnection(
  "/baremux/worker.js"
);

let browsingFrame = null;
let isLoading = false;

// Open a website
async function openWebsite() {
  if (isLoading) return;

  const input = address.value.trim();

  if (!input) return;

  isLoading = true;
  errorCode.textContent = "";
  error.style.display = "none";

  try {
    await registerSW();

    const url = search(input, searchEngine.value);

    const wispUrl =
      (location.protocol === "https:" ? "wss" : "ws") +
      "://" +
      location.host +
      "/wisp/";

    if (
      (await connection.getTransport()) !==
      "/libcurl/index.mjs"
    ) {
      await connection.setTransport(
        "/libcurl/index.mjs",
        [{ websocket: wispUrl }]
      );
    }

    // Create browsing frame once
    if (!browsingFrame) {
      browsingFrame = scramjet.createFrame();

      browsingFrame.frame.id = "sj-frame";

      document.body.appendChild(browsingFrame.frame);
    }

    // Navigate to destination
    browsingFrame.go(url);

  } catch (err) {
    errorCode.textContent =
      err.message || "Unable to open this website.";

    error.style.display = "block";
  } finally {
    isLoading = false;
  }
}

// Search form
form.addEventListener("submit", (event) => {
  event.preventDefault();
  openWebsite();
});

// Quick access links
document.querySelectorAll("[data-url]").forEach((link) => {
  link.addEventListener("click", (event) => {
    event.preventDefault();

    address.value = link.dataset.url;

    openWebsite();
  });
});
