function displayNumber(value) {
  if (value == null) return value;
  return String(value).replace(
    /(?:https?:\/\/|mailto:|www\.)[^\s]+|[^\s@]+@[^\s@]+|\b(?:[GPS]|TBO\s*)\d+\b|\b\d+[AB]\b|(?<![\p{L}\d.])\d+(?![\p{L}\d])/giu,
    token => /^(?:https?:|mailto:|www\.)|@/i.test(token)
      ? token
      : token.replace(/\d+/, digits => digits.padStart(2, '0'))
  );
}

function installNumericDisplay(root) {
  const excluded = 'script,style,textarea,pre,code,kbd,samp,[contenteditable]:not([contenteditable="false"])';

  function formatLabel(element) {
    if (element.matches('option[label],optgroup[label]')) element.label = displayNumber(element.label);
  }

  function formatText(node) {
    if (!/\d/.test(node.data)) return;
    const parent = node.parentElement;
    if (!parent || parent.closest(excluded)) return;
    const formatted = displayNumber(node.data);
    if (formatted === node.data) return;
    // Options without explicit values use their text as the value.
    if (parent.matches('option:not([value])')) parent.value = parent.value;
    node.data = formatted;
  }

  function formatNode(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      formatText(node);
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE || node.closest(excluded)) return;
    formatLabel(node);
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(child) {
        if (child.nodeType === Node.ELEMENT_NODE && child.matches(excluded)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    for (let child = walker.nextNode(); child; child = walker.nextNode()) {
      if (child.nodeType === Node.TEXT_NODE) formatText(child);
      else formatLabel(child);
    }
  }

  formatNode(root);
  const observer = new MutationObserver(records => {
    const changed = new Set();
    for (const record of records) {
      if (record.type === 'characterData') changed.add(record.target);
      else for (const node of record.addedNodes) changed.add(node);
    }
    for (const node of changed) {
      if (!node.isConnected) continue;
      let ancestor = node.parentNode;
      while (ancestor && !changed.has(ancestor)) ancestor = ancestor.parentNode;
      if (!ancestor) formatNode(node);
    }
  });
  observer.observe(root, {subtree: true, childList: true, characterData: true});
}
