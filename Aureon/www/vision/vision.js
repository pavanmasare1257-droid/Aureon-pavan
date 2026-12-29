/* Aureon Vision — manual test panel + the function other code calls to trigger a
 * one-shot "describe what's in front of the camera". On-demand only; no continuous mode.
 * AureonVision.mount(el, { apiBase, getToken, speak })
 * `speak(text)` — hook into whatever Aureon already uses to speak AI responses aloud
 * (its existing TTS pipeline); if omitted, falls back to window.speechSynthesis.
 */
(function () {
  function el(tag, text, css) { const e = document.createElement(tag); if (text) e.textContent = text; if (css) e.style.cssText = css; return e; }
  const plugin = () => (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.AureonVision);

  async function describeNow(opts) {
    const P = plugin();
    if (!P) throw new Error('AureonVision native plugin load nahi hua (APK rebuild hua?)');
    const idToken = await opts.getToken();
    const { description } = await P.describeScene({ backend: opts.apiBase, idToken });
    return description;
  }

  function speakFallback(text) {
    try { const u = new SpeechSynthesisUtterance(text); u.lang = 'hi-IN'; window.speechSynthesis.speak(u); } catch (e) { /* ignore */ }
  }

  function mount(root, opts) {
    root.textContent = '';
    root.appendChild(el('h3', 'Vision — samne kya hai'));
    root.appendChild(el('p', 'Har tap ek hi photo leta hai, describe karta hai, phir bhool jaata hai — kuch save nahi hota.', 'opacity:.7;font-size:12px'));
    const btn = el('button', 'Describe karo'); const out = el('div', '', 'margin-top:10px;white-space:pre-wrap');
    btn.onclick = async () => {
      out.textContent = 'Dekh raha hoon…'; btn.disabled = true;
      try {
        const text = await describeNow(opts);
        out.textContent = text;
        (opts.speak || speakFallback)(text);
      } catch (e) { out.textContent = '⚠ ' + e.message; }
      btn.disabled = false;
    };
    root.append(btn, out);
  }

  window.AureonVision = { mount, describeNow };
})();
