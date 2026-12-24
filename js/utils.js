/*
  js/utils.js

  Shared state, DOM references and helper functions.
*/

/*
  Modular.js
  
  A modular synth.  The design philosophy is for all module to module connections to be handled with audio node connects.
  
  This was written with Javascript using only standard HTML libraries, specifically WebAudio.

*/

let audioCtx;

let modules = [];
const connections = new Map();
const mutes = []; 
  
let nextModuleId = 0;
let allMinimized = false; 

const minGridAreaWidth = 1400;
const minGridAreaHeight = 800;

let currentWorkName = localStorage.getItem('madulor_current_work') || 'a project';

const workNameInput = document.getElementById('workNameInput');
const workSelect = document.getElementById('workSelect');
const newWorkButton = document.getElementById('newWorkButton');
const deleteWorkButton = document.getElementById('deleteWorkButton');

const startButton = document.getElementById('startButton');

const modulesContainer = document.getElementById('modules');
const gridContainer = document.getElementById('gridContainer');
const connectionLines = document.getElementById('connectionLines');
const addModuleContainer = document.getElementById('addModuleContainer');

const isTypingTarget = (el) => {
  if (!el) return false;
  if (el.tagName === 'TEXTAREA' || el.isContentEditable) return true;
  if (el.tagName === 'INPUT') {
    const t = (el.type || 'text').toLowerCase();
    return t === 'text' || t === 'number' || t === 'search' || t === 'url' || t === 'email' || t === 'password' || t === 'tel';
  }
  return false;
};

// Allow only safe inline formatting tags (b, strong, i, em, u, br, http/https links)
function sanitizeMemoHtml(html) {
  const allowedTags = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'BR', 'A']);
  const dropWithContents = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED']);
  const tpl = document.createElement('template');
  tpl.innerHTML = String(html || '');

  function cleanNode(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      return document.createTextNode(node.nodeValue);
    }
    if (node.nodeType !== Node.ELEMENT_NODE) {
      return null;
    }
    const tag = node.tagName.toUpperCase();
    if (dropWithContents.has(tag)) {
      return null;
    }
    const frag = document.createDocumentFragment();
    if (allowedTags.has(tag)) {
      if (tag === 'A') {
        const href = (node.getAttribute('href') || '').trim();
        if (/^https?:\/\//i.test(href)) {
          const a = document.createElement('a');
          a.href = href;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          node.childNodes.forEach(child => {
            const c = cleanNode(child);
            if (c) a.appendChild(c);
          });
          frag.appendChild(a);
          return frag;
        }
      } else {
        const el = document.createElement(tag.toLowerCase());
        node.childNodes.forEach(child => {
          const c = cleanNode(child);
          if (c) el.appendChild(c);
        });
        frag.appendChild(el);
        return frag;
      }
    }
    node.childNodes.forEach(child => {
      const c = cleanNode(child);
      if (c) frag.appendChild(c);
    });
    return frag;
  }

  const out = document.createDocumentFragment();
  tpl.content.childNodes.forEach(child => {
    const c = cleanNode(child);
    if (c) out.appendChild(c);
  });
  return out;
}

function createWhiteNoiseNode(audioContext, length) {
  const bufferSize = Math.round(length * audioContext.sampleRate);
  const buffer = audioContext.createBuffer(1, bufferSize, audioContext.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  const source = audioContext.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  return source;
}

function updateZIndex() {
  modules.forEach((mod, index) => {
    mod.zIndex = index;
    mod.div.style.zIndex = mod.zIndex;
  });  
}

function createAudioTimedLoop(audioCtx, callback, interval) {
  let nextTime = audioCtx.currentTime;
  let isRunning = false;
  function loop() {
    if (!isRunning) return;
    while (nextTime < audioCtx.currentTime + 0.1) {
      callback(nextTime);
      nextTime += interval;
    }
    requestAnimationFrame(loop);
  }
  return {
      start() {
          if (audioCtx.state === 'suspended') audioCtx.resume();
          isRunning = true;
          nextTime = audioCtx.currentTime;
          loop();
      },
      stop() {
          isRunning = false;
      }
  };
}

function formatDisplayNumber(value) {
  const abs = Math.abs(value);
  if (abs > 0 && abs < 0.01) {  return value.toFixed(3);  }  // e.g. ULFO 0.001..0.009
  return abs <= 1 ? value.toFixed(2) : abs < 1000 ? value.toFixed(1) : Math.round(value);
}

function mod(n, m) {  return ((n % m) + m) % m;  }

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function rectRectOverlap(rect1, rect2, padding = 0) {
  const left1 = rect1.left - padding;
  const right1 = rect1.right + padding;
  const top1 = rect1.top - padding;
  const bottom1 = rect1.bottom + padding;

  const left2 = rect2.left - padding;
  const right2 = rect2.right + padding;
  const top2 = rect2.top - padding;
  const bottom2 = rect2.bottom + padding;

  return left1 < right2 && right1 > left2 && top1 < bottom2 && bottom1 > top2;
}
