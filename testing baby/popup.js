const PRODUCT_PAGE_URL = 'https://contentvault.gumroad.com/l/focusredirect';

document.addEventListener('DOMContentLoaded', () => {
  // Elements
  const input = document.getElementById('redirectUrl');
  const status = document.getElementById('status');
  const keywordInput = document.getElementById('keywordInput');
  const keywordStatus = document.getElementById('keywordStatus');
  const keywordContainer = document.getElementById('keywordContainer');
  const keywordList = document.getElementById('keywordList');
  const toggleKeywordListBtn = document.getElementById('toggleKeywordListBtn');
  const linkTab = document.getElementById("linkTab");
  const timerTab = document.getElementById("timerTab");
  const linkSection = document.getElementById("linkSection");
  const timerSection = document.getElementById("timerSection");
  const ring = document.getElementById("progressRing");
  const timerDisplay = document.getElementById("timerDisplay");
  const presets = document.querySelectorAll(".preset");
  const startFocusBtn = document.getElementById("startFocusBtn");
  const customMin = document.getElementById("customMin");
  const trialMessage = document.getElementById('trialMessage');
  const licenseInput = document.getElementById('licenseInput');
  const licenseKey = document.getElementById('licenseKey');
  const validateLicense = document.getElementById('submitKey');
  const buyLicense = document.getElementById('getLicenseBtn');
  const licenseStatus = document.getElementById('licenseStatus');
  const learnForm = document.getElementById('learnForm');
  const learnTopic = document.getElementById('learnTopic');
 
// Add this block after const learnTopic = ...
chrome.storage.local.get(['licenseKey', 'trialExpired'], (data) => {
  if (data.licenseKey) {
    trialMessage.textContent = 'Subscribed - Full Access';
    licenseInput.classList.add('hidden');
    // Ensure sections/tabs are visible if subscribed
    document.querySelectorAll('.tab').forEach(tab => tab.style.display = 'flex');
    if (linkTab.classList.contains('active')) {
      linkSection.style.display = 'block';
      timerSection.style.display = 'none';
    } else {
      linkSection.style.display = 'none';
      timerSection.style.display = 'block';
    }
    startFocusBtn.disabled = false;
    input.disabled = false;
    keywordInput.disabled = false;
    document.querySelectorAll('.preset').forEach(preset => preset.disabled = false);
    toggleKeywordListBtn.disabled = false;
    learnTopic.disabled = false;
    learnForm.querySelector('button').disabled = false;
  } else if (data.trialExpired) {
    enforcePaywall();
  } else {
    // Default to trial active if no license and not expired
    trialMessage.textContent = 'Trial Active (24 hours)';
    licenseInput.classList.add('hidden');
  }
});

  // === TAB SWITCHING ===
  function showLink() {
    linkTab.classList.add("active");
    timerTab.classList.remove("active");
    linkSection.style.display = 'block';
    timerSection.style.display = 'none';
  }
  function showTimer() {
    linkTab.classList.remove("active");
    timerTab.classList.add("active");
    linkSection.style.display = 'none';
    timerSection.style.display = 'block';
  }
  linkTab.addEventListener('click', showLink);
  timerTab.addEventListener('click', showTimer);
  showLink(); // default tab

  // === KEYWORD LIST ===
  function renderKeywordList(keywords) {
    keywordList.innerHTML = '';
    if (keywords.length === 0) {
      keywordList.innerHTML = '<li>No custom keywords</li>';
      return;
    }
    keywords.forEach((keyword, index) => {
      const li = document.createElement('li');
      li.textContent = keyword;
      const editBtn = document.createElement('button');
      editBtn.textContent = 'Edit';
      editBtn.className = 'keyword-btn';
      editBtn.dataset.index = index;
      const removeBtn = document.createElement('button');
      removeBtn.textContent = 'Remove';
      removeBtn.className = 'keyword-btn';
      removeBtn.dataset.index = index;
      li.appendChild(editBtn);
      li.appendChild(removeBtn);
      keywordList.appendChild(li);
    });
  }

  chrome.storage.sync.get(['redirectUrl', 'customBlockedWords'], data => {
    if (data.redirectUrl) input.value = data.redirectUrl;
    renderKeywordList(Array.isArray(data.customBlockedWords) ? data.customBlockedWords : []);
  });

  toggleKeywordListBtn.addEventListener('click', () => {
    keywordContainer.classList.toggle('hidden');
    toggleKeywordListBtn.textContent = keywordContainer.classList.contains('hidden') ? 'Manage Keywords' : 'Hide Keywords';
  });

  document.getElementById('saveBtn').addEventListener('click', () => {
    const url = input.value.trim();
    if (!url) return;
    chrome.runtime.sendMessage({ action: "updateRedirect", url }, (response) => {
      if (response.status === "Redirect URL updated") {
        status.textContent = 'Saved!';
        setTimeout(() => status.textContent = '', 2000);
      } else if (response.status === "Trial expired, license required") {
        alert("Trial expired. Please enter a valid license key.");
      }
    });
  });

  document.getElementById('addKeywordBtn').addEventListener('click', () => {
    const keyword = keywordInput.value.trim().toLowerCase();
    if (!keyword) return;
    chrome.runtime.sendMessage({ action: "addKeyword", keyword }, (response) => {
      if (response.status === "Keyword added") {
        renderKeywordList(response.keywords);
        keywordInput.value = '';
        keywordStatus.textContent = 'Added!';
        setTimeout(() => keywordStatus.textContent = '', 2000);
      } else if (response.status === "Trial expired, license required") {
        alert("Trial expired. Please enter a valid license key.");
      }
    });
  });

  keywordList.addEventListener('click', (e) => {
    if (e.target.classList.contains('keyword-btn')) {
      const index = parseInt(e.target.dataset.index);
      if (e.target.textContent === 'Remove') {
        chrome.runtime.sendMessage({ action: "removeKeyword", index }, (response) => {
          if (response.status === "Keyword removed") {
            renderKeywordList(response.keywords);
          } else if (response.status === "Trial expired, license required") {
            alert("Trial expired. Please enter a valid license key.");
          }
        });
      } else if (e.target.textContent === 'Edit') {
        const newKeyword = prompt('Edit keyword:', keywordList.children[index].textContent);
        if (newKeyword && newKeyword.trim()) {
          chrome.runtime.sendMessage({ action: "editKeyword", index, keyword: newKeyword.trim().toLowerCase() }, (response) => {
            if (response.status === "Keyword edited") {
              renderKeywordList(response.keywords);
            } else if (response.status === "Trial expired, license required") {
              alert("Trial expired. Please enter a valid license key.");
            }
          });
        }
      }
    }
  });

  // === TIMER ===
 function updateRing(secondsLeft, totalSeconds) {
  const progress = (secondsLeft / totalSeconds) * 377;
  ring.setAttribute("stroke-dashoffset", 377 - progress);
  timerDisplay.textContent = new Date(secondsLeft * 1000).toISOString().substring(14, 19);
}

function syncTimer() {
  chrome.runtime.sendMessage({ action: "getTimerStatus" }, (response) => {
    if (response && response.isRunning) {
      updateRing(response.secondsLeft, response.totalSeconds);
    } else {
      timerDisplay.textContent = "00:00";
      ring.setAttribute("stroke-dashoffset", 377);
    }
  });
}

  chrome.runtime.onMessage.addListener((request) => {
    if (request.action === "updateTimer") {
      updateRing(request.secondsLeft, request.totalSeconds);
    } else if (request.action === "showLicensePrompt") {
      enforcePaywall();
    }
  });

  presets.forEach(btn => {
    btn.addEventListener("click", () => {
      const min = parseInt(btn.dataset.min);
      if (customMin) customMin.value = min;
    });
  });

  startFocusBtn.addEventListener('click', () => {
    chrome.runtime.sendMessage({ action: "getTimerStatus" }, (response) => {
      if (response && response.status === "Trial expired, license required") {
        return alert("Trial expired. Please enter a valid license key.");
      }
      const customMinVal = parseInt(customMin.value || 0);
      if (customMinVal <= 0) return alert("Enter a valid duration");
      chrome.runtime.sendMessage({ action: "startTimer", seconds: customMinVal * 60 }, () => syncTimer());
    });
  });

  setInterval(syncTimer, 1000);

  // === LICENSE SYSTEM ===
  function enforcePaywall() {
    trialMessage.textContent = "Trial Expired. Please Purchase a License.";
    licenseInput.classList.remove('hidden');
    linkSection.style.display = 'none';
    timerSection.style.display = 'none';
    document.querySelectorAll('.tab').forEach(tab => tab.style.display = 'none');
    document.getElementById('trialSection').style.display = 'block';
    startFocusBtn.disabled = true;
    input.disabled = true;
    keywordInput.disabled = true;
    document.querySelectorAll('.preset').forEach(preset => preset.disabled = true);
    toggleKeywordListBtn.disabled = true;
    learnTopic.disabled = true;
    learnForm.querySelector('button').disabled = true;
  }

  validateLicense.addEventListener('click', () => {
    const key = licenseKey.value.trim();
    if (key) {
      chrome.runtime.sendMessage({ action: 'validateLicense', key }, (response) => {
        if (response.valid) {
          chrome.storage.local.set({ licenseKey: key });
          trialMessage.textContent = 'Subscribed - Full Access';
          licenseInput.classList.add('hidden');
          document.querySelectorAll('.tab').forEach(tab => tab.style.display = 'flex');
          linkSection.style.display = 'block';
          startFocusBtn.disabled = false;
          input.disabled = false;
          keywordInput.disabled = false;
          document.querySelectorAll('.preset').forEach(preset => preset.disabled = false);
          toggleKeywordListBtn.disabled = false;
          learnTopic.disabled = false;
          learnForm.querySelector('button').disabled = false;
        } else {
          licenseStatus.textContent = 'Invalid key. Try again or buy a license.';
          setTimeout(() => licenseStatus.textContent = '', 3000);
        }
      });
    }
  });

  buyLicense.addEventListener('click', () => chrome.tabs.create({ url: PRODUCT_PAGE_URL }));

  // === AI ROADMAP ===
  learnForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const topic = (learnTopic.value || '').trim();
    if (!topic) return alert('Please enter a topic to learn.');
    chrome.runtime.sendMessage({ action: "getTimerStatus" }, (response) => {
      if (response && response.status === "Trial expired, license required") {
        return alert("Trial expired. Please enter a valid license key.");
      }
      const url = chrome.runtime.getURL('roadmap.html') + '?topic=' + encodeURIComponent(topic);
      chrome.tabs.create({ url });
    });
  });

  // === INITIAL SYNC ===
  syncTimer();

  // On popup open, check if trial expired from storage
  chrome.storage.local.get('trialExpired', (data) => {
    if (data.trialExpired) {
      enforcePaywall();
    }
  });
});