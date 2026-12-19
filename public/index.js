
"use strict";

// Homepage elements
const form = document.getElementById("sj-form");
const address = document.getElementById("sj-address");
const searchEngine = document.getElementById("sj-search-engine");

const error = document.getElementById("sj-error");
const errorCode = document.getElementById("sj-error-code");

// Browser toolbar elements
const urlbarForm = document.getElementById("urlbar-form");
const urlbar = document.getElementById("sj-urlbar");

const backBtn = document.getElementById("back-btn");
const forwardBtn = document.getElementById("forward-btn");
const reloadBtn = document.getElementById("reload-btn");
const homeBtn = document.getElementById("home-btn");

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

// Initialize BareMux
const connection = new BareMux.BareMuxConnection(
  "/baremux/worker.js"
);

let browsingFrame = null;
let isLoading = false;
let currentURL = "";

// Show errors
function showError(message) {
  errorCode.textContent = message;
  error.style.display = "block";
}

// Update address bar
function updateAddressBar(url) {
  if (!url) return;

  try {
    const parsed = new URL(url);

    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return;
    }

    currentURL = parsed.href;
    urlbar.value = currentURL;
    address.value = currentURL;

    backBtn.disabled = false;
    forwardBtn.disabled = false;

  } catch {
    // Ignore invalid or internal URLs
  }
}

// Listen for Scramjet URL changes
function setupURLListener() {
  if (!browsingFrame) return;

  browsingFrame.addEventListener("urlchange", (event) => {
    const changedURL =
      event.url ||
      event.detail?.url ||
      browsingFrame.url;

    updateAddressBar(changedURL);
  });
}

// Open website
async function openWebsite(input) {
  if (isLoading) return;

  input = input.trim();

  if (!input) return;

  errorCode.textContent = "";
  error.style.display = "none";

  const url = search(input, searchEngine.value);

  if (!url) {
    showError("Please enter a valid website or search term.");
    return;
  }

  isLoading = true;

  try {
    await registerSW();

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

    if (!browsingFrame) {
      browsingFrame = scramjet.createFrame();

      browsingFrame.frame.id = "sj-frame";

      document.body.appendChild(browsingFrame.frame);

      setupURLListener();
    }

    // Show browser interface
    document.body.classList.add("browsing");

    // Update URL immediately
    updateAddressBar(url);

    // Navigate
    browsingFrame.go(url);

  } catch (err) {
    showError(
      err.message || "Unable to open this website."
    );
  } finally {
    isLoading = false;
  }
}

// Homepage search
form.addEventListener("submit", (event) => {
  event.preventDefault();
  openWebsite(address.value);
});

// Address bar search
urlbarForm.addEventListener("submit", (event) => {
  event.preventDefault();
  openWebsite(urlbar.value);
});

// Back navigation
backBtn.addEventListener("click", () => {
  if (browsingFrame) {
    browsingFrame.back();
  }
});

// Forward navigation
forwardBtn.addEventListener("click", () => {
  if (browsingFrame) {
    browsingFrame.forward();
  }
});

// Reload current page
reloadBtn.addEventListener("click", () => {
  if (browsingFrame) {
    browsingFrame.reload();
  }
});

// Return home
homeBtn.addEventListener("click", () => {
  if (browsingFrame) {
    browsingFrame.frame.remove();
    browsingFrame = null;
  }

  currentURL = "";
  urlbar.value = "";

  document.body.classList.remove("browsing");
});

// Quick access links
document.querySelectorAll("[data-url]").forEach((link) => {
  link.addEventListener("click", (event) => {
    event.preventDefault();

    address.value = link.dataset.url;
    openWebsite(address.value);
  });
});
