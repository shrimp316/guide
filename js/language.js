// Each same-origin calculator owns its dictionary and keeps its form state on a language change.
(() => {
  const key = 'brick.language';
  let language = 'ko';
  try {
    const saved = parent === window ? localStorage.getItem(key) : parent.document.documentElement.lang;
    if (saved === 'en') language = saved;
  } catch { /* Storage may be blocked in embedded browsers. */ }
  document.documentElement.lang = language;

  const words = new Map();
  const patterns = [];
  window.registerEnglish = (entries, rules = []) => {
    for (const [source, target] of Object.entries(entries)) words.set(source, target);
    patterns.push(...rules);
  };
  function english(value) {
    if (typeof value !== 'string' || !/[가-힣]/.test(value)) return value;
    const source = value.trim();
    let result = words.get(source);
    if (result === undefined) {
      result = source;
      for (const [pattern, replacement] of patterns) {
        result = result.replace(pattern, replacement);
        if (!/[가-힣]/.test(result)) break;
      }
    }
    return value.replace(source, () => result);
  }
  window.translateEnglish = value => language === 'en' ? english(value) : value;

  const attributes = ['placeholder', 'aria-label', 'title', 'alt', 'data-placeholder'];
  const skip = 'script, style, [contenteditable], [translate="no"], #postModalBody, #postModalTitle, .post-card-title, .comment-body, .comment-author, #userInfo, .latest-post-copy strong';
  const originals = new WeakMap();

  function localize(node, attr) {
    const current = attr ? node.getAttribute(attr) : node.data;
    if (current == null) return;
    const saved = originals.get(node);
    const last = saved?.get(attr);
    if (last && last.output === current && language === 'en') return;
    saved?.delete(attr);
    const source = last?.output === current ? last.source : current;
    const output = language === 'en' && node.parentElement?.classList.contains('official-update-type-edited')
      ? 'Updated' : window.translateEnglish(source);
    if (current === output) return;
    if (language === 'en') {
      if (!saved) originals.set(node, new Map());
      originals.get(node).set(attr, { source, output });
    }
    if (attr) node.setAttribute(attr, output);
    else {
      // Options without an explicit value use their text as the calculator's input.
      const option = node.parentElement;
      if (option?.tagName === 'OPTION' && !option.hasAttribute('value')) option.value = option.value;
      node.data = output;
    }
  }

  function visit(node) {
    if (node.nodeType === Node.TEXT_NODE) return localize(node);
    if (node.nodeType !== Node.ELEMENT_NODE || node.matches(skip)) return;
    for (const attr of attributes) if (node.hasAttribute(attr)) localize(node, attr);
    if (node.tagName === 'TEXTAREA') return;
    for (const child of node.childNodes) visit(child);
  }

  const observer = new MutationObserver(records => {
    for (const record of records) {
      const element = record.target.nodeType === Node.TEXT_NODE ? record.target.parentElement : record.target;
      if (!element?.isConnected || element.closest(skip)) continue;
      if (record.type !== 'attributes' && element.tagName === 'TEXTAREA') continue;
      if (record.type === 'attributes') localize(element, record.attributeName);
      else if (record.type === 'characterData') localize(record.target);
      else for (const child of record.addedNodes) if (child.isConnected) visit(child);
    }
  });

  function applyLanguage(next) {
    observer.disconnect();
    language = next;
    document.documentElement.lang = next;
    visit(document.documentElement);
    if (next === 'en') observer.observe(document.documentElement, {
      subtree: true, childList: true, characterData: true, attributeFilter: attributes
    });
    const toggle = document.getElementById('languageToggle');
    if (toggle) {
      toggle.textContent = next === 'en' ? '한국어' : 'EN';
      toggle.lang = next === 'en' ? 'ko' : 'en';
      toggle.setAttribute('aria-label', next === 'en' ? '한국어로 전환' : 'Switch to English');
      toggle.title = toggle.getAttribute('aria-label');
      document.getElementById('contentIframe')?.contentWindow?.setBrickLanguage?.(next);
    }
  }
  window.setBrickLanguage = next => {
    if (next === language || !['ko', 'en'].includes(next)) return;
    applyLanguage(next);
    window.dispatchEvent(new Event('languagechange'));
  };
  for (const name of ['alert', 'confirm', 'prompt']) {
    const dialog = window[name].bind(window);
    window[name] = (message, ...args) => dialog(window.translateEnglish(message), ...args);
  }
  document.addEventListener('DOMContentLoaded', () => {
    applyLanguage(language);
    document.getElementById('languageToggle')?.addEventListener('click', () => {
      window.setBrickLanguage(language === 'en' ? 'ko' : 'en');
      try { localStorage.setItem(key, language); } catch { /* Keep the in-memory preference. */ }
    });
  });
})();
