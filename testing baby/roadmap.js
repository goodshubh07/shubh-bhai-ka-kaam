/* Roadmap.js — Hybrid Resource Generator (Vercel proxy edition)
   - Calls your secure API: https://focus-redirect-dbvx.vercel.app/api/groq
   - NO hardcoded API keys in the extension.
   - Keeps: retries, safe JSON repair, progress save/restore, UI rendering.
   - Added validation to ensure topic-specific roadmaps and keyword-based resources.
   - Updated progress bar to use green visual bar only, removing text display.
*/

const API_URL = "https://focus-redirect-dbvx.vercel.app/api/groq"; // Vercel proxy

/* ---------- tiny DOM helpers ---------- */
function qs(sel) { return document.querySelector(sel); }
function el(tag, attrs = {}, children = []) {
  const e = document.createElement(tag);
  Object.assign(e, attrs);
  children.forEach(c => e.append(c));
  return e;
}

/* ---------- topic + UI header ---------- */
const urlParams = new URLSearchParams(location.search);
const topic = (urlParams.get('topic') || '').trim();
const topicKey = "roadmap:" + topic.toLowerCase();
qs('#topicLabel').innerHTML = topic ? `for <strong>${topic}</strong>` : "";
console.log("Topic extracted from URL:", topic); // Debug topic

/* ---------- prompt sent to the model (server uses this) ---------- */
const prompt = (topic) => `
You are a learning coach. 
Return ONLY valid JSON. No text before or after.

JSON structure:
{
  "topic": "${topic}",
  "levels": [
    {
      "name": "Beginner",
      "steps": [
        {
          "title": "string",
          "objective": "string",
          "resources": [
            { "type": "youtube", "keyword": "string" },
            { "type": "article", "keyword": "string" }
          ]
        }
      ]
    },
    {
      "name": "Intermediate",
      "steps": [...]
    },
    {
      "name": "Advanced",
      "steps": [...]
    }
  ],
  "motivation": "string"
}

Rules:
- Each level has 2–3 steps.
- Each step MUST include at least 1 YouTube and 1 Article resource.
- Resources MUST have a "keyword" field for search queries (e.g., "python variables tutorial").
- Resources MUST NOT include "url" fields; only "type" and "keyword" are allowed.
- Keywords MUST combine the main topic ("${topic}") + the step’s subtopic.
- Use short, search-friendly keywords.
- Output pure JSON, no markdown/code fences, no extra explanations.
`;

/* ---------- Robust JSON Repair ---------- */
function tryRepairJson(str) {
  if (!str) return null;
  let cleaned = String(str).trim();
  cleaned = cleaned.replace(/^```(?:json)?/i, "").replace(/```$/i, "");
  const s = cleaned.indexOf("{");
  const e = cleaned.lastIndexOf("}");
  if (s !== -1 && e !== -1 && e > s) cleaned = cleaned.slice(s, e + 1);
  cleaned = cleaned.replace(/,\s*([}\]])/g, "$1").replace(/[-\u001F]+/g, " ").replace(/\s{2,}/g, " ").trim();

  try {
    if (typeof jsonrepair === "function") return jsonrepair(cleaned);
  } catch {}
  try {
    return JSON.stringify(JSON.parse(cleaned));
  } catch {
    return null;
  }
}

/* ---------- Extract content from Groq response ---------- */
function extractModelContent(apiPayload) {
  try {
    if (typeof apiPayload === "string") {
      try { apiPayload = JSON.parse(apiPayload); } catch {}
    }
    const content = apiPayload?.choices?.[0]?.message?.content;
    if (typeof content === "string") return content.trim();
    if (typeof apiPayload?.content === "string") return apiPayload.content.trim();
    return typeof apiPayload === "object" ? JSON.stringify(apiPayload) : String(apiPayload || "");
  } catch {
    return "";
  }
}

/* ---------- Normalize roadmap keys ---------- */
function normalizeRoadmap(obj) {
  if (!obj) return null;
  let roadmap = obj;

  if (roadmap.roadmap) roadmap = roadmap.roadmap;
  if (roadmap.sections && !roadmap.levels) {
    roadmap.levels = roadmap.sections.map(s => ({
      name: s.title || "Section",
      steps: (s.topics || []).map(t => ({
        title: t.title,
        objective: t.description,
        resources: (t.subtopics || t.resources || []).map(r => {
          const keyword = r.keyword || r.title || t.title;
          return {
            type: r.type || (r.url?.includes("youtube") ? "youtube" : "article"),
            keyword: (roadmap.topic || topic || "") + " " + keyword
          };
        })
      }))
    }));
  }
  if (roadmap.phases && !roadmap.levels) {
    roadmap.levels = roadmap.phases.map(p => ({
      name: p.title || "Phase",
      steps: (p.topics || []).map(t => ({
        title: t.title,
        objective: t.description,
        resources: (t.subtopics || t.resources || []).map(r => {
          const keyword = r.keyword || r.title || t.title;
          return {
            type: r.type || "article",
            keyword: (roadmap.topic || topic || "") + " " + keyword
          };
        })
      }))
    }));
  }

  // Ensure resources have no URLs and only valid keywords
  if (roadmap.levels) {
    roadmap.levels = roadmap.levels.map(level => ({
      ...level,
      steps: level.steps.map(step => ({
        ...step,
        resources: (step.resources || []).map(r => ({
          type: r.type || (r.url?.includes("youtube") ? "youtube" : "article"),
          keyword: r.keyword || (roadmap.topic || topic || "") + " " + step.title
        }))
      }))
    }));
  }

  return roadmap;
}

/* ---------- Validate Roadmap ---------- */
function isValidRoadmap(roadmap, expectedTopic) {
  if (!roadmap || !roadmap.levels || !Array.isArray(roadmap.levels) || roadmap.levels.length === 0) {
    return false;
  }
  if (roadmap.topic && roadmap.topic.toLowerCase() !== expectedTopic.toLowerCase()) {
    return false;
  }
  // Check if at least one step has valid resources with keywords, no URLs
  return roadmap.levels.some(level =>
    Array.isArray(level.steps) && level.steps.some(step =>
      Array.isArray(step.resources) && step.resources.length >= 2 &&
      step.resources.every(r => r.keyword && !r.url) &&
      step.resources.some(r => r.type.toLowerCase() === "youtube") &&
      step.resources.some(r => r.type.toLowerCase() === "article")
    )
  );
}

/* ---------- Fetch Roadmap (via Vercel proxy) ---------- */
async function fetchRoadmap(regen = false) {
  const regenSpin = qs('#regenSpin');
  if (regenSpin) regenSpin.style.display = 'inline-block';

  try {
    const res = await fetch(`${API_URL}?t=${Date.now()}`, { // Cache-busting
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topic, prompt: prompt(topic) })
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`API error ${res.status}: ${errText || res.statusText}`);
    }

    let payload;
    try { payload = await res.json(); } catch { payload = await res.text(); }
    console.log("RAW API Payload:", payload); // Debug raw response
    console.log("Topic sent to API:", topic); // Debug topic sent

    const content = extractModelContent(payload) || "";
    console.log("EXTRACTED content:", content); // Debug extracted content

    let jsonSlice = content;
    const jS = content.indexOf("{"), jE = content.lastIndexOf("}");
    if (jS !== -1 && jE !== -1 && jE > jS) jsonSlice = content.slice(jS, jE + 1);
    console.log("JSON slice before repair:", jsonSlice); // Debug JSON slice

    let roadmap = null;
    try {
      const repaired = tryRepairJson(jsonSlice);
      console.log("Repaired JSON:", repaired); // Debug repaired JSON
      if (repaired) roadmap = JSON.parse(repaired);
    } catch (e) { console.error("Parse error:", e); }

    roadmap = normalizeRoadmap(roadmap);
    console.log("Normalized roadmap:", roadmap); // Debug final roadmap

    if (!isValidRoadmap(roadmap, topic)) {
      throw new Error("Invalid roadmap: does not match topic or lacks valid keyword-based resources");
    }

    chrome.storage.sync.set({ [topicKey]: { roadmap, progress: {} } }, () => {
      renderRoadmap(roadmap);
      toast("Roadmap ready");
    });

  } catch (e) {
    toast("Error: " + e.message);
    const levels = qs('#levels');
    if (levels) levels.innerHTML = '<div class="muted">Error generating roadmap. Try Regenerating.</div>';
    // Clear invalid cache
    chrome.storage.sync.remove([topicKey], () => console.log("Cleared invalid cache for:", topicKey));
  } finally {
    if (regenSpin) regenSpin.style.display = 'none';
  }
}

/* ---------- Retry Wrapper ---------- */
async function fetchRoadmapWithRetry(regen = false, retries = 2, delay = 1500) {
  try { await fetchRoadmap(regen); }
  catch (err) {
    toast("⚠️ Fetch failed, retrying...");
    if (retries > 0) setTimeout(() => fetchRoadmapWithRetry(regen, retries - 1, delay * 2), delay);
    else qs('#levels').innerHTML = '<div class="muted">⚠️ Could not generate roadmap. Please try again .</div>';
  }
}

/* ---------- Render + Progress ---------- */
function renderRoadmap(roadmap) {
  const levelsWrap = qs('#levels');
  levelsWrap.innerHTML = "";
  const levels = Array.isArray(roadmap?.levels) ? roadmap.levels : [];

  if (!levels.length) {
    levelsWrap.innerHTML = `<div class="muted">⚠️ No roadmap generated. Try regenerating.</div>`;
    return;
  }

  levels.forEach((lvl, idx) => {
    const card = el('div', { className: 'card' + (idx === 0 ? ' open' : '') });
    const head = el('div', { className: 'card-header' }, [
      el('h2', { innerText: lvl.name || `Level ${idx + 1}` }),
      el('div', { className: 'chev', innerHTML: '&#9656;' })
    ]);
    head.addEventListener('click', () => card.classList.toggle('open'));
    const body = el('div', { className: 'card-body' });

    (Array.isArray(lvl.steps) ? lvl.steps : []).forEach((st) => {
      const stepId = (lvl.name || `L${idx+1}`) + '::' + (st.title || "Step");
      const step = el('div', { className: 'step' });
      const cb = el('input', { type: 'checkbox', id: stepId });
      cb.addEventListener('change', () => saveProgress());
      const label = el('label', { htmlFor: stepId, innerHTML: '<strong>' + (st.title || "Untitled Step") + '</strong>' });
      const obj = el('div', { className: 'meta', innerText: st.objective || '' });
      const res = el('div', { className: 'res' });

      let hasYouTube = false, hasArticle = false;
      (Array.isArray(st.resources) ? st.resources : []).forEach(r => {
        if (r && r.keyword && !r.url) { // Ignore resources with URLs
          let href = "#";
          if ((r.type || "").toLowerCase() === "youtube") {
            href = "https://www.youtube.com/results?search_query=" + encodeURIComponent(r.keyword);
            hasYouTube = true;
          } else {
            href = "https://www.google.com/search?q=" + encodeURIComponent(r.keyword);
            hasArticle = true;
          }
          res.append(el('a', { href, target: '_blank', rel: 'noopener noreferrer', innerText: r.keyword }));
        }
      });

      // Fallbacks if resources are missing
      if (!hasYouTube && st.title) {
        res.append(el('a', {
          href: "https://www.youtube.com/results?search_query=" + encodeURIComponent(topic + " " + st.title),
          target: '_blank', rel: 'noopener noreferrer', innerText: "YouTube: " + st.title
        }));
      }
      if (!hasArticle && st.title) {
        res.append(el('a', {
          href: "https://www.google.com/search?q=" + encodeURIComponent(topic + " " + st.title),
          target: '_blank', rel: 'noopener noreferrer', innerText: "Google: " + st.title
        }));
      }

      step.append(el('div', {}, [cb, el('span', { innerHTML: '&nbsp;' }), label]));
      if (st.objective) step.append(obj);
      step.append(res);
      body.append(step);
    });

    card.append(head); card.append(body); levelsWrap.append(card);
  });

  if (roadmap.motivation) {
    levelsWrap.append(el('div', { className: 'muted', innerText: roadmap.motivation }));
  }

  chrome.storage.sync.get([topicKey], (items) => {
    const saved = items[topicKey];
    if (saved && saved.progress) {
      Object.entries(saved.progress).forEach(([id, val]) => {
        const elc = document.getElementById(id);
        if (elc) elc.checked = !!val;
      });
    }
    updateProgressBar();
  });
}

function saveProgress() {
  const checkboxes = Array.from(document.querySelectorAll('.step input[type="checkbox"]'));
  const progress = {};
  checkboxes.forEach(cb => progress[cb.id] = cb.checked);
  chrome.storage.sync.get([topicKey], (items) => {
    const prev = items[topicKey] || {};
    chrome.storage.sync.set({ [topicKey]: { ...prev, progress } }, () => updateProgressBar());
  });
}

function updateProgressBar() {
  const all = Array.from(document.querySelectorAll('.step input[type="checkbox"]'));
  const done = all.filter(cb => cb.checked).length;
  const pct = all.length ? Math.round((done / all.length) * 100) : 0;
  const bar = qs('#progressBar');
  if (bar) bar.style.width = pct + '%';
  // Removed #progressText update to focus on visual progress bar
}

function toast(msg) {
  const t = qs('#toast');
  if (!t) return;
  t.textContent = msg;
  t.style.display = 'block';
  setTimeout(() => t.style.display = 'none', 1800);
}

/* ---------- Init ---------- */
document.addEventListener('DOMContentLoaded', () => {
  if (!topic) {
    qs('#levels').innerHTML = '<div class="muted">No topic provided. Open from the popup and enter a topic.</div>';
    return;
  }
  console.log("Initializing with topic:", topic); // Debug initialization
  chrome.storage.sync.get([topicKey], (items) => {
    const saved = items[topicKey];
    if (saved && saved.roadmap && isValidRoadmap(saved.roadmap, topic) && !urlParams.get('regen')) {
      console.log("Using cached roadmap:", saved.roadmap); // Debug cached data
      renderRoadmap(saved.roadmap);
      updateProgressBar();
      fetchRoadmapWithRetry(); // Background refresh
    } else {
      console.log("Fetching new roadmap for topic:", topic); // Debug new fetch
      if (saved && !isValidRoadmap(saved.roadmap, topic)) {
        console.log("Clearing invalid cached roadmap for:", topicKey);
        chrome.storage.sync.remove([topicKey]);
      }
      fetchRoadmapWithRetry(true); // Force regen if no cache or invalid
    }
  });
  const regenBtn = document.getElementById('regenBtn');
  if (regenBtn) regenBtn.addEventListener('click', () => {
    console.log("Regenerating roadmap for topic:", topic); // Debug regen
    chrome.storage.sync.remove([topicKey], () => fetchRoadmapWithRetry(true)); // Clear cache on regen
  });
});