const defaultRedirect = "https://www.notion.so/Your-To-Do";

const blockedWords = [
  "porn", "pornhub", "xvideos", "xnxx", "redtube", "spank", "hentai", "nsfw", "nnn",
  "milf", "xhamster", "desi", "boobs", "xxx", "nude", "sex", "camgirl", "erotic", "onlyfans",
  "brazzers", "bangbros", "jav", "tushy", "lesbian", "anal", "fap", "jerk", "camsex", "xart",
  "naked", "busty", "adult", "blowjob", "deepthroat", "gape", "webcam", "strip", "babes",
  "ebony", "asianporn", "gayporn", "3dporn", "bdsm", "fetish", "amateur", "18plus", "xxxvideo",
  "freeporn", "camshow", "nudes", "liveporn", "pornstar", "hotgirls", "fapping", "bigboobs",
  "pornx", "porn123", "fuck", "pussy", "creampie", "interracial", "hardcore", "doggystyle",
  "oral", "squirting", "lingerie", "nudity", "slut", "threesome", "orgy", "kinky", "teens",
  "stepmom", "stepsis", "vrporn", "sexstories", "adultgames", "cumshot", "sexchat", "incest",
  "taboo", "moan", "stripchat", "boobies", "xxxhub", "hardporn", "hdporn"
];

const GUMROAD_API_KEY = 'lHriFU1TKWOaXFKl1_shoPAs3v72ga0BP7CbPxNStH0';
const GUMROAD_PRODUCT_ID = 'dksvwofAfb46H0JeI8oT1w==';
const PRODUCT_PAGE_URL = 'https://contentvault.gumroad.com/l/focusredirect';

let focusTimer = null;
let endTime = null;
let initialSeconds = 0;
let isTrialExpired = false;

function updateRules(redirectTo, customWords) {
  const words = [...blockedWords, ...customWords];
  const rules = words.map((word, index) => ({
    id: index + 1,
    priority: 1,
    action: { type: "redirect", redirect: { url: redirectTo } },
    condition: { urlFilter: `*${word}*`, resourceTypes: ["main_frame"] }
  }));

  chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: rules.map(r => r.id),
    addRules: rules
  });
}

function checkTrialStatus(now) {
  chrome.storage.local.get(['trialStart', 'licenseKey'], (data) => {
    const hasLicense = !!data.licenseKey;
    const trialDuration = 24 * 60 * 60 * 1000; // 24 hours
    isTrialExpired = !hasLicense && (now - (data.trialStart || 0) > trialDuration);
    chrome.storage.local.set({ trialExpired: isTrialExpired });
    if (isTrialExpired) {
      disableFeaturesSilently();
      chrome.runtime.sendMessage({ action: "showLicensePrompt" }).catch(() => {});
    } else {
      chrome.runtime.sendMessage({ action: "enableFeatures" }).catch(() => {});
    }
  });
}

function disableFeaturesSilently() {
  chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: blockedWords.map((_, i) => i + 1) });
  if (focusTimer) {
    clearInterval(focusTimer);
    focusTimer = null;
    chrome.action.setBadgeText({ text: "" });
    chrome.storage.local.remove("endTime");
  }
}

chrome.runtime.onInstalled.addListener(() => {
  console.log("Extension installed, initializing trial...");
  const now = Date.now();
  const userHash = btoa(navigator.userAgent + chrome.runtime.id);

  chrome.storage.sync.get(['trialStart', 'userHash'], (syncData) => {
    chrome.storage.local.get(['trialStart', 'userHash', 'licenseKey'], (localData) => {
      if (!syncData.trialStart || !syncData.userHash) {
        console.log("No sync trial found — setting fresh trial in both storages");
        chrome.storage.sync.set({ trialStart: now, userHash });
        chrome.storage.local.set({ trialStart: now, userHash });
      } else {
        console.log("Sync trial found:", syncData.trialStart);
        if (!localData.trialStart || localData.userHash !== syncData.userHash) {
          console.log("Restoring local trial from sync (prevents reset)");
          chrome.storage.local.set({
            trialStart: syncData.trialStart,
            userHash: syncData.userHash
          });
        }
      }
      checkTrialStatus(now);
    });
  });

  chrome.storage.sync.get(["redirectUrl", "customBlockedWords"], (data) => {
    const redirectTo = data.redirectUrl || defaultRedirect;
    const customWords = Array.isArray(data.customBlockedWords) ? data.customBlockedWords : [];
    updateRules(redirectTo, customWords);
  });

  chrome.action.setBadgeText({ text: "" });
  chrome.alarms.create('trialCheck', { periodInMinutes: 1 });
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'trialCheck') {
    checkTrialStatus(Date.now());
  }
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "sync" && (changes.redirectUrl || changes.customBlockedWords)) {
    chrome.storage.sync.get(["redirectUrl", "customBlockedWords"], (data) => {
      const redirectTo = data.redirectUrl || defaultRedirect;
      const customWords = Array.isArray(data.customBlockedWords) ? data.customBlockedWords : [];
      updateRules(redirectTo, customWords);
    });
  }
});

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "getTrialStatus") {
    chrome.storage.local.get(['trialExpired'], (data) => {
      sendResponse({ trialExpired: !!data.trialExpired });
    });
    return true;
  }

  if (isTrialExpired && !["validateLicense", "getTimerStatus", "getLicenseStatus"].includes(request.action)) {
    sendResponse({ status: "Trial expired, license required" });
    return true;
  }

  if (request.action === "updateRedirect") {
    chrome.storage.sync.set({ redirectUrl: request.url }, () => {
      chrome.storage.sync.get("customBlockedWords", (data) => {
        updateRules(request.url, data.customBlockedWords || []);
        sendResponse({ status: "Redirect URL updated" });
      });
    });
    return true;
  } else if (request.action === "addKeyword") {
    chrome.storage.sync.get("customBlockedWords", (data) => {
      const words = Array.isArray(data.customBlockedWords) ? data.customBlockedWords : [];
      words.push(request.keyword);
      chrome.storage.sync.set({ customBlockedWords: words }, () => {
        chrome.storage.sync.get("redirectUrl", (rdata) => {
          updateRules(rdata.redirectUrl || defaultRedirect, words);
          sendResponse({ status: "Keyword added", keywords: words });
        });
      });
    });
    return true;
  } else if (request.action === "removeKeyword") {
    chrome.storage.sync.get("customBlockedWords", (data) => {
      let words = Array.isArray(data.customBlockedWords) ? data.customBlockedWords : [];
      words = words.filter((_, i) => i !== request.index);
      chrome.storage.sync.set({ customBlockedWords: words }, () => {
        chrome.storage.sync.get("redirectUrl", (rdata) => {
          updateRules(rdata.redirectUrl || defaultRedirect, words);
          sendResponse({ status: "Keyword removed", keywords: words });
        });
      });
    });
    return true;
  } else if (request.action === "editKeyword") {
    chrome.storage.sync.get("customBlockedWords", (data) => {
      let words = Array.isArray(data.customBlockedWords) ? data.customBlockedWords : [];
      if (request.index < words.length) words[request.index] = request.keyword;
      chrome.storage.sync.set({ customBlockedWords: words }, () => {
        chrome.storage.sync.get("redirectUrl", (rdata) => {
          updateRules(rdata.redirectUrl || defaultRedirect, words);
          sendResponse({ status: "Keyword edited", keywords: words });
        });
      });
    });
    return true;
  } else if (request.action === "startTimer") {
    if (focusTimer) clearInterval(focusTimer);
    initialSeconds = request.seconds;
    endTime = Date.now() + request.seconds * 1000;
    chrome.storage.local.set({ endTime });
    focusTimer = setInterval(() => {
      const secondsLeft = Math.max(0, Math.floor((endTime - Date.now()) / 1000));
      if (secondsLeft <= 0) {
        clearInterval(focusTimer);
        focusTimer = null;
        chrome.storage.local.remove("endTime");
        chrome.action.setBadgeText({ text: "" });
        if (!isTrialExpired) {
          chrome.notifications.create({
            type: "basic",
            iconUrl: chrome.runtime.getURL("icon128.png"),
            title: "Focus Redirect",
            message: "Your deep focus session has ended! Great job!",
            priority: 2
          });
          chrome.tabs.create({ url: chrome.runtime.getURL("success.html") });
        }
      }
    }, 1000);
    sendResponse({ status: "Timer started" });
    return true;
  } else if (request.action === "getTimerStatus") {
    if (isTrialExpired) {
      return sendResponse({ status: "Trial expired, license required" });
    }
    chrome.storage.local.get('endTime', (data) => {
      if (data.endTime) {
        const left = Math.max(0, Math.floor((data.endTime - Date.now()) / 1000));
        const minutesLeft = Math.ceil(left / 60);
        chrome.action.setBadgeText({ text: minutesLeft > 0 ? minutesLeft.toString() : "" });
        chrome.action.setBadgeBackgroundColor({ color: "#4CAF50" });
        sendResponse({ secondsLeft: left, isRunning: true, totalSeconds: initialSeconds });
      } else {
        sendResponse({ status: "No timer running" });
      }
    });
    return true;
  } else if (request.action === 'disableFeatures') {
    disableFeaturesSilently();
  } else if (request.action === 'enableFeatures') {
    chrome.storage.sync.get(["redirectUrl", "customBlockedWords"], (data) => {
      const redirectTo = data.redirectUrl || defaultRedirect;
      const customWords = Array.isArray(data.customBlockedWords) ? data.customBlockedWords : [];
      updateRules(redirectTo, customWords);
    });
    isTrialExpired = false;
    chrome.storage.local.set({ trialExpired: false }); // clear expired flag
  } else if (request.action === 'validateLicense') {
    fetch(`https://api.gumroad.com/v2/licenses/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ product_id: GUMROAD_PRODUCT_ID, license_key: request.key, access_token: GUMROAD_API_KEY })
    })
      .then(response => response.json())
      .then(data => {
        const valid = data.success && data.uses === 1;
        if (valid) {
          chrome.storage.local.set({ licenseKey: request.key });
          chrome.storage.sync.set({ licenseKey: request.key });
          isTrialExpired = false;
          chrome.runtime.sendMessage({ action: "enableFeatures" }).catch(() => {});
        }
        sendResponse({ valid });
      })
      .catch(() => sendResponse({ valid: false }));
    return true;
  }
  return true;
});

function sendTimerUpdate(secondsLeft, totalSeconds) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({ action: "updateTimer", secondsLeft, totalSeconds }, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        resolve(response);
      }
    });
  });
}

setInterval(() => {
  chrome.storage.local.get('endTime', (data) => {
    if (data.endTime && !isTrialExpired) {
      const secondsLeft = Math.max(0, Math.floor((data.endTime - Date.now()) / 1000));
      if (secondsLeft > 0) {
        sendTimerUpdate(secondsLeft, initialSeconds).catch(() => {});
      } else {
        chrome.storage.local.remove("endTime");
        if (focusTimer) {
          clearInterval(focusTimer);
          focusTimer = null;
          chrome.action.setBadgeText({ text: "" });
          if (!isTrialExpired) {
            chrome.notifications.create({
              type: "basic",
              iconUrl: chrome.runtime.getURL("icon128.png"),
              title: "Focus Redirect",
              message: "Your deep focus session has ended! Great job!",
              priority: 2
            });
            chrome.tabs.create({ url: chrome.runtime.getURL("success.html") });
          }
        }
      }
    }
  });
}, 1000);