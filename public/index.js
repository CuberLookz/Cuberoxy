
"use strict";

// Homepage elements
const form = document.getElementById("sj-form");
const address = document.getElementById("sj-address");
const searchEngine = document.getElementById("sj-search-engine");

const error = document.getElementById("sj-error");
const errorCode = document.getElementById("sj-error-code");

// Browser toolbar
const urlbarForm = document.getElementById("urlbar-form");
const urlbar = document.getElementById("sj-urlbar");

const backBtn = document.getElementById("back-btn");
const forwardBtn = document.getElementById("forward-btn");
const reloadBtn = document.getElementById("reload-btn");
const homeBtn = document.getElementById("home-btn");

// Initialize Scramjet v1.1.0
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

// Display error
function showError(message) {
  errorCode.textContent = message;
  error.style.display = "block";
}

// Update address bar from Scramjet Frame URL
function updateAddressBar() {
  if (!browsingFrame) return;

  try {
    const currentURL = browsingFrame.url;

    if (!currentURL) return;

    urlbar.value = String(currentURL);
    address.value = String(currentURL);

    backBtn.disabled = false;
    forwardBtn.disabled = false;

  } catch (err) {
    console.warn("Unable to read current URL:", err);
  }
}

// Listen for URL changes
function setupNavigationListener() {
  if (!browsingFrame) return;

  browsingFrame.addEventListener("urlchange", () => {
    updateAddressBar();
  });
}

// Configure proxy transport
async function setupTransport() {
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
}

// Create browser frame
function createBrowserFrame() {
  if (browsingFrame) return;

  browsingFrame = scramjet.createFrame();

  browsingFrame.frame.id = "sj-frame";

  document.body.appendChild(browsingFrame.frame);

  setupNavigationListener();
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
    showError("Invalid website address.");
    return;
  }

  isLoading = true;

  try {
    await setupTransport();

    createBrowserFrame();

    document.body.classList.add("browsing");

    urlbar.value = url;

    browsingFrame.go(url);

    // Initial URL display
    updateAddressBar();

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

// Address bar navigation
urlbarForm.addEventListener("submit", (event) => {
  event.preventDefault();
  openWebsite(urlbar.value);
});

// Back
backBtn.addEventListener("click", () => {
  if (!browsingFrame) return;

  browsingFrame.back();

  setTimeout(updateAddressBar, 300);
});

// Forward
forwardBtn.addEventListener("click", () => {
  if (!browsingFrame) return;

  browsingFrame.forward();

  setTimeout(updateAddressBar, 300);
});

// Reload
reloadBtn.addEventListener("click", () => {
  if (!browsingFrame) return;

  browsingFrame.reload();
});

// Home
homeBtn.addEventListener("click", () => {
  if (browsingFrame) {
    browsingFrame.frame.remove();
    browsingFrame = null;
  }

  urlbar.value = "";

  backBtn.disabled = true;
  forwardBtn.disabled = true;

  document.body.classList.remove("browsing");
});

// Quick links
document.querySelectorAll("[data-url]").forEach((link) => {
  link.addEventListener("click", (event) => {
    event.preventDefault();

    address.value = link.dataset.url;

    openWebsite(address.value);
  });
});
