/* Aureon — "Medical" mode, now just another entry in the existing AI MODEL picker
   (data-model="medical", same sheet-option list as OpenAI/Smart/Gemini/Groq/Code mode/
   Coding/Local) instead of a separate floating button. When state.model === 'medical',
   every typed message goes to the backend's /api/medical/chat instead of the normal AI
   path — detailed, doctor-style explanations, but still behind the backend's own hard
   safety rules (no confirmed diagnosis, no drug+dose, no IV fluid/rate — see
   backend/medical/systemPrompt.js). An emergency red-flag match always short-circuits to
   an urgent message. First time this mode is picked, one short disclaimer is shown as a
   chat message — not a blocking modal. */
(function () {
  var SEEN_DISCLAIMER_KEY = 'aureon_medical_disclaimer_seen';
  var lastModel = null;

  function isOn() { return typeof state !== 'undefined' && state.model === 'medical'; }

  function base() { return String((typeof state !== 'undefined' && state.backendUrl) || 'https://aureone.onrender.com').replace(/\/$/, ''); }

  function watchModelSwitch() {
    if (typeof state === 'undefined') return;
    if (state.model !== lastModel) {
      var enteringMedical = state.model === 'medical' && lastModel !== null;
      lastModel = state.model;
      if (enteringMedical && typeof addMessage === 'function') {
        var seen = false;
        try { seen = localStorage.getItem(SEEN_DISCLAIMER_KEY) === '1'; } catch (e) {}
        if (!seen) {
          addMessage('ai', '🩺 Medical mode chosen. Ye general health information deti hai, doctor jaisi detail ke saath — lekin diagnosis confirm nahi karti, dawai ki dose nahi deti. Emergency jaisa kuch lage to turant emergency care lena. Apni actual health ke liye doctor se zaroor confirm karo.');
          try { localStorage.setItem(SEEN_DISCLAIMER_KEY, '1'); } catch (e) {}
        }
      }
    }
    setTimeout(watchModelSwitch, 400);
  }
  watchModelSwitch();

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

  window.AureonMedical = { chatIntent: chatIntent, isOn: isOn };
})();
