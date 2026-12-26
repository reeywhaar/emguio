#!/usr/bin/env node
//
// Regenerate the README screenshots.
//
//   npm --prefix web run screenshots
//
// Builds the frontend and a Linux binary, and starts in Docker a mail server holding seed.mjs's
// mail as imap.example.com, a stand-in that answers as smtp.example.com and publishes their
// settings as autoconfig.example.com, and an emguio on an empty data directory. Then walks the install in headless Chromium over the
// DevTools protocol — the invitation, the mail account, the mail — and what a user does with it
// after, and overwrites the PNGs in docs/screenshots. Everything it starts is stopped on the way out.
//
//   SCALE=2      device pixels per CSS pixel
//   THEME=light  or dark
//   OUT=dir      where the PNGs land, so a look at dark need not overwrite the committed set
//   ONLY=a,b     just these shots
//   NOTES=0      without the notes
//   TIMEOUT=30   seconds a shot may take before the run gives up, cleaning up as it goes
//
// Needs go, node, docker, openssl and Chromium or Chrome.
import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { crc32, inflateSync } from "node:zlib";

import { Browser, findChromium, waitFor } from "../cdp.mjs";
import { fill, Imap } from "../mail.mjs";
import {
  account,
  folders,
  mail,
  messages,
  now,
  opened,
  others,
} from "./seed.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..", "..", "..");
const work = mkdtempSync(join(tmpdir(), "emguio-shots-"));

const SCALE = Number(process.env.SCALE ?? 2);
const THEME = process.env.THEME ?? "light";
const OUT = process.env.OUT ?? join(root, "docs", "screenshots");
const ONLY = (process.env.ONLY ?? "").split(",").filter(Boolean);
const NOTES = process.env.NOTES !== "0";
const TIMEOUT = Number(process.env.TIMEOUT ?? 30);

const DOVECOT = "dovecot/dovecot:latest";
const NODE = "node:26-alpine";
const ALPINE = "alpine:3";
// Names for what is started here, unique to the run so two never trip over each other.
const name = `emguio-shots-${randomBytes(3).toString("hex")}`;

const started = [];
let network = false;
let browser;
function cleanup() {
  browser?.close();
  for (const container of started)
    spawnSync("docker", ["rm", "-f", "-v", container], { stdio: "ignore" });
  if (network)
    spawnSync("docker", ["network", "rm", name], { stdio: "ignore" });
  // Chromium is still writing its profile as it exits.
  rmSync(work, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 300,
  });
}
process.on("exit", cleanup);
process.on("SIGINT", () => process.exit(1));
process.on("SIGTERM", () => process.exit(1));

const step = (message) => console.log(`==> ${message}`);
function die(message, detail) {
  console.error(message);
  if (detail) console.error(detail);
  process.exit(1);
}

function run(command, args, options = {}) {
  try {
    return execFileSync(command, args, {
      stdio: "pipe",
      encoding: "utf8",
      ...options,
    });
  } catch (err) {
    die(
      `${command} ${args.join(" ")} failed`,
      [err.stdout, err.stderr].join("\n"),
    );
  }
}
const docker = (...args) => run("docker", args).trim();

// --- build ---------------------------------------------------------------------------------

const chromium = findChromium();
if (!chromium) die("no Chromium or Chrome found; set CHROMIUM");
docker("version", "--format", "{{.Server.Version}}");

step("building the frontend");
if (!existsSync(join(root, "web", "node_modules")))
  run("npm", ["ci"], { cwd: join(root, "web") });
run("npm", ["run", "build"], { cwd: join(root, "web") });

// For the Linux Docker runs, whatever this machine is: on macOS a binary of its own trusts only
// the system's certificates, and this mail server's are made up a moment from now.
step("building the binary");
const app = join(work, "app");
mkdirSync(join(app, "web"), { recursive: true });
run("go", ["build", "-trimpath", "-o", join(app, "emguio"), "."], {
  cwd: root,
  env: {
    ...process.env,
    GOOS: "linux",
    GOARCH: docker("version", "--format", "{{.Server.Arch}}"),
    CGO_ENABLED: "0",
  },
});
cpSync(join(root, "web", "dist"), join(app, "web", "dist"), {
  recursive: true,
});

// --- example.com -----------------------------------------------------------------------------

step("making certificates for example.com");
const certs = join(work, "certs");
mkdirSync(certs);
const openssl = (...args) => run("openssl", args, { cwd: certs });
openssl(
  "req",
  "-x509",
  "-newkey",
  "rsa:2048",
  "-nodes",
  "-days",
  "2",
  "-subj",
  "/CN=emguio screenshots",
  "-addext",
  "basicConstraints=critical,CA:TRUE",
  "-addext",
  "keyUsage=critical,keyCertSign",
  "-keyout",
  "ca.key",
  "-out",
  "ca.pem",
);
openssl(
  "req",
  "-newkey",
  "rsa:2048",
  "-nodes",
  "-subj",
  "/CN=imap.example.com",
  "-keyout",
  "host.key",
  "-out",
  "host.csr",
);
writeFileSync(
  join(certs, "host.ext"),
  "subjectAltName=DNS:imap.example.com,DNS:smtp.example.com,DNS:autoconfig.example.com\n",
);
openssl(
  "x509",
  "-req",
  "-days",
  "2",
  "-in",
  "host.csr",
  "-CA",
  "ca.pem",
  "-CAkey",
  "ca.key",
  "-CAcreateserial",
  "-extfile",
  "host.ext",
  "-out",
  "host.pem",
);
// Read inside the containers by users that are not this one.
for (const file of ["ca.pem", "host.pem", "host.key"])
  chmodSync(join(certs, file), 0o644);

step("starting the mail server");
docker("network", "create", name);
network = true;
// The usual port rather than the image's own, so the account's settings read as anybody's.
writeFileSync(
  join(work, "ports.conf"),
  `service imap-login {
  inet_listener imaps {
    port = 993
  }
}
`,
);
const container = (role, image, options, command = []) => {
  const id = `${name}-${role}`;
  started.push(id);
  docker(
    "run",
    "-d",
    "--name",
    id,
    "--network",
    name,
    ...options,
    image,
    ...command,
  );
  return id;
};
const mailserver = container("mail", DOVECOT, [
  "-e",
  `USER_PASSWORD=${mail.password}`,
  "--sysctl",
  "net.ipv4.ip_unprivileged_port_start=0",
  "-v",
  `${join(certs, "host.pem")}:/etc/dovecot/ssl/tls.crt:ro`,
  "-v",
  `${join(certs, "host.key")}:/etc/dovecot/ssl/tls.key:ro`,
  "-v",
  `${join(work, "ports.conf")}:/etc/dovecot/conf.d/shots.conf:ro`,
  "-p",
  "127.0.0.1::993",
]);

// What a provider publishes for Thunderbird, which is the first place emguio looks; and the
// outgoing server it names, as far as a test of it goes: greeted, signed in to, left. Dovecot's
// own has nowhere to relay to, and says so as an internal error.
const settings = join(work, "autoconfig");
mkdirSync(settings);
cpSync(join(certs, "host.pem"), join(settings, "host.pem"));
cpSync(join(certs, "host.key"), join(settings, "host.key"));
writeFileSync(
  join(settings, "config-v1.1.xml"),
  `<?xml version="1.0"?>
<clientConfig version="1.1">
  <emailProvider id="example.com">
    <domain>example.com</domain>
    <incomingServer type="imap">
      <hostname>imap.example.com</hostname>
      <port>993</port>
      <socketType>SSL</socketType>
      <username>%EMAILADDRESS%</username>
      <authentication>password-cleartext</authentication>
    </incomingServer>
    <outgoingServer type="smtp">
      <hostname>smtp.example.com</hostname>
      <port>465</port>
      <socketType>SSL</socketType>
      <username>%EMAILADDRESS%</username>
      <authentication>password-cleartext</authentication>
    </outgoingServer>
  </emailProvider>
</clientConfig>
`,
);
writeFileSync(
  join(settings, "serve.mjs"),
  `import { createServer } from "node:https";
import { createServer as tls } from "node:tls";
import { readFileSync } from "node:fs";
const keys = { cert: readFileSync("/srv/host.pem"), key: readFileSync("/srv/host.key") };
const xml = readFileSync("/srv/config-v1.1.xml");
createServer(keys, (req, res) => {
  if (req.url !== "/mail/config-v1.1.xml") return res.writeHead(404).end();
  res.writeHead(200, { "Content-Type": "text/xml" }).end(xml);
}).listen(443);
tls(keys, (socket) => {
  const say = (line) => socket.write(line + "\\r\\n");
  // What the next line is: a command, or a step of signing in.
  let expect = "command";
  let buffer = "";
  say("220 smtp.example.com ESMTP");
  socket.on("data", (chunk) => {
    buffer += chunk;
    for (let at; (at = buffer.indexOf("\\r\\n")) >= 0; ) {
      const line = buffer.slice(0, at);
      buffer = buffer.slice(at + 2);
      const [verb = "", kind = "", initial] = line.toUpperCase().split(" ");
      if (expect === "username") {
        expect = "password";
        say("334 UGFzc3dvcmQ6");
      } else if (expect !== "command") {
        expect = "command";
        say("235 2.7.0 Signed in");
      } else if (verb === "EHLO") say("250-smtp.example.com\\r\\n250 AUTH PLAIN LOGIN");
      else if (verb === "AUTH" && kind === "LOGIN") {
        expect = "username";
        say("334 VXNlcm5hbWU6");
      } else if (verb === "AUTH" && initial) say("235 2.7.0 Signed in");
      else if (verb === "AUTH") {
        expect = "plain";
        say("334 ");
      } else if (verb === "QUIT") {
        say("221 2.0.0 Bye");
        socket.end();
      } else say("250 2.0.0 OK");
    }
  });
}).listen(465);
`,
);
const autoconfig = container(
  "autoconfig",
  NODE,
  ["-v", `${settings}:/srv:ro`],
  ["node", "/srv/serve.mjs"],
);

const address = (id) =>
  docker(
    "inspect",
    "-f",
    "{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}",
    id,
  );
const subnet = docker(
  "network",
  "inspect",
  name,
  "-f",
  "{{range .IPAM.Config}}{{.Subnet}}{{end}}",
);

// --- emguio ----------------------------------------------------------------------------------

step("starting emguio");
const port = await free();
const BASE = `http://127.0.0.1:${port}`;
const data = join(work, "data");
mkdirSync(data);
const emguio = container(
  "emguio",
  ALPINE,
  [
    "--user",
    `${process.getuid()}:${process.getgid()}`,
    // Nothing outside resolves: example.com is these containers, and nobody else's settings are
    // looked up instead.
    "--dns",
    "127.0.0.1",
    "--add-host",
    `imap.example.com:${address(mailserver)}`,
    "--add-host",
    `smtp.example.com:${address(autoconfig)}`,
    "--add-host",
    `autoconfig.example.com:${address(autoconfig)}`,
    "-p",
    `127.0.0.1:${port}:80`,
    "-v",
    `${app}:/app:ro`,
    "-v",
    `${data}:/data`,
    "-v",
    `${join(certs, "ca.pem")}:/ca.pem:ro`,
    "-w",
    "/app",
    "-e",
    `EMGUIO_PUBLIC_URL=${BASE}`,
    "-e",
    "EMGUIO_DATA_DIR=/data",
    "-e",
    `EMGUIO_ALLOW_NETWORKS=${subnet}`,
    "-e",
    "SSL_CERT_FILE=/ca.pem",
  ],
  ["/app/emguio", "serve"],
);

// An empty database means nobody can sign in, so serve prints the one way in.
const logs = () =>
  spawnSync("docker", ["logs", emguio], { encoding: "utf8" }).output.join("");
const invite = await waitFor(
  () => /\/invite\/([A-Za-z0-9_-]+)/.exec(logs())?.[1],
).catch(() => die("emguio printed no invitation", logs()));

// --- the mail ---------------------------------------------------------------------------------

step("filling the mailbox");
const imapPort = Number(docker("port", mailserver, "993").split(":").pop());
const imap = await waitFor(() =>
  Imap.open({
    port: imapPort,
    servername: "imap.example.com",
    ca: readFileSync(join(certs, "ca.pem")),
  }),
).catch(() => die("the mail server did not answer", logs()));
const moment = Date.parse(now);
const keyed = Object.fromEntries(messages.map((m) => [m.key, m]));
await fill(imap, mail, {
  folders,
  messages,
  now: moment,
  domain: "screenshots.example",
}).catch((err) => die(err.message));
imap.close();
// One sign-in a connection.
for (const other of others) {
  const each = await Imap.open({
    port: imapPort,
    servername: "imap.example.com",
    ca: readFileSync(join(certs, "ca.pem")),
  }).catch(() => die("the mail server did not answer", logs()));
  await fill(
    each,
    { email: other.email, name: mail.name, password: mail.password },
    {
      folders: [],
      messages: other.messages,
      now: moment,
      domain: "screenshots.example",
    },
  ).catch((err) => die(err.message));
  each.close();
}

/** A port nothing on this machine is listening on, a moment ago. */
function free() {
  return new Promise((done) => {
    const probe = createServer().listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => done(port));
    });
  });
}

// --- the browser -----------------------------------------------------------------------------

browser = await Browser.launch({
  chromium,
  // Not a fixed one: another browser already on it would be driven instead, and its own work
  // would push this page to the back.
  port: await free(),
  profile: join(work, "chrome"),
  base: BASE,
});
await browser.scheme(THEME);
await browser.send("Emulation.setTimezoneOverride", { timezoneId: "UTC" });
await browser.send("Emulation.setLocaleOverride", { locale: "en-US" });
// The page's clock starts at the seed's moment, so the dates it draws are the same on every run.
// The server's own times are now, which is later: a time ahead of the page reads "just now".
await browser.send("Page.addScriptToEvaluateOnNewDocument", {
  source: `(() => {
    const Real = Date;
    const shift = ${moment} - Real.now();
    globalThis.Date = class extends Real {
      constructor(...args) {
        if (args.length === 0) super(Real.now() + shift);
        else super(...args);
      }
      static now() {
        return Real.now() + shift;
      }
    };
  })()`,
});
// Without the Headless, which is what a list of browsers would otherwise name.
const agent = (await browser.eval("navigator.userAgent")).replace(
  "HeadlessChrome",
  "Chrome",
);
await browser.send("Emulation.setUserAgentOverride", { userAgent: agent });

/** One call as the signed-in user. Any failure ends the run. */
/** What the API answers the browser's user: a GET, or a POST of body. */
async function api(path, body) {
  const { cookies } = await browser.send("Network.getCookies", {
    urls: [BASE],
  });
  const cookie = cookies.find((c) => c.name === "emguio_auth")?.value;
  if (!cookie) die("not signed in");
  const method = body === undefined ? "GET" : "POST";
  const res = await fetch(BASE + path, {
    method,
    headers: {
      Cookie: `emguio_auth=${cookie}`,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) die(`${method} ${path} answered ${res.status}`, text);
  return JSON.parse(text);
}

// --- the shots -----------------------------------------------------------------------------

/** What the shot under way is waiting for, which is what it says when it runs out of time. */
let awaiting = "";

/** Polls f until it holds, saying what for. The shot's own time limit is what ends it. */
function until(what, f) {
  awaiting = what;
  return waitFor(f, TIMEOUT * 4);
}

/**
 * Everything drawn: fonts in, pictures decoded, nothing still loading or underway on the mail
 * server, and the dialog's entrance over.
 */
async function settled() {
  await until("the fonts", () =>
    browser.eval("document.fonts.ready.then(() => true)"),
  );
  await until("what is loading", () =>
    browser.eval(`document.querySelector(".dummy") === null`),
  );
  // Quiet for a second: work on the mail server comes in runs, a moment apart.
  const idle = () =>
    browser.eval(`document.querySelector('[class*="animate-spin"]') === null`);
  await until("work on the mail server to end", idle);
  await sleep(1000);
  await until("work on the mail server to end", idle);
  await until("the pictures to decode", () =>
    browser.eval(
      "[...document.images].every((i) => i.complete && i.naturalWidth > 0)",
    ),
  );
  await sleep(400);
}

const click = (selector, text) =>
  browser.eval(`(() => {
    const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find((e) => e.textContent.trim() === ${JSON.stringify(text)});
    if (!el) throw new Error("nothing to click: " + ${JSON.stringify(text)});
    el.click();
    return true;
  })()`);

/** The field a label names, as an expression, inside scope. */
const field = (label, scope = "document") =>
  `[...${scope}.querySelectorAll("label")].find((l) => l.querySelector("span")?.textContent.trim() === ${JSON.stringify(label)})?.querySelector("input, select, textarea")`;

/** Typed, as a person would, into the field: React hears it as input. */
async function type(expression, text) {
  await browser.eval(`(${expression}.focus(), true)`);
  await browser.send("Input.insertText", { text });
}

/** The region an element takes with its notes, and a margin, inside the window. */
const around = (selector, margin = 16) =>
  browser.eval(`(() => {
    const rects = [document.querySelector(${JSON.stringify(selector)}), ...document.querySelectorAll("[data-note]")]
      .map((el) => el.getBoundingClientRect());
    const x = Math.max(0, Math.min(...rects.map((r) => r.left)) - ${margin});
    const y = Math.max(0, Math.min(...rects.map((r) => r.top)) - ${margin});
    const right = Math.min(innerWidth, Math.max(...rects.map((r) => r.right)) + ${margin});
    const bottom = Math.min(innerHeight, Math.max(...rects.map((r) => r.bottom)) + ${margin});
    return { x, y, width: right - x, height: bottom - y };
  })()`);

/**
 * Popovers over the page, each pointing at what it explains.
 *
 * A note is { at, text?, tight?, say, side, dx?, dy?, width? }: at is a selector, and text picks
 * the one whose words include it. The popover goes on that side of it, nudged by dx and dy, with
 * an arrow on the edge facing it; side "over" sits on it without one. Shown as a popover, because
 * a dialog is in the top layer and anything else is drawn under it.
 */
const annotate = (notes) =>
  browser.eval(`(() => {
    const notes = ${JSON.stringify(notes)};
    const dark = matchMedia("(prefers-color-scheme: dark)").matches;
    const ground = dark ? "#f4f4f5" : "#1d1d20", ink = dark ? "#18181b" : "#fafafa";
    const host = document.createElement("div");
    host.popover = "manual";
    host.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;margin:0;padding:0;border:0;background:none;overflow:visible;pointer-events:none";
    document.body.append(host);
    host.showPopover();
    for (const n of notes) {
      const target = [...document.querySelectorAll(n.at)].find((el) => !n.text || el.textContent.includes(n.text));
      if (!target) throw new Error("no " + n.at + (n.text ? " saying " + n.text : ""));
      // tight measures the words rather than the box, for a line whose box is the whole width:
      // the text that says them, or the element's first.
      let r = target.getBoundingClientRect();
      if (n.tight) {
        const walk = document.createTreeWalker(target, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = walk.nextNode()) && !(node.textContent.trim() && (!n.text || node.textContent.includes(n.text))));
        const range = document.createRange();
        range.selectNodeContents(node ?? target);
        r = range.getBoundingClientRect();
      }
      const box = document.createElement("div");
      box.dataset.note = "";
      box.textContent = n.say;
      box.style.cssText = "position:absolute;max-width:" + (n.width ?? 240) + "px;padding:7px 11px;border-radius:9px;" +
        "background:" + ground + ";color:" + ink + ";font:500 13px/1.35 system-ui,sans-serif;" +
        "box-shadow:0 1px 2px rgb(0 0 0 / 0.12),0 8px 24px rgb(0 0 0 / 0.18)";
      host.append(box);
      const b = box.getBoundingClientRect();
      const gap = 10;
      let x = { right: r.right + gap, left: r.left - gap - b.width }[n.side] ?? r.left + r.width / 2 - b.width / 2;
      let y = { below: r.bottom + gap, above: r.top - gap - b.height }[n.side] ?? r.top + r.height / 2 - b.height / 2;
      x = Math.min(innerWidth - b.width - 10, Math.max(10, x + (n.dx ?? 0)));
      y = Math.min(innerHeight - b.height - 10, Math.max(10, y + (n.dy ?? 0)));
      box.style.left = x + "px";
      box.style.top = y + "px";
      if (n.side === "over") continue;
      // A square turned half over, on the edge that faces the target and level with its middle.
      const arrow = document.createElement("div");
      const along = (from, size, mid) => Math.min(size - 14, Math.max(14, mid - from));
      const horizontal = n.side === "right" || n.side === "left";
      const at = horizontal ? along(y, b.height, r.top + r.height / 2) : along(x, b.width, r.left + r.width / 2);
      arrow.style.cssText = "position:absolute;width:10px;height:10px;background:" + ground + ";transform:rotate(45deg);" +
        (horizontal ? "top:" + (at - 5) + "px;" + (n.side === "right" ? "left:-4px" : "right:-4px")
                    : "left:" + (at - 5) + "px;" + (n.side === "below" ? "top:-4px" : "bottom:-4px"));
      box.append(arrow);
    }
    return true;
  })()`);

/**
 * Everything at rest: the caret hidden and every transition and animation finished, which would
 * otherwise differ from run to run.
 */
const still = () =>
  browser.eval(`(() => {
    const style = document.createElement("style");
    style.textContent =
      "*, ::before, ::after { caret-color: transparent !important; transition: none !important; }";
    document.head.append(style);
    // One that never ends cannot be finished: it is drawn as it starts.
    for (const animation of document.getAnimations()) {
      if (animation.effect?.getComputedTiming().endTime === Infinity) animation.cancel();
      else animation.finish();
    }
    return new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))));
  })()`);

/** The other theme from the run's, which some pictures show beside it. */
const OTHER = THEME === "dark" ? "light" : "dark";

/** The page as it is, drawn in the other theme as the header's switch draws it, then back. */
async function inOther() {
  const draw = async (scheme, shown) => {
    await browser.eval(
      `(dispatchEvent(new CustomEvent("schemechange", { detail: ${JSON.stringify(scheme)} })), true)`,
    );
    await until(`the ${shown} theme`, () =>
      browser.eval(
        `document.documentElement.dataset.scheme === ${JSON.stringify(shown)}`,
      ),
    );
    await still();
  };
  await draw(OTHER, OTHER);
  const png = await browser.png();
  await draw("system", THEME);
  return png;
}

/** A PNG as an image's address. */
const url = (png) => `data:image/png;base64,${png.toString("base64")}`;

/**
 * Pictures laid out into one by the page html, width by height CSS pixels, on nothing: what is
 * not drawn on is transparent. Each goes in at the scale it was taken, so it stays as sharp.
 */
async function laidOut(html, width, height) {
  await browser.load("about:blank");
  await browser.send("Emulation.setDefaultBackgroundColorOverride", {
    color: { r: 0, g: 0, b: 0, a: 0 },
  });
  await browser.viewport(width, height, SCALE);
  await browser.eval(
    `(document.documentElement.innerHTML = ${JSON.stringify(html)}, true)`,
  );
  await until("the pictures to decode", () =>
    browser.eval(
      "Promise.all([...document.images].map((i) => i.decode())).then(() => true)",
    ),
  );
  const png = await browser.png();
  await browser.send("Emulation.setDefaultBackgroundColorOverride", {});
  return png;
}

/** A picture's corners rounded, and a hairline round it that shows on light and dark alike. */
const framed = (radius) => `
  .frame { position: relative; overflow: hidden; border-radius: ${radius}px }
  .frame img { display: block; width: 100%; height: 100% }
  .frame::after { content: ""; position: absolute; inset: 0; border-radius: inherit;
    box-shadow: inset 0 0 0 1px rgb(128 128 128 / 0.4) }`;

/** Two pictures of one window, the run's theme and the other, split corner to corner. */
const split = (a, b, width, height) =>
  laidOut(
    `<head><style>body { margin: 0 } ${framed(12)}
      .frame { width: ${width}px; height: ${height}px }
      .frame img { position: absolute; inset: 0 }
      .frame .other { clip-path: polygon(58% 0, 100% 0, 100% 100%, 42% 100%) }
    </style></head><body><div class="frame"><img src="${url(a)}"><img class="other" src="${url(b)}"></div></body>`,
    width,
    height,
  );

/** Two pictures of a phone, side by side. */
const pair = (a, b, width, height) => {
  const gap = 48;
  return laidOut(
    `<head><style>body { margin: 0; display: flex; gap: ${gap}px } ${framed(28)}
      .frame { width: ${width}px; height: ${height}px }
    </style></head><body><div class="frame"><img src="${url(a)}"></div><div class="frame"><img src="${url(b)}"></div></body>`,
    width * 2 + gap,
    height,
  );
};

/**
 * A 4:3 region of one size round what the elements an expression finds take together, larger only
 * where they need it, so the pictures side by side in the README match. It stays inside what within
 * finds, or the window: a picture cut at the edge of a pane rather than through the next one.
 */
const tile = (elements, within = "[]", margin = 24) =>
  browser.eval(`(() => {
    const union = (els) => {
      const rects = els.map((el) => el.getBoundingClientRect());
      const left = Math.min(...rects.map((r) => r.left)), top = Math.min(...rects.map((r) => r.top));
      return { x: left, y: top, w: Math.max(...rects.map((r) => r.right)) - left, h: Math.max(...rects.map((r) => r.bottom)) - top };
    };
    const bounds = (${within}).length ? union(${within}) : { x: 0, y: 0, w: innerWidth, h: innerHeight };
    const u = union(${elements});
    const aspect = 4 / 3;
    let w = Math.max(704, u.w + 2 * ${margin}, (u.h + 2 * ${margin}) * aspect), h = w / aspect;
    let x = u.x + u.w / 2 - w / 2, y = u.y + u.h / 2 - h / 2;
    if (w > bounds.w) { y += (h - bounds.w / aspect) / 2; w = bounds.w; h = w / aspect; }
    if (h > bounds.h) { x += (w - bounds.h * aspect) / 2; h = bounds.h; w = h * aspect; }
    x = Math.min(Math.max(x, bounds.x), bounds.x + bounds.w - w);
    y = Math.min(Math.max(y, bounds.y), bounds.y + bounds.h - h);
    return { x: Math.round(x), y: Math.round(y), width: Math.round(w), height: Math.round(h) };
  })()`);

/** Inbox's list and the folders beside it, as an expression: what a picture of them stays in. */
const listAndFolders = `[document.querySelector("aside"), document.querySelector("ul[aria-label=Messages]").closest("section")]`;

/** Inbox open on a computer, with the message message open beside it if one is named. */
async function inbox(subject) {
  const config = (await api("/api/email-configs")).email_configs[0];
  const box = (
    await api(`/api/email-configs/${config.id}/mailboxes`)
  ).mailboxes.find((mb) => mb.special_use === "inbox");
  const open = subject
    ? (
        await api(
          `/api/email-configs/${config.id}/mailboxes/${box.id}/messages`,
        )
      ).messages.find((m) => m.subject === subject)
    : null;
  // From a blank page: the last shot's is often this same address, still at work.
  await browser.load("about:blank");
  await browser.open(`/c/${config.id}/${box.id}${open ? `/${open.id}` : ""}`);
  await until("Inbox's list", () =>
    browser.eval(
      `document.querySelectorAll("ul[aria-label=Messages] li").length > 4`,
    ),
  );
  if (open) {
    await until("the message to be read", () =>
      browser.eval(`!!document.querySelector("article h2")`),
    );
  }
}

/** Selection mode left as a person leaves it, and whatever a shot drew over the page taken off. */
async function doneSelecting() {
  await browser.eval(`(() => {
    for (const el of document.querySelectorAll("[data-shot]")) el.remove();
    document.querySelector("button[aria-label='Done selecting']")?.click();
    return true;
  })()`);
  await until("the selection to close", () =>
    browser.eval(
      `!document.querySelector("button[aria-label='Done selecting']")`,
    ),
  );
}

/** A row of Inbox's list, by its subject, as an expression. */
const row = (subject) =>
  `[...document.querySelectorAll("ul[aria-label=Messages] li")].find((li) => li.textContent.includes(${JSON.stringify(subject)}))`;

/** A folder down the side, by its name, as an expression. */
const folder = (name) =>
  `[...document.querySelectorAll("nav[aria-label=Folders] a")].find((a) => a.textContent.trim().startsWith(${JSON.stringify(name)}))`;

// The install, in order, then what a user does with the mail: each shot brings the page to a step
// and is taken there; then completes it, whether or not it was taken, since the next one starts
// where it left off. A shot is the whole window unless it names an element, which is photographed
// alone, or a region; phone takes it as a phone does. compose makes the picture taken into the one
// kept: the mail and the phone beside themselves in the other theme.
const shots = [
  {
    name: "invite",
    window: [640, 620],
    go: async () => {
      await browser.open(`/invite/${invite}`);
      await until("the invitation's form", () =>
        browser.eval(`!!document.querySelector("input[name=username]")`),
      );
      await type(
        `document.querySelector("input[name=username]")`,
        account.username,
      );
      await type(
        `document.querySelector("input[name=password]")`,
        account.password,
      );
      await type(
        `document.querySelector("input[name=seal-key]")`,
        account.sealKey,
      );
      await type(
        `document.querySelector("input[name=seal-key-again]")`,
        account.sealKey,
      );
    },
    then: async () => {
      await click("button", "Create it");
      await until("the user to be made", () =>
        browser.eval(
          `location.pathname === "/" && !!document.querySelector("header")`,
        ),
      );
    },
  },
  {
    name: "account",
    window: [1000, 1000],
    element: "dialog[open]",
    go: async () => {
      await browser.open("/settings/email-configs/new");
      const dialog = `document.querySelector("dialog[open]")`;
      await until("the account form", () =>
        browser.eval(`!!${field("Email address", dialog)}`),
      );
      await type(field("Email address", dialog), mail.email);
      // Leaving the address is what looks its settings up, and filling them in takes over the
      // fields: typed into after.
      await browser.eval(`(${field("Name", dialog)}.focus(), true)`);
      await until("the settings to be found", () =>
        browser.eval(`${field("Host", dialog)}?.value === "imap.example.com"`),
      );
      await type(field("Password", dialog), mail.password);
      await type(field("Your name", dialog), mail.name);
      await click("dialog[open] button", "Test connection");
      const results = `[...document.querySelectorAll("dialog[open] li")].map((li) => li.textContent)`;
      await until("the test to sign in to both servers", async () => {
        const said = await browser.eval(results);
        awaiting = `the test to sign in to both servers; it says: ${said.join(" ") || "nothing yet"}`;
        return said.filter((line) => line.endsWith("signed in.")).length === 2;
      });
    },
    then: async () => {
      await click("dialog[open] button", "Save");
      await until("the account to be saved", () =>
        browser.eval(`!document.querySelector("dialog[open]")`),
      );
      const server = (email, host, port) => ({
        host,
        port,
        tls: "implicit",
        username: email,
        password: mail.password,
      });
      for (const other of others) {
        await api("/api/email-configs", {
          name: other.name,
          email: other.email,
          sender_name: mail.name,
          incoming: {
            protocol: "imap",
            ...server(other.email, "imap.example.com", 993),
          },
          outgoing: server(other.email, "smtp.example.com", 465),
        });
      }
    },
  },
  {
    name: "mail",
    window: [1280, 800],
    go: async () => {
      // Kept once the first look is over: every folder listed, and Inbox's newest in the window.
      const config = await until(
        "the account",
        async () => (await api("/api/email-configs")).email_configs[0],
      );
      // The header counts each one's unread, once it has had its first look.
      await until("every account's first look", async () =>
        (await api("/api/email-configs")).email_configs.every(
          (c) => c.synced_at !== null,
        ),
      );
      const inbox = await until("the first look at the mailbox", async () =>
        (await api(`/api/email-configs/${config.id}/mailboxes`)).mailboxes.find(
          (mb) => mb.special_use === "inbox" && mb.messages > 0,
        ),
      );
      const subject = keyed[opened].subject;
      const open = await until(
        "the message to open in Inbox's list",
        async () =>
          (
            await api(
              `/api/email-configs/${config.id}/mailboxes/${inbox.id}/messages`,
            )
          ).messages.find((m) => m.subject === subject && !m.seen),
      );
      await browser.open(`/c/${config.id}/${inbox.id}/${open.id}`);
      const first = keyed[opened].body.split("\n")[0];
      await until("the message to be read", () =>
        browser.eval(
          `[...document.querySelectorAll("article")].some((a) => a.textContent.includes(${JSON.stringify(first)}))`,
        ),
      );
      // The counts beside the rows, which arrive after them.
      await until("the conversation counts", () =>
        browser.eval(
          `[...document.querySelectorAll("ul[aria-label=Messages] li")].some((li) => li.textContent.includes("Conversation of"))`,
        ),
      );
    },
    compose: async (png) => split(png, await inOther(), 1280, 800),
  },
  {
    name: "phone",
    window: [390, 844],
    phone: true,
    go: async () => {
      const config = (await api("/api/email-configs")).email_configs[0];
      const inbox = (
        await api(`/api/email-configs/${config.id}/mailboxes`)
      ).mailboxes.find((mb) => mb.special_use === "inbox");
      await browser.open(`/c/${config.id}/${inbox.id}`);
      await until("Inbox's list, its newsletter among it", () =>
        browser.eval(
          `[...document.querySelectorAll("ul[aria-label=Messages] li")].some((li) => li.textContent.includes("Newsletter"))`,
        ),
      );
      await until("the conversation counts", () =>
        browser.eval(
          `[...document.querySelectorAll("ul[aria-label=Messages] li")].some((li) => li.textContent.includes("Conversation of"))`,
        ),
      );
    },
    compose: async (png) => pair(png, await inOther(), 390, 844),
  },
  {
    name: "drag",
    window: [1280, 800],
    go: async () => {
      await inbox(keyed[opened].subject);
      // Two ticked, so the picture says which go; the folder's name left uncovered, so it says where.
      await browser.eval(
        `(document.querySelector("button[aria-label='Select messages']").click(), true)`,
      );
      await until("the checkboxes", () =>
        browser.eval(`!!${row("The lab results")}?.querySelector("input")`),
      );
      await browser.eval(`(() => {
        for (const li of [${row("Your watch is ready")}, ${row("The lab results")}]) li.querySelector("input").click();
        return true;
      })()`);
      await until("two selected", () =>
        browser.eval(
          `document.querySelectorAll("ul[aria-label=Messages] li input:checked").length === 2`,
        ),
      );
      // A drag the page cannot tell from a mouse's, held over the folder. What the browser draws
      // under the pointer is not in a picture of the page, so it is drawn here as the app makes it.
      await browser.eval(`(() => {
        const from = ${row("The lab results")}?.querySelector("[draggable=true]");
        const to = ${folder("Harvard")};
        if (!from || !to) throw new Error("nothing to drag, or nowhere to");
        const carried = new DataTransfer();
        const r = to.getBoundingClientRect();
        const x = r.left + 120, y = r.top + r.height / 2;
        const send = (el, type) => el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: carried, clientX: x, clientY: y }));
        send(from, "dragstart");
        send(to, "dragenter");
        send(to, "dragover");
        const label = document.createElement("div");
        label.dataset.shot = "";
        label.textContent = "2 messages";
        label.className = "fixed max-w-64 truncate rounded-md border border-line bg-bg px-3 py-1.5 text-sm text-fg shadow-lg";
        label.style.cssText = "left:" + (x + 8) + "px;top:" + (y + 14) + "px;opacity:0.92;z-index:60";
        const pointer = document.createElement("div");
        pointer.dataset.shot = "";
        pointer.style.cssText = "position:fixed;left:" + x + "px;top:" + y + "px;z-index:61";
        pointer.innerHTML = '<svg width="17" height="24" viewBox="0 0 17 24"><path d="M1.5 1.5v18l4.6-4.4 3.2 7.2 3-1.3-3.1-7h6.3z" fill="#111" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/></svg>';
        document.body.append(label, pointer);
        return true;
      })()`);
      await until("the folder to take it", () =>
        browser.eval(
          `!!${folder("Harvard")}?.classList.contains("ring-brand")`,
        ),
      );
    },
    region: () =>
      tile(
        `[${folder("Inbox")}, ${folder("Travel")}, ${row("Your watch is ready")}, ${row("The lab results")}, ...document.querySelectorAll("[data-shot]")]`,
        listAndFolders,
      ),
    then: async () => {
      await browser.eval(`(() => {
        const carried = new DataTransfer();
        ${folder("Harvard")}.dispatchEvent(new DragEvent("dragleave", { bubbles: true, dataTransfer: carried }));
        ${row("The lab results")}.querySelector("[draggable=true]").dispatchEvent(new DragEvent("dragend", { bubbles: true, dataTransfer: carried }));
        return true;
      })()`);
      await doneSelecting();
    },
  },
  {
    name: "menu",
    window: [1280, 800],
    go: async () => {
      await inbox(keyed[opened].subject);
      await browser.eval(`(() => {
        const li = ${row("Your watch is ready")};
        const r = li.getBoundingClientRect();
        li.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: r.left + 120, clientY: r.top + 34 }));
        return true;
      })()`);
      await until("the menu", () =>
        browser.eval(`!!document.querySelector("[role=menu]")`),
      );
    },
    region: () =>
      tile(
        `[${row("Your watch is ready")}, document.querySelector("[role=menu]")]`,
        listAndFolders,
      ),
  },
  {
    name: "select",
    window: [1280, 800],
    go: async () => {
      await inbox(keyed[opened].subject);
      await browser.eval(
        `(document.querySelector("button[aria-label='Select messages']").click(), true)`,
      );
      await until("the checkboxes", () =>
        browser.eval(
          `document.querySelectorAll("ul[aria-label=Messages] li input[type=checkbox]").length > 4`,
        ),
      );
      await browser.eval(`(() => {
        const boxes = document.querySelectorAll("ul[aria-label=Messages] li input[type=checkbox]");
        for (const at of [1, 2, 3]) boxes[at].click();
        return true;
      })()`);
      await until("three selected", () =>
        browser.eval(
          `document.querySelectorAll("ul[aria-label=Messages] li input[type=checkbox]:checked").length === 3`,
        ),
      );
    },
    region: () =>
      tile(
        `[document.querySelector("input[aria-label='Select all']").closest("div.border-b"), ...[...document.querySelectorAll("ul[aria-label=Messages] li")].slice(0, 4), ${folder("Inbox")}]`,
        listAndFolders,
      ),
    then: doneSelecting,
  },
  {
    name: "reply",
    // Short enough that the window fits a picture the size of the others.
    window: [1280, 600],
    region: () => tile(`[document.querySelector("dialog[open]")]`),
    go: async () => {
      await inbox(keyed[opened].subject);
      await click("article button", "Reply");
      // Written in a frame, which takes the cursor once it is drawn.
      await until("the reply", () =>
        browser.eval(
          `document.activeElement?.title === "Message" && document.activeElement.contentDocument.activeElement.isContentEditable`,
        ),
      );
      await browser.send("Input.insertText", {
        text: "One ending, then. The golden ratio chapter comes Friday, as promised.",
      });
    },
  },
];

step(`photographing at ${SCALE}x, ${THEME}`);
for (const shot of shots) {
  // A step waiting on something that never comes would otherwise wait forever.
  awaiting = "";
  const limit = setTimeout(
    () =>
      die(
        `${shot.name} took more than ${TIMEOUT} seconds${awaiting ? `, waiting for ${awaiting}` : ""}`,
      ),
    TIMEOUT * 1000,
  );
  const taken = !ONLY.length || ONLY.includes(shot.name);
  await browser.viewport(...shot.window, SCALE, shot.phone);
  await shot.go();
  if (taken) {
    await settled();
    awaiting = "the page to come to rest";
    await still();
    if (NOTES && shot.notes) await annotate(shot.notes);
    const clip = shot.element
      ? await around(shot.element)
      : await shot.region?.();
    const file = join(OUT, `${shot.name}.png`);
    const photo = await browser.png(clip);
    const png = stamp(shot.compose ? await shot.compose(photo) : photo, SCALE);
    const before = existsSync(file) ? readFileSync(file) : null;
    if (before && alike(before, png, SCALE)) {
      // The same picture, kept; its metadata brought up to date if the stamp has changed.
      const restamped = stamp(before, SCALE);
      if (!restamped.equals(before)) writeFileSync(file, restamped);
      console.log(`  ${shot.name}.png, unchanged`);
    } else {
      writeFileSync(file, png);
      console.log(`  ${shot.name}.png`);
    }
  }
  await shot.then?.();
  clearTimeout(limit);
}

step("done");
process.exit(0);

/**
 * The density a PNG was drawn at, said the two ways a macOS screenshot says it: a pHYs chunk,
 * and an EXIF block with the same resolution in inches, which is what some of the system reads
 * instead. A 2x capture says 144 dpi, and a viewer that reads it shows it at the size it was on
 * screen rather than twice that.
 */
function stamp(png, scale) {
  const chunk = (type, data) => {
    const head = Buffer.alloc(4);
    head.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const tail = Buffer.alloc(4);
    tail.writeUInt32BE(crc32(body));
    return Buffer.concat([head, body, tail]);
  };
  const dpi = 72 * scale;
  const phys = Buffer.alloc(9);
  phys.writeUInt32BE(Math.round(dpi / 0.0254), 0);
  phys.writeUInt32BE(Math.round(dpi / 0.0254), 4);
  phys[8] = 1; // the unit is the metre

  // A big-endian TIFF header and one directory of three entries: XResolution and YResolution,
  // each a rational stored after the directory, and ResolutionUnit, 2 being the inch.
  const exif = Buffer.alloc(66);
  exif.write("MM", 0, "latin1");
  exif.writeUInt16BE(42, 2);
  exif.writeUInt32BE(8, 4);
  exif.writeUInt16BE(3, 8);
  const entry = (at, tag, type, value) => {
    exif.writeUInt16BE(tag, at);
    exif.writeUInt16BE(type, at + 2);
    exif.writeUInt32BE(1, at + 4);
    if (type === 3) exif.writeUInt16BE(value, at + 8);
    else exif.writeUInt32BE(value, at + 8);
  };
  entry(10, 0x011a, 5, 50);
  entry(22, 0x011b, 5, 58);
  entry(34, 0x0128, 3, 2);
  exif.writeUInt32BE(0, 46); // no next directory
  for (const at of [50, 58]) {
    exif.writeUInt32BE(dpi, at);
    exif.writeUInt32BE(1, at + 4);
  }

  // After IHDR, which is always first, and in place of any already there.
  const parts = [png.subarray(0, 8)];
  for (let at = 8; at < png.length;) {
    const length = png.readUInt32BE(at);
    const type = png.toString("latin1", at + 4, at + 8);
    const end = at + 12 + length;
    if (type !== "pHYs" && type !== "eXIf") parts.push(png.subarray(at, end));
    if (type === "IHDR") parts.push(chunk("pHYs", phys), chunk("eXIf", exif));
    at = end;
  }
  return Buffer.concat(parts);
}

/**
 * Whether two captures are one picture, give or take the rasteriser.
 *
 * A Chromium update redraws the edges of letters a pixel over here and there, all over the
 * picture, which pixel by pixel reads as a change. Compared instead block by block, 8 by 8 CSS
 * pixels, by average colour: a letter that moved inside its block leaves the average where it
 * was, and a changed word, icon or colour moves it by far more than 24 of 255.
 */
function alike(before, after, scale) {
  const a = decode(before);
  const b = decode(after);
  if (
    !a ||
    !b ||
    a.width !== b.width ||
    a.height !== b.height ||
    a.channels !== b.channels
  ) {
    return false;
  }
  const size = 8 * scale;
  for (let top = 0; top < a.height; top += size) {
    for (let left = 0; left < a.width; left += size) {
      for (let c = 0; c < a.channels; c++) {
        let sum = 0;
        let n = 0;
        for (let y = top; y < Math.min(top + size, a.height); y++) {
          for (let x = left; x < Math.min(left + size, a.width); x++) {
            const at = (y * a.width + x) * a.channels + c;
            sum += a.pixels[at] - b.pixels[at];
            n++;
          }
        }
        if (Math.abs(sum) / n > 24) return false;
      }
    }
  }
  return true;
}

/** The pixels of an 8-bit, non-interlaced RGB or RGBA PNG, which is what Chromium writes. */
function decode(png) {
  let width, height, channels;
  const data = [];
  for (let at = 8; at < png.length;) {
    const length = png.readUInt32BE(at);
    const type = png.toString("latin1", at + 4, at + 8);
    const body = png.subarray(at + 8, at + 8 + length);
    if (type === "IHDR") {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      channels = { 2: 3, 6: 4 }[body[9]];
      if (body[8] !== 8 || !channels || body[12] !== 0) return null;
    }
    if (type === "IDAT") data.push(body);
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(data));
  const stride = width * channels;
  const pixels = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = y * (stride + 1) + 1;
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? pixels[y * stride + x - channels] : 0;
      const b = y > 0 ? pixels[(y - 1) * stride + x] : 0;
      const c =
        x >= channels && y > 0 ? pixels[(y - 1) * stride + x - channels] : 0;
      let value = raw[line + x];
      if (filter === 1) value += a;
      else if (filter === 2) value += b;
      else if (filter === 3) value += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a),
          pb = Math.abs(p - b),
          pc = Math.abs(p - c);
        value += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      pixels[y * stride + x] = value & 255;
    }
  }
  return { width, height, channels, pixels };
}
