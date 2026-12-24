/* Aureon Storage Scanner — "Other" bucket explorer. Owner's own device only; local, no
 * network call. Mounts a panel matching the phone's own Settings > Storage look, but lets
 * you open "Other" into an actual file list (biggest first) and delete chosen files.
 * Use: AureonStorage.mount(document.getElementById('storageRoot'));
 * Needs the native plugin (android/.../AureonStoragePlugin.java) registered in MainActivity.
 */
(function () {
  function el(tag, text, css) { const e = document.createElement(tag); if (text) e.textContent = text; if (css) e.style.cssText = css; return e; }
  function fmtBytes(n) {
    if (n >= 1e9) return (n / 1e9).toFixed(2) + ' GB';
    if (n >= 1e6) return (n / 1e6).toFixed(1) + ' MB';
    if (n >= 1e3) return (n / 1e3).toFixed(1) + ' KB';
    return n + ' B';
  }
  const COLORS = { Images: '#7c3aed', Videos: '#c084fc', APKs: '#3b82f6', Documents: '#22c55e', Audio: '#f59e0b', Other: '#64748b' };
  const plugin = () => (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.AureonStorage);

  async function mount(root) {
    const P = plugin();
    root.textContent = '';
    if (!P) { root.appendChild(el('p', 'Storage scanner native plugin load nahi hua (APK rebuild hua?).')); return; }

    const status = await P.getStatus();
    if (!status.hasAllFilesAccess) {
      root.appendChild(el('p', '"Other" ke andar files dekhne ke liye "All files access" permission chahiye.'));
      const btn = el('button', 'Access do'); btn.onclick = () => P.requestAllFilesAccess();
      root.appendChild(btn);
      return;
    }

    root.appendChild(el('h3', 'Storage'));
    const scanBtn = el('button', 'Scan karo'); root.appendChild(scanBtn);
    const body = el('div', '', 'margin-top:10px'); root.appendChild(body);

    scanBtn.onclick = async () => {
      body.textContent = 'Scanning… (bade storage par thoda time lagega)';
      let r; try { r = await P.scan({}); } catch (e) { body.textContent = '⚠ ' + (e.message || e); return; }
      render(body, r, P);
    };
  }

  function render(body, r, P) {
    body.textContent = '';
    const cats = Object.entries(r.categoryBytes || {}).sort((a, b) => b[1] - a[1]);
    cats.forEach(([name, bytes]) => {
      const row = el('div', '', 'display:flex;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid #fff2');
      const dot = el('span', '', `width:14px;height:14px;border-radius:50%;background:${COLORS[name] || '#999'};display:inline-block`);
      const label = el('div', '', 'flex:1');
      label.appendChild(el('div', name, 'font-size:16px'));
      label.appendChild(el('div', fmtBytes(bytes), 'opacity:.6;font-size:13px'));
      row.append(dot, label);
      if (name === 'Other') {
        const btn = el('button', 'Dikhao >'); btn.style.cssText = 'padding:4px 10px';
        btn.onclick = () => renderOther(body, r, P);
        row.appendChild(btn);
      }
      body.appendChild(row);
    });
    body.appendChild(el('p', `${r.scannedFiles} files scan hui` + (r.skippedUnreadable ? `, ${r.skippedUnreadable} folders padh nahi paya` : ''), 'opacity:.5;font-size:12px;margin-top:8px'));
  }

  function renderOther(body, r, P) {
    body.textContent = '';
    const back = el('button', '< Wapas'); back.onclick = () => render(body, r, P); body.appendChild(back);
    body.appendChild(el('h4', `Other — ${fmtBytes(r.categoryBytes.Other || 0)}, sabse badi files pehle`));
    const list = el('div'); body.appendChild(list);
    const checked = new Set();

    (r.otherFiles || []).forEach(f => {
      const row = el('div', '', 'display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid #fff1;font-size:13px');
      const cb = document.createElement('input'); cb.type = 'checkbox';
      cb.onchange = () => { if (cb.checked) checked.add(f.path); else checked.delete(f.path); delBtn.textContent = `Delete (${checked.size})`; };
      const txt = el('div', '', 'flex:1;overflow-wrap:anywhere');
      txt.appendChild(el('div', f.displayPath || f.path));
      txt.appendChild(el('div', fmtBytes(f.size), 'opacity:.6'));
      row.append(cb, txt);
      list.appendChild(row);
    });

    const delBtn = el('button', 'Delete (0)'); delBtn.style.cssText = 'margin-top:10px;padding:8px 14px;background:#dc2626;color:#fff;border:none;border-radius:6px';
    delBtn.onclick = async () => {
      if (!checked.size) return;
      if (!confirm(`${checked.size} files permanently delete karni hain?`)) return;
      const res = await P.deleteFiles({ paths: [...checked] });
      const deletedSet = new Set(res.deleted);
      const freed = (r.otherFiles || []).filter(f => deletedSet.has(f.path)).reduce((a, f) => a + f.size, 0);
      r.otherFiles = (r.otherFiles || []).filter(f => !deletedSet.has(f.path));
      r.categoryBytes.Other = Math.max(0, (r.categoryBytes.Other || 0) - freed);
      alert(`Deleted: ${res.deleted.length}, fail: ${res.errors.length + res.refused.length}`);
      renderOther(body, r, P);
    };
    body.appendChild(delBtn);
  }

  window.AureonStorage = { mount };
})();
