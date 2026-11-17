import { useEffect, useId, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats as F } from 'html5-qrcode';
import { Modal } from './ui.jsx';

/** Camera barcode scanner (EAN/UPC/Code128/QR). Falls back to typing the number when the camera is unavailable. */
export default function BarcodeScanner({ onDetect, onClose }) {
  const id = 'scan-' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const [err, setErr] = useState(''), [manual, setManual] = useState(''), [ready, setReady] = useState(false);

  useEffect(() => {
    if (!window.isSecureContext) { setErr('The camera only works on https:// or localhost. You can type the number below.'); return; }
    if (!navigator.mediaDevices?.getUserMedia) { setErr('This browser cannot open the camera. Type the number below.'); return; }
    const scanner = new Html5Qrcode(id, {
      verbose: false,
      formatsToSupport: [F.EAN_13, F.EAN_8, F.UPC_A, F.UPC_E, F.CODE_128, F.CODE_39, F.QR_CODE],
      experimentalFeatures: { useBarCodeDetectorIfSupported: true },
    });
    let done = false, dead = false;
    scanner.start(
      { facingMode: 'environment' },
      { fps: 10, qrbox: (w, h) => ({ width: Math.max(120, Math.min(w - 20, 320)), height: Math.max(90, Math.min(h - 20, 170)) }) },
      text => { if (!done) { done = true; onDetect(text.trim()); } },
      () => {},
    ).then(() => { if (!dead) setReady(true); }).catch(e => setErr(/denied|permission/i.test(String(e)) ? 'Camera permission denied. Allow it in the browser, or type the number below.' : 'Could not start the camera. Type the number below.'));
    return () => {
      dead = true;
      Promise.resolve().then(() => (scanner.isScanning ? scanner.stop() : null)).then(() => scanner.clear()).catch(() => {});
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Modal title="Scan a barcode" onClose={onClose}>
      {!err && <div id={id} className="scanbox" />}
      {!err && !ready && <p className="mut sm-t">Starting the camera… allow access when your browser asks.</p>}
      {!err && ready && <p className="mut sm-t">Hold the barcode inside the frame. It is read automatically.</p>}
      {err && <div className="note">{err}</div>}
      <form onSubmit={e => { e.preventDefault(); if (manual.trim()) onDetect(manual.trim()); }} className="row l" style={{ marginTop: 10, alignItems: 'flex-end' }}>
        <label style={{ flex: 1, margin: 0 }}>Or type the barcode number<input inputMode="numeric" value={manual} onChange={e => setManual(e.target.value)} placeholder="8901058000290" /></label>
        <button disabled={!manual.trim()}>Use number</button>
      </form>
    </Modal>
  );
}
