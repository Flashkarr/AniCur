// Переклад інтерфейсу: ключ — український текст, значення — англійський.
// Працює на рівні DOM

const ATTRS = ["placeholder", "title", "aria-label", "alt"];

export function createTranslator(root, dict, rules = []) {
  let lang = "uk";
  const textOrig = new WeakMap();   // текстовий вузол -> оригінал
  const textOut = new WeakMap();    // текстовий вузол -> те, що записали ми
  const attrState = new WeakMap();  // елемент -> { attr: { orig, out } }

  const translate = (raw) => {
    const trimmed = raw.trim();
    if (!trimmed) return raw;
    let out = dict[trimmed];
    if (out === undefined) {
      for (const [re, rep] of rules) {
        if (re.test(trimmed)) { out = trimmed.replace(re, rep); break; }
      }
    }
    if (out === undefined) return raw;
    const lead = raw.slice(0, raw.indexOf(trimmed));
    const trail = raw.slice(raw.indexOf(trimmed) + trimmed.length);
    return lead + out + trail;
  };

  // Вміст textarea — текст користувача, його не чіпаємо; а підказки (placeholder, title) у textarea перекладаються як усюди
  const skip = (el) => !el || el.closest?.("[data-notranslate], script, style, textarea");
  const skipAttrs = (el) => !el || el.closest?.("[data-notranslate], script, style");

  const doText = (node) => {
    if (skip(node.parentElement)) return;
    if (textOut.has(node) && textOut.get(node) === node.data) return;
    const src = node.data;
    textOrig.set(node, src);
    const out = translate(src);
    if (out !== src) { node.data = out; textOut.set(node, out); } else textOut.delete(node);
  };

  const doAttrs = (el) => {
    if (skipAttrs(el)) return;
    for (const a of ATTRS) {
      if (!el.hasAttribute?.(a)) continue;
      const state = attrState.get(el) ?? {};
      const cur = el.getAttribute(a);
      if (state[a] && state[a].out === cur) continue;
      const out = translate(cur);
      state[a] = { orig: cur, out };
      attrState.set(el, state);
      if (out !== cur) el.setAttribute(a, out);
    }
  };

  const walk = (node) => {
    if (node.nodeType === 3) return doText(node);
    if (node.nodeType !== 1) return;
    doAttrs(node);
    const tw = document.createTreeWalker(node, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    let n = tw.nextNode();
    while (n) {
      if (n.nodeType === 3) doText(n); else doAttrs(n);
      n = tw.nextNode();
    }
  };

  const revert = (node) => {
    const tw = document.createTreeWalker(node, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    let n = tw.nextNode();
    while (n) {
      if (n.nodeType === 3) {
        if (textOut.has(n) && textOut.get(n) === n.data) n.data = textOrig.get(n);
        textOut.delete(n);
      } else {
        const st = attrState.get(n);
        if (st) {
          for (const a of Object.keys(st)) if (n.getAttribute(a) === st[a].out) n.setAttribute(a, st[a].orig);
          attrState.delete(n);
        }
      }
      n = tw.nextNode();
    }
  };

  const observer = new MutationObserver((records) => {
    if (lang !== "en") return;
    for (const r of records) {
      if (r.type === "characterData") doText(r.target);
      else if (r.type === "attributes") doAttrs(r.target);
      else r.addedNodes.forEach(walk);
    }
  });

  return {
    setLang(next) {
      lang = next;
      observer.disconnect();
      if (next === "en") walk(root); else revert(root);
      observer.observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
    },
    translate: (s) => (lang === "en" ? translate(s) : s),
  };
}
