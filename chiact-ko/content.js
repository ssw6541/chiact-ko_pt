(async () => {
  const ATTRS = ["placeholder", "aria-label", "title"];
  const SKIP_TAGS = new Set([
    "SCRIPT",
    "STYLE",
    "NOSCRIPT",
    "TEXTAREA",
    "CODE",
    "PRE",
  ]);
  const USER_CONTENT = [
    "[contenteditable]",
    '[data-testid="feed-card-author"] button > span',
    '[data-testid="feed-card-head"] a',
    "article section p > span",
    '[data-testid="post-author-row"] button span',
    '[data-testid="post-detail-scroll-area"] p > span',
    '[data-testid="side-menu-profile"] p',
    '[data-testid="profile-biography"] span',
    '[data-testid="profile-content"] dl',
    '[data-testid="profile-content"] a p',
    '[data-testid="latest-post-description"]',
    'div:has(+ div > button[data-testid="profile-username-button"]) p',
    '[data-testid="hitokoto-aside-list"]',
    '[data-testid="hitokoto-post-quote-card"]',
    '[data-testid="hitokoto-story-header"]',
    '[data-testid="notification-feed-preview-card"]',
    'main[class*="event-lp"] [role="tab"]',
    'main[class*="event-lp"] [role="heading"]',
    'main[class*="event-lp"] .prose',
  ].join(",");
  const NUMERIC = new Set([
    "count",
    "days",
    "hours",
    "minutes",
    "year",
    "month",
    "day",
    "hour",
    "minute",
    "index",
    "total",
    "current",
    "max",
    "min",
    "limit",
    "amount",
    "point",
    "points",
    "value",
    "remaining",
    "n",
    "rest",
    "over",
    "number",
    "shortage",
    "maxLength",
    "length",
    "dimension",
    "id",
    "exp",
    "years",
    "overflowFrom",
  ]);
  const NESTED = new Set([
    "start",
    "end",
    "date",
    "weekday",
    "badge_name",
    "rank_name",
  ]);
  const MAX_LENGTH = 400;

  if (document.readyState !== "complete") {
    await new Promise((resolve) => window.addEventListener("load", resolve, { once: true }));
  }
  await new Promise((resolve) => setTimeout(resolve, 300));

  const dict = await (
    await fetch(chrome.runtime.getURL("locales/ko.json"))
  ).json();

  const exact = new Map();
  const patterns = [];
  for (const [src, ko] of Object.entries(dict)) {
    if (!/\{[^}]*\}/.test(src)) {
      exact.set(src, ko);
      continue;
    }
    const names = [];
    let source = "^";
    let literal = "";
    src.split(/\{([^}]*)\}/).forEach((part, i) => {
      if (i % 2) {
        const name = part.split(",")[0].trim();
        names.push(name);
        source += NUMERIC.has(name)
          ? "([\\d,.]+)"
          : name === "weekday"
            ? "([^\\s()]{1,3})"
            : "(.+?)";
      } else {
        source += part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        if (part.length > literal.length) literal = part;
      }
    });
    if (literal.trim())
      patterns.push({ re: new RegExp(source + "$", "s"), names, ko, literal });
  }
  patterns.sort((a, b) => b.literal.length - a.literal.length);

  const cache = new Map();
  function translate(text) {
    const core = text.trim();
    if (!core || core.length > MAX_LENGTH) return null;
    if (exact.has(core)) return exact.get(core);
    if (cache.has(core)) return cache.get(core);
    let result = null;
    for (const p of patterns) {
      if (!core.includes(p.literal)) continue;
      const m = p.re.exec(core);
      if (!m) continue;
      result = p.ko.replace(/\{([^}]*)\}/g, (all, key) => {
        const name = key.split(",")[0].trim();
        const i = p.names.indexOf(name);
        if (i < 0) return all;
        return NESTED.has(name) ? (translate(m[i + 1]) ?? m[i + 1]) : m[i + 1];
      });
      break;
    }
    if (cache.size > 5000) cache.clear();
    cache.set(core, result);
    return result;
  }

  function isUserContent(el) {
    return el.closest(USER_CONTENT) !== null;
  }

  function translateText(node) {
    const el = node.parentElement;
    if (!el || SKIP_TAGS.has(el.tagName) || isUserContent(el)) return;
    const value = node.nodeValue;
    const ko = translate(value);
    if (ko !== null && ko !== value) node.nodeValue = ko;
  }

  function translateAttrs(el) {
    if (isUserContent(el)) return;
    for (const name of ATTRS) {
      const value = el.getAttribute(name);
      if (!value) continue;
      const ko = translate(value);
      if (ko !== null && ko !== value) el.setAttribute(name, ko);
    }
  }

  const ATTR_SELECTOR = ATTRS.map((a) => `[${a}]`).join(",");
  function walk(root) {
    if (root.nodeType === Node.TEXT_NODE) return translateText(root);
    if (root.nodeType !== Node.ELEMENT_NODE) return;
    if (SKIP_TAGS.has(root.tagName) || isUserContent(root)) return;
    translateAttrs(root);
    root.querySelectorAll(ATTR_SELECTOR).forEach(translateAttrs);
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) translateText(n);
  }

  const observer = new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === "childList") {
        r.addedNodes.forEach((n) => n.isConnected && walk(n));
      } else if (r.type === "characterData") {
        if (r.target.isConnected) translateText(r.target);
      } else if (r.target.isConnected) {
        translateAttrs(r.target);
      }
    }
  });

  walk(document.body);
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ATTRS,
  });
})();
