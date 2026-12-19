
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

// Initialize BareMux
const connection = new BareMux.BareMuxConnection(
  "/baremux/worker.js"
);

let browsingFrame = null;
let isLoading = false;

// Detect official YouTube domains
function isYouTubeURL(value) {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();

    return (
      host === "youtube.com" ||
      host.endsWith(".youtube.com") ||
      host === "youtu.be" ||
      host === "youtube-nocookie.com" ||
      host.endsWith(".youtube-nocookie.com")
    );
  } catch {
    return false;
  }
}

// Open website
async function openWebsite() {
  if (isLoading) return;

  const input = address.value.trim();

  if (!input) return;

  errorCode.textContent = "";
  error.style.display = "none";

  // Resolve URL before choosing the browsing method
  const url = search(input, searchEngine.value);

  // YouTube: bypass Scramjet and use official website
  if (isYouTubeURL(url)) {
    const tab = window.open(url, "_blank");

    if (tab) {
      try {
        tab.opener = null;
      } catch {}
    } else {
      // Fallback if browser blocks the new tab
      window.location.assign(url);
    }

    return;
  }

  // Normal websites: use Scramjet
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
    }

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
