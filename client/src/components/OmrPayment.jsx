import { useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { useMeta } from '../lib/meta.jsx';

const MODES = [['UPI', 'GPay, PhonePe, Paytm'], ['Cash', 'Pay at the shop or on delivery'], ['Card', 'Debit or credit card']];

/** Downscale a phone photo before upload (keeps the request small and fast). */
function shrink(file, max = 1400) {
  return new Promise((resolve, reject) => {
    const img = new Image(); const url = URL.createObjectURL(file);
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url); resolve(c.toDataURL('image/jpeg', 0.88));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That file is not an image')); };
    img.src = url;
  });
}

/**
 * Payment-mode picker in OMR style. Two ways to fill the sheet:
 *  - tap a bubble on screen
 *  - fill a printed sheet with a pen, photograph it, and let the Python/OpenCV service read it (then confirm)
 */
export default function OmrPayment({ value, onChange, amount, billRef }) {
  const meta = useMeta();
  const [tab, setTab] = useState('tap'), [busy, setBusy] = useState(false), [res, setRes] = useState(null), [err, setErr] = useState('');
  const file = useRef();

  const openSheet = async () => {
    try {
      const r = await fetch(`/api/omr/sheet?ref=${encodeURIComponent(billRef || '')}&amount=${encodeURIComponent(amount || '')}`, { headers: { Authorization: 'Bearer ' + localStorage.getItem('token') } });
      if (!r.ok) throw new Error('Sheet is not available');
      window.open(URL.createObjectURL(await r.blob()), '_blank');
    } catch (e) { setErr(e.message); }
  };

  const scan = async f => {
    if (!f) return;
    setBusy(true); setErr(''); setRes(null);
    try { setRes(await api('/omr/scan', { method: 'POST', body: { image: await shrink(f) } })); }
    catch (e) { setErr(e.message); if (e.data?.preview) setRes({ failed: true, preview: e.data.preview, fills: e.data.fills }); }
    finally { setBusy(false); if (file.current) file.current.value = ''; }
  };

  return (
    <div>
      <div className="row"><b>How will you pay?</b>
        <span className="seg" role="tablist">
          <button role="tab" aria-selected={tab === 'tap'} className={tab === 'tap' ? 'on' : ''} onClick={() => setTab('tap')}>Tap a bubble</button>
          <button role="tab" aria-selected={tab === 'scan'} className={tab === 'scan' ? 'on' : ''} onClick={() => setTab('scan')}>Scan OMR sheet</button>
        </span>
      </div>

      {tab === 'tap' && (
        <div className="omr" role="radiogroup" aria-label="Payment mode">
          {MODES.map(([m, hint]) => (
            <button key={m} type="button" role="radio" aria-checked={value === m} className={'bub' + (value === m ? ' on' : '')} onClick={() => onChange(m)}>
              <i /><span>{m}</span><small>{hint}</small>
            </button>
          ))}
        </div>
      )}

      {tab === 'scan' && (
        <div className="stack" style={{ marginTop: 10 }}>
          {!meta.omr ? (
            <div className="note">The OMR scanner service is offline right now. Start it with <span className="kbd">python omr/app.py</span> or use “Tap a bubble”.</div>
          ) : (
            <>
              <p className="sm-t mut">1. Print the sheet · 2. Fill <b>one</b> bubble with a dark pen · 3. Photograph it with all 4 black corners visible.</p>
              <div className="row l">
                <button type="button" className="ghost sm" onClick={openSheet}>Open printable sheet</button>
                <button type="button" className="sm" disabled={busy} onClick={() => file.current?.click()}>{busy ? 'Reading…' : 'Take / choose photo'}</button>
                <input ref={file} type="file" accept="image/*" capture="environment" hidden onChange={e => scan(e.target.files?.[0])} />
              </div>
              {err && <div className="err">{err}</div>}
              {res?.preview && <img className="preview" src={res.preview} alt="Sheet as read by the scanner" />}
              {res?.ok && (
                <div className="info">
                  Scanner read <b>{res.payMode}</b> ({Math.round(res.confidence * 100)}% sure). {res.warnings?.map((w, i) => <span key={i}> {w}</span>)}
                  <div className="row l" style={{ marginTop: 8 }}>
                    <button type="button" className="sm" onClick={() => { onChange(res.payMode); setTab('tap'); }}>Confirm {res.payMode}</button>
                    <button type="button" className="ghost sm" onClick={() => setRes(null)}>Retake</button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
      {value && tab === 'scan' && <p className="sm-t ok">Selected: {value}</p>}
    </div>
  );
}
