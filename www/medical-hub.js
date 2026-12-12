/* Aureon — "Medical Mode" toggle, same hook style as AureonAway / AureonDocs / AureonMail.
   ONE button, ON/OFF. When ON, EVERY typed message in the chat goes to the backend's
   /api/medical/chat instead of the normal AI path — detailed, doctor-style explanations,
   but still behind the backend's own hard safety rules (no confirmed diagnosis, no
   drug+dose, no IV fluid/rate — see backend/medical/systemPrompt.js). An emergency
   red-flag match always short-circuits to an urgent message, same as normal mode.
   First time it's switched ON, one short disclaimer is shown as a chat message — not a
   blocking modal — then it just works like any other mode. */
(function () {
  var KEY = 'aureon_medical_mode';
  var SEEN_DISCLAIMER_KEY = 'aureon_medical_disclaimer_seen';

  function isOn() { try { return localStorage.getItem(KEY) === '1'; } catch (e) { return false; } }
  function setOn(v) { try { localStorage.setItem(KEY, v ? '1' : '0'); } catch (e) { /* private mode */ } }

  function base() { return String((typeof state !== 'undefined' && state.backendUrl) || 'https://aureone.onrender.com').replace(/\/$/, ''); }

  function updateButton() {
    var btn = document.getElementById('medical-mode-btn');
    if (!btn) return;
    var on = isOn();
    btn.textContent = on ? '🩺 Medical Mode: ON' : '🩺 Medical Mode';
    btn.style.opacity = on ? '1' : '.7';
    btn.style.borderColor = on ? '#6fdc8c' : 'rgba(255,255,255,.25)';
  }

  function toggle() {
    var turningOn = !isOn();
    setOn(turningOn);
    updateButton();
    if (turningOn && typeof addMessage === 'function') {
      var seen = false;
      try { seen = localStorage.getItem(SEEN_DISCLAIMER_KEY) === '1'; } catch (e) {}
      if (!seen) {
        addMessage('ai', '🩺 Medical Mode ON. Ye general health information deti hai, doctor jaisi detail ke saath — lekin diagnosis confirm nahi karti, dawai ki dose nahi deti. Emergency jaisa kuch lage to turant emergency care lena. Apni actual health ke liye doctor se zaroor confirm karo.\n\nDobara band karne ke liye 🩺 button dabao.');
        try { localStorage.setItem(SEEN_DISCLAIMER_KEY, '1'); } catch (e) {}
      } else {
        addMessage('ai', '🩺 Medical Mode ON.');
      }
    } else if (!turningOn && typeof addMessage === 'function') {
      addMessage('ai', '🩺 Medical Mode OFF — normal chat.');
    }
  }

  async function chatIntent(text) {
    if (!isOn() || typeof state === 'undefined') return false;
    var typing = document.getElementById('typing-indicator');
    if (typing) typing.classList.remove('hidden');
    var reply;
    try {
      var h = await authHeaders();
      var history = (state.currentMessages || []).slice(-8).map(function (m) {
        return { role: m.role === 'user' ? 'user' : 'assistant', content: m.content || m.display || '' };
      });
      var res = await fetch(base() + '/api/medical/chat', {
        method: 'POST', headers: h,
        body: JSON.stringify({ message: text, history: history, consented: true })
      });
      var j = await res.json().catch(function () { return {}; });
      if (res.ok && j.ok) reply = j.reply;
      else reply = 'Medical mode abhi reply nahi de paya: ' + (j.message || j.error || ('server error ' + res.status));
    } catch (e) {
      reply = 'Network ki dikkat, Medical mode abhi reply nahi de paya. Thodi der baad dobara pucho.';
    }
    if (typing) typing.classList.add('hidden');
    if (typeof addMessage === 'function') addMessage('ai', reply);
    try { state.currentMessages.push({ role: 'assistant', content: reply }); if (typeof saveChatSnapshot === 'function') saveChatSnapshot(); } catch (e) { /* display only */ }
    return true;
  }

  function injectButton() {
    var toolbar = document.getElementById('chat-input') && document.getElementById('chat-input').parentElement;
    if (!toolbar || document.getElementById('medical-mode-btn')) return;
    var btn = document.createElement('button');
    btn.id = 'medical-mode-btn';
    btn.type = 'button';
    btn.style.cssText = 'background:none;border:1px solid rgba(255,255,255,.25);color:inherit;border-radius:10px;padding:6px 10px;font-size:12px;cursor:pointer;margin:4px 6px 0 0';
    btn.addEventListener('click', toggle);
    toolbar.insertBefore(btn, toolbar.firstChild);
    updateButton();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', injectButton);
  else injectButton();

  window.AureonMedical = { chatIntent: chatIntent, isOn: isOn, toggle: toggle };
})();
