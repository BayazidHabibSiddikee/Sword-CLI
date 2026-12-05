/* SwordCLI marketing site interactions — no dependencies. */

/* Only hide animated elements when JS is actually running, so the page
   is fully readable if this script fails to load or execute. */
document.documentElement.classList.add("js");

/* ------------------------------------------------------------------ *
 * WAITLIST CONFIG
 * Set WAITLIST_ENDPOINT to a POST endpoint (Formspree, Make, your own
 * API, or a Mailflare-backed route). Until then, signups are saved in
 * localStorage so nothing is lost, and the form tells the visitor so.
 * ------------------------------------------------------------------ */
const WAITLIST_ENDPOINT = ""; // e.g. "https://formspree.io/f/YOUR_ID"

/* ---------- Terminal demo ---------- */
const demoLines = [
  ["cmd", "sword --prompt \"explain this service and add tests\" --cwd ./atlas"],
  ["dim", "⟳ loading persona: sable · context: 12 files · provider: openai"],
  ["out", "I found the retry loop in src/sync.js. Here's the plan:"],
  ["out", "  1. Move the retry policy into its own module"],
  ["out", "  2. Add a test for the 429 backoff path"],
  ["dim", "── proposed change: src/sync.js ─────────────────"],
  ["key", "-  await fetch(url); // retry forever"],
  ["key", "+  await withRetry(() => fetch(url), { attempts: 3 });"],
  ["dim", "──────────────────────────────────────────────────"],
  ["out", "Approve this write? [y/N] "],
  ["ok", "✓ approved · 1 file changed · session saved"],
  ["dim", "/status → 4.2k tokens · 1 MCP server · fallback ready"],
];

const termBody = document.getElementById("termBody");
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function makeLine([kind, text]) {
  const el = document.createElement("div");
  el.className = `term-line t-${kind}`;
  el.textContent = text;
  return el;
}

function playTerminal() {
  if (!termBody) return;
  demoLines.forEach((line) => termBody.appendChild(makeLine(line)));
  if (reduceMotion) {
    termBody.querySelectorAll(".term-line").forEach((el) => el.classList.add("show"));
    return;
  }
  const lines = [...termBody.children];
  // Fail-safe: never leave terminal text hidden if the timer chain stalls.
  window.setTimeout(() => lines.forEach((el) => el.classList.add("show")), 6000);
  let i = 0;
  const tick = () => {
    if (i >= lines.length) {
      const cursor = document.createElement("span");
      cursor.className = "cursor";
      lines[lines.length - 1].appendChild(cursor);
      return;
    }
    lines[i].classList.add("show");
    i++;
    window.setTimeout(tick, i === 1 ? 520 : 230 + Math.random() * 180);
  };
  window.setTimeout(tick, 500);
}

/* ---------- Tabs (scoped per tablist) ---------- */
function initTabs() {
  document.querySelectorAll('[role="tablist"]').forEach((tablist) => {
    const tabs = [...tablist.querySelectorAll('[role="tab"]')];
    if (!tabs.length) return;
    tabs.forEach((tab) => {
      tab.addEventListener("click", () => {
        tabs.forEach((t) => {
          const active = t === tab;
          t.setAttribute("aria-selected", String(active));
          const panel = document.getElementById(t.getAttribute("aria-controls"));
          if (panel) panel.hidden = !active;
        });
      });
      tab.addEventListener("keydown", (e) => {
        if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
        e.preventDefault();
        const next = tabs[(tabs.indexOf(tab) + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
        next.focus();
        next.click();
      });
    });
  });
}

/* ---------- Mobile nav ---------- */
function initNav() {
  const nav = document.getElementById("nav");
  const toggle = document.getElementById("navToggle");
  if (!nav || !toggle) return;
  toggle.addEventListener("click", () => {
    const open = nav.classList.toggle("open");
    toggle.setAttribute("aria-expanded", String(open));
  });
  nav.querySelectorAll(".nav-links a").forEach((a) =>
    a.addEventListener("click", () => {
      nav.classList.remove("open");
      toggle.setAttribute("aria-expanded", "false");
    })
  );
}

/* ---------- Scroll reveal ---------- */
function initReveal() {
  const items = document.querySelectorAll(".reveal");
  if (reduceMotion || !("IntersectionObserver" in window)) {
    items.forEach((el) => el.classList.add("in"));
    return;
  }
  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("in");
          observer.unobserve(entry.target);
        }
      });
    },
    { rootMargin: "0px 0px -8% 0px", threshold: 0.08 }
  );
  items.forEach((el) => observer.observe(el));
  // Fail-safe: reveal everything shortly after load even if the observer
  // never fires (some embedded/headless browsers behave this way).
  window.setTimeout(() => items.forEach((el) => el.classList.add("in")), 1200);
}

/* ---------- Waitlist ---------- */
function initWaitlist() {
  const form = document.getElementById("waitlistForm");
  const note = document.getElementById("formNote");
  if (!form || !note) return;

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = form.elements.email.value.trim();
    note.className = "form-note";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      note.textContent = "Please enter a valid email address.";
      note.classList.add("err");
      return;
    }

    const entry = { email, source: window.location.pathname, at: new Date().toISOString() };
    if (!WAITLIST_ENDPOINT) {
      try {
        const saved = JSON.parse(localStorage.getItem("sword_waitlist") || "[]");
        saved.push(entry);
        localStorage.setItem("sword_waitlist", JSON.stringify(saved));
      } catch (_) { /* storage disabled — still show acknowledgement */ }
      note.textContent = "Saved locally for now. Connect WAITLIST_ENDPOINT in app.js to collect signups server-side.";
      note.classList.add("ok");
      form.reset();
      return;
    }

    note.textContent = "Joining…";
    try {
      const res = await fetch(WAITLIST_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(entry),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      note.textContent = "You're on the list. Watch your inbox.";
      note.classList.add("ok");
      form.reset();
    } catch (err) {
      note.textContent = "Couldn't reach the signup service. Please try again in a moment.";
      note.classList.add("err");
    }
  });
}

/* ---------- Copy Buttons ---------- */
function initCopyButtons() {
  document.querySelectorAll(".copy-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const text = btn.getAttribute("data-copy") || "";
      const label = btn.querySelector("span");
      try {
        await navigator.clipboard.writeText(text);
        if (label) label.textContent = "Copied!";
        window.setTimeout(() => { if (label) label.textContent = "Copy"; }, 1800);
      } catch {
        if (label) label.textContent = "Failed";
      }
    });
  });
}

/* ---------- Lightbox ---------- */
function initLightbox() {
  const lb = document.getElementById("lightbox");
  const lbImg = document.getElementById("lightboxImg");
  const lbClose = document.getElementById("lightboxClose");
  if (!lb || !lbImg || !lbClose) return;

  document.querySelectorAll(".gallery img").forEach((img) => {
    img.addEventListener("click", () => {
      lbImg.src = img.src;
      lbImg.alt = img.alt;
      lb.hidden = false;
    });
  });
  const close = () => { lb.hidden = true; lbImg.src = ""; };
  lbClose.addEventListener("click", close);
  lb.addEventListener("click", (e) => { if (e.target === lb) close(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !lb.hidden) close(); });
}

/* ---------- Boot ---------- */
document.getElementById("year").textContent = String(new Date().getFullYear());
playTerminal();
initTabs();
initCopyButtons();
initLightbox();
initNav();
initReveal();
initWaitlist();
