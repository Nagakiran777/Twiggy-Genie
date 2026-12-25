import { BASE, session } from "./api";

/** Record one sentence (ends after a short silence), transcribe it, and return a cancel function. */
export function recordOnce(onText: (text: string) => void, onDone: () => void, onBlocked: () => void, language = "") {
  let cancelled = false;
  let stop = () => {};
  navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }).then((stream) => {
    if (cancelled) return stream.getTracks().forEach((t) => t.stop());
    const audio = new AudioContext();
    const meter = audio.createAnalyser();
    audio.createMediaStreamSource(stream).connect(meter);
    const samples = new Uint8Array(meter.fftSize);
    const recorder = new MediaRecorder(stream);
    const parts: Blob[] = [];
    let heard = 0;
    const started = Date.now();
    const timer = setInterval(() => {
      meter.getByteTimeDomainData(samples);
      const loud = Math.max(...samples.map((s) => Math.abs(s - 128))) > 12;
      if (loud) heard = Date.now();
      const now = Date.now();
      if ((heard && now - heard > 1300) || (!heard && now - started > 8000) || now - started > 15000) stop();
    }, 100);
    stop = () => { clearInterval(timer); if (recorder.state !== "inactive") recorder.stop(); };
    recorder.ondataavailable = (e) => parts.push(e.data);
    recorder.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      audio.close();
      if (heard && !cancelled) {
        const res = await fetch(`${BASE}/api/transcribe?language=${language}`, { method: "POST", body: new Blob(parts, { type: recorder.mimeType }),
          headers: { "Content-Type": recorder.mimeType, Authorization: `Bearer ${session.read()}` } }).catch(() => null);
        const text = res?.ok ? (await res.json()).text : "";
        if (text && !cancelled) onText(text);
      }
      if (!cancelled) onDone();
    };
    recorder.start();
  }).catch(onBlocked);
  return () => { cancelled = true; stop(); };
}
