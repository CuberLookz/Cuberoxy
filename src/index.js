
"use strict";

import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { hostname } from "node:os";
import {
  createHmac,
  randomBytes,
  timingSafeEqual
} from "node:crypto";

import { server as wisp, logging } from "@mercuryworkshop/wisp-js/server";
import Fastify from "fastify";
import fastifyStatic from "@fastify/static";

import { scramjetPath } from "@mercuryworkshop/scramjet/path";
import { libcurlPath } from "@mercuryworkshop/libcurl-transport";
import { baremuxPath } from "@mercuryworkshop/bare-mux/node";

const publicPath = fileURLToPath(
  new URL("../public/", import.meta.url)
);

const PASSWORD = process.env.CUBEROXY_PASSWORD;
const SESSION_SECRET = process.env.SESSION_SECRET;

if (!PASSWORD || PASSWORD.length < 12) {
  throw new Error("CUBEROXY_PASSWORD must be at least 12 characters.");
}

if (!SESSION_SECRET || SESSION_SECRET.length < 32) {
  throw new Error("SESSION_SECRET must be at least 32 characters.");
}

const PRIVATE_SESSION_MS = 12 * 60 * 60 * 1000;
const GUEST_SESSION_MS = 30 * 60 * 1000;
const COOKIE_NAME = "cuberoxy_session";
const PRODUCTION = process.env.NODE_ENV === "production";

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));

  return left.length === right.length &&
    timingSafeEqual(left, right);
}

// Signed role-based sessions
function createSession(role) {
  const duration = role === "guest"
    ? GUEST_SESSION_MS
    : PRIVATE_SESSION_MS;

  const expires = Date.now() + duration;
  const nonce = randomBytes(16).toString("hex");

  const payload = `${role}.${expires}.${nonce}`;

  const signature = createHmac("sha256", SESSION_SECRET)
    .update(payload)
    .digest("hex");

  return {
    token: `${payload}.${signature}`,
    duration
  };
}

function getSession(cookieHeader = "") {
  const cookie = cookieHeader
    .split(";")
    .map(v => v.trim())
    .find(v => v.startsWith(COOKIE_NAME + "="));

  if (!cookie) return null;

  const parts = cookie.slice(COOKIE_NAME.length + 1).split(".");

  if (parts.length !== 4) return null;

  const [role, expiry, nonce, signature] = parts;

  if (!["private", "guest"].includes(role)) return null;
  if (!/^\d+$/.test(expiry)) return null;
  if (Date.now() >= Number(expiry)) return null;
  if (!/^[a-f0-9]{32}$/i.test(nonce)) return null;
  if (!/^[a-f0-9]{64}$/i.test(signature)) return null;

  const payload = `${role}.${expiry}.${nonce}`;

  const expected = createHmac("sha256", SESSION_SECRET)
    .update(payload)
    .digest("hex");

  if (!safeEqual(signature, expected)) return null;

  return { role, expires: Number(expiry) };
}

function setSessionCookie(reply, session) {
  const cookie = [
    `${COOKIE_NAME}=${session.token}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Strict",
    `Max-Age=${Math.floor(session.duration / 1000)}`,
    ...(PRODUCTION ? ["Secure"] : [])
  ].join("; ");

  reply.header("Set-Cookie", cookie);
}

function clearSession(reply) {
  reply.header(
    "Set-Cookie",
    `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${PRODUCTION ? "; Secure" : ""}`
  );
}

function sameOrigin(request) {
  const origin = request.headers.origin;

  if (!origin || !request.headers.host) return false;

  try {
    return new URL(origin).host === request.headers.host;
  } catch {
    return false;
  }
}

// Basic in-memory rate limiter
const loginAttempts = new Map();
const guestAttempts = new Map();

function checkLimit(store, ip, max, windowMs) {
  const now = Date.now();
  let entry = store.get(ip);

  if (!entry || now - entry.start >= windowMs) {
    entry = { count: 0, start: now };
    store.set(ip, entry);
  }

  entry.count++;

  // Prevent unlimited map growth
  if (store.size > 10000) {
    for (const [key, value] of store) {
      if (now - value.start >= windowMs) {
        store.delete(key);
      }
    }
  }

  return entry.count <= max;
}

logging.set_level(logging.NONE);

// Wisp configuration
Object.assign(wisp.options, {
  allow_upd_streams: false,
  hostname_blacklist: [/example\.com/],
  dns_servers: ["1.1.1.3", "1.0.0.3"]
});

// Private access page
const loginPage = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#090a0d">
<title>Cuberoxy — Private Access</title>
<style>
*{box-sizing:border-box}
body{
margin:0;min-height:100vh;display:grid;place-items:center;
padding:24px;background:#090a0d;color:#f5f5f7;
font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif
}
.card{
width:min(100%,390px);padding:38px 28px;
background:#13151c;border:1px solid #292c36;
border-radius:24px;text-align:center
}
.logo{
width:48px;height:48px;margin:0 auto 22px;
display:grid;place-items:center;border-radius:15px;
background:linear-gradient(135deg,#aabaff,#687ce8);
color:#090a0d;font-size:27px;font-weight:800
}
h1{font-size:29px;letter-spacing:-1px;margin:0 0 10px}
p{color:#9095a3;font-size:14px;line-height:1.6}
input{
width:100%;padding:16px;margin-top:22px;
background:#090a0d;border:1px solid #343744;
border-radius:12px;color:white;font-size:15px
}
button{
width:100%;margin-top:14px;padding:16px;
border:0;border-radius:12px;background:#aabaff;
color:#101321;font-weight:700;font-size:15px;
cursor:pointer
}
.guest{
background:transparent;color:white;
border:1px solid #454b5a
}
button:disabled{opacity:.6}
#error{color:#ff8585;min-height:22px;font-size:13px}
small{color:#737987;display:block;margin-top:22px}
</style>
</head>
<body>
<main class="card">
<div class="logo">C</div>
<h1>Welcome to Cuberoxy.</h1>
<p>Your web, your space.</p>

<form id="login">
<input id="password" type="password"
placeholder="Enter access password"
autocomplete="current-password" required maxlength="1024">
<button id="loginBtn" type="submit">Unlock Cuberoxy →</button>
</form>

<div id="error"></div>

<div style="display:flex;align-items:center;gap:12px;margin-top:18px;color:#737987">
<span style="height:1px;background:#343744;flex:1"></span>
OR
<span style="height:1px;background:#343744;flex:1"></span>
</div>

<button class="guest" id="guestBtn" type="button">
Continue as Guest →
</button>

<small>Private login · Temporary guest access</small>
</main>

<script>
const form=document.getElementById("login");
const password=document.getElementById("password");
const error=document.getElementById("error");
const loginBtn=document.getElementById("loginBtn");
const guestBtn=document.getElementById("guestBtn");

async function sendAccess(endpoint,body){
  loginBtn.disabled=true;
  guestBtn.disabled=true;
  error.textContent="Verifying access...";

  try{
    const response=await fetch(endpoint,{
      method:"POST",
      credentials:"same-origin",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify(body)
    });

    const data=await response.json();

    if(!response.ok){
      error.textContent=data.message||"Access denied.";
      return;
    }

    location.replace("/");
  }catch(e){
    error.textContent="Connection error. Please try again.";
  }finally{
    loginBtn.disabled=false;
    guestBtn.disabled=false;
  }
}

form.addEventListener("submit",event=>{
  event.preventDefault();
  sendAccess("/api/login",{password:password.value});
});

guestBtn.addEventListener("click",()=>{
  sendAccess("/api/guest",{});
});
</script>
</body>
</html>`;

// Fastify server
const fastify = Fastify({
  logger: false,

  // Do not trust arbitrary forwarded IP headers.
  trustProxy: false,

  serverFactory: (handler) => {
    return createServer()
      .on("request", (req, res) => {
        res.setHeader(
          "Cross-Origin-Opener-Policy",
          "same-origin"
        );

        res.setHeader(
          "Cross-Origin-Embedder-Policy",
          "require-corp"
        );

        // YouTube player compatibility
        res.setHeader(
          "Referrer-Policy",
          "strict-origin-when-cross-origin"
        );

        handler(req, res);
      })
      .on("upgrade", (req, socket, head) => {
        let pathname;

        try {
          pathname = new URL(
            req.url,
            `http://${req.headers.host}`
          ).pathname;
        } catch {
          socket.destroy();
          return;
        }

        const origin = req.headers.origin;
        let validOrigin = false;

        try {
          validOrigin =
            !!origin &&
            new URL(origin).host === req.headers.host;
        } catch {}

        const session = getSession(req.headers.cookie || "");

        if (
          pathname !== "/wisp/" ||
          !validOrigin ||
          !session
        ) {
          socket.end(
            "HTTP/1.1 401 Unauthorized\r\n" +
            "Connection: close\r\n\r\n"
          );
          return;
        }

        wisp.routeRequest(req, socket, head);
      });
  }
});

// Protect all HTTP resources
fastify.addHook("onRequest", async (request, reply) => {
  const pathname = new URL(
    request.raw.url,
    "http://localhost"
  ).pathname;

  reply.header("Cache-Control", "no-store");

  if (
    pathname === "/login" ||
    pathname === "/api/login" ||
    pathname === "/api/guest"
  ) {
    return;
  }

  if (pathname === "/api/logout") {
    return;
  }

  if (!getSession(request.headers.cookie || "")) {
    if (pathname.startsWith("/api/")) {
      return reply.code(401).send({
        message: "Authentication required."
      });
    }

    return reply.redirect("/login");
  }
});

// Login page
fastify.get("/login", async (request, reply) => {
  if (getSession(request.headers.cookie || "")) {
    return reply.redirect("/");
  }

  return reply.type("text/html").send(loginPage);
});

// Password login
fastify.post("/api/login", async (request, reply) => {
  if (!sameOrigin(request)) {
    return reply.code(403).send({
      message: "Invalid request origin."
    });
  }

  const ip = request.ip;

  if (!checkLimit(loginAttempts, ip, 5, 15 * 60 * 1000)) {
    return reply.code(429).send({
      message: "Too many attempts. Try again later."
    });
  }

  const submitted = request.body?.password;

  if (
    typeof submitted !== "string" ||
    submitted.length > 1024 ||
    !safeEqual(submitted, PASSWORD)
  ) {
    return reply.code(401).send({
      message: "Incorrect password."
    });
  }

  loginAttempts.delete(ip);

  const session = createSession("private");
  setSessionCookie(reply, session);

  return reply.send({ success: true, role: "private" });
});

// Guest access
fastify.post("/api/guest", async (request, reply) => {
  if (!sameOrigin(request)) {
    return reply.code(403).send({
      message: "Invalid request origin."
    });
  }

  // Maximum 3 guest sessions per IP per hour
  if (!checkLimit(guestAttempts, request.ip, 3, 60 * 60 * 1000)) {
    return reply.code(429).send({
      message: "Guest limit reached. Try again later."
    });
  }

  const session = createSession("guest");
  setSessionCookie(reply, session);

  return reply.send({ success: true, role: "guest" });
});

// Logout
fastify.post("/api/logout", async (request, reply) => {
  if (!sameOrigin(request)) {
    return reply.code(403).send({
      message: "Invalid request origin."
    });
  }

  clearSession(reply);

  return reply.send({ success: true });
});

// Serve protected homepage
fastify.register(fastifyStatic, {
  root: publicPath,
  decorateReply: true
});

// Serve protected Scramjet resources
fastify.register(fastifyStatic, {
  root: scramjetPath,
  prefix: "/scram/",
  decorateReply: false
});

fastify.register(fastifyStatic, {
  root: libcurlPath,
  prefix: "/libcurl/",
  decorateReply: false
});

fastify.register(fastifyStatic, {
  root: baremuxPath,
  prefix: "/baremux/",
  decorateReply: false
});

fastify.setNotFoundHandler((request, reply) => {
  return reply.code(404).type("text/plain").send("Not found");
});

// Start server
const port = Number.parseInt(process.env.PORT || "8080", 10);

fastify.listen({
  port,
  host: "0.0.0.0"
}).then(() => {
  console.log("Cuberoxy private server started.");
  console.log(`Listening on port ${port}`);
  console.log(`Hostname: ${hostname()}`);
}).catch(error => {
  console.error(error);
  process.exit(1);
});

// Graceful shutdown
async function shutdown() {
  console.log("Closing Cuberoxy server...");
  await fastify.close();
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
