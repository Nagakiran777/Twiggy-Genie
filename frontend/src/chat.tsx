import { AnimatePresence, motion } from "motion/react";
import { Fragment, type FormEvent, useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import { AddressForm, type Address } from "./account";
import { BASE, send, session } from "./api";
import { useCart } from "./cart";
import { Photo } from "./ui";
import { recordOnce } from "./voice";

const STEPS: Record<string, string> = { search_restaurants: "Searching restaurants", get_menu: "Reading the menu", add_to_cart: "Updating your cart",
  view_cart: "Checking your cart", preview_order: "Preparing your order summary", place_order: "Placing your order", track_order: "Tracking your order", cancel_order: "Cancelling your order" };

type Msg = { role: "user" | "assistant"; content: string };
const IDEAS = ["Something spicy under ₹300", "A veg dinner in 30 minutes", "Suggest a dessert"];

const load = () => {
  try {
    const saved = JSON.parse(sessionStorage.getItem("genie") ?? "{}");
    return saved.token === session.read() ? saved : {};
  } catch { return {}; }
};

export function GenieDock() {
  const [open, setOpen] = useState(false);
  const [lang, setLang] = useState("auto");
  const [live, setLive] = useState(false); // hands-free conversation
  const [speaking, setSpeaking] = useState(false);
  const [tick, setTick] = useState(0);
  const [wake, setWake] = useState(() => localStorage.getItem("wake") === "on");
  const [hello, setHello] = useState(true);
  useEffect(() => { // on phones the greeting covers the page, so it goes away
    if (window.innerWidth >= 640) return;
    const timer = setTimeout(() => setHello(false), 7000);
    return () => clearTimeout(timer);
  }, []);
  const [echo, setEcho] = useState("");
  const [places, setPlaces] = useState<Address[]>([]);
  const [adding, setAdding] = useState(false);
  const spoken = useRef("");
  const askRef = useRef<(text: string, voice?: boolean) => void>(() => {});
  const [updates, setUpdates] = useState<Record<number, string>>({}); // latest status per order
  const [name, setName] = useState("");
  const asked = useRef<HTMLParagraphElement>(null);
  const greetRef = useRef<(aloud: boolean) => void>(() => {});
  const { pathname } = useLocation();
  const Speech = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;

  useEffect(() => { // order status pushed into the chat
    if (!session.read()) return;
    const stop = new AbortController();
    (async () => {
      const res = await fetch(`${BASE}/api/tracking/stream`, { headers: { Authorization: `Bearer ${session.read()}` }, signal: stop.signal });
      if (!res.ok) return;
      const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        for (const line of value.split("\n").filter(Boolean)) {
          const o = JSON.parse(line);
          setUpdates((u) => ({ ...u, [o.id]: `Order #${o.id}, ${o.restaurant}: ${o.status.toLowerCase().replaceAll("_", " ")}` }));
        }
      }
    })().catch(() => {});
    return () => stop.abort();
  }, [pathname]);

  const [saved] = useState(load);
  const [messages, setMessages] = useState<Msg[]>(saved.messages ?? []);
  const [memory, setMemory] = useState<string[]>(saved.memory ?? []);
  const end = useRef<HTMLDivElement>(null);
  const [tools, setTools] = useState<string[]>([]);
  const [pending, setPending] = useState<{ need_address?: boolean } | null>(saved.pending ?? null);
  useEffect(() => {
    sessionStorage.setItem("genie", JSON.stringify({ token: session.read(), messages, memory, pending }));
    (asked.current ?? end.current)?.scrollIntoView({ block: "start" }); // keep the question and its answer in view
  }, [messages, open]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const { reload, cart, change } = useCart();
  const [cards, setCards] = useState<{ id: string; name: string; price: number; place: string }[]>([]);

  async function ask(content: string, voice = false, address_id?: number) {
    if (!content.trim() || busy) return;
    const history: Msg[] = [...messages, { role: "user", content }];
    setMessages(history);
    setText("");
    setTools([]);
    setBusy(true);
    setCards([]);
    let streamed = "";
    const answer = (reply: string) => setMessages([...history, { role: "assistant", content: reply.replace(/\*|`|^#+\s*|\|/gm, "") }]);
    try {
      const res = await fetch(`${BASE}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.read()}` },
        body: JSON.stringify({ messages: history.slice(-20), pending, memory, voice, address_id }),
      });
      if (!res.ok) throw new Error((await res.json()).detail ?? "Genie couldn’t answer");
      const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        const lines = (buffer + value).split("\n");
        buffer = lines.pop()!;
        for (const line of lines) {
          const event = JSON.parse(line);
          if (event.tool) { setTools((t) => [...t, event.tool]); streamed = ""; setMessages(history); reload(); } // drop text written before the tool ran
          else if (event.delta) { streamed += event.delta; answer(streamed); }
          else { if (voice) say(event.reply); setCards(event.dishes ?? []); answer(event.reply); setPending(event.pending); if (event.memory) setMemory(event.memory); }
        }
      }
      reload();
    } catch (e) { answer((e as Error).message); }
    setBusy(false);
  }

  function say(text: string) {
    const clean = text.replace(/[*#`|_]/g, " ");
    const code = /[\u0900-\u097F]/.test(clean) ? "hi-IN" : /[\u0C00-\u0C7F]/.test(clean) ? "te-IN" : "en-IN";
    const voices = speechSynthesis.getVoices().filter((v) => v.lang.replace("_", "-") === code);
    const speech = new SpeechSynthesisUtterance(clean);
    speech.lang = code;
    spoken.current = clean.toLowerCase();
    speech.voice = voices.find((v) => /natural|online/i.test(v.name)) ?? voices.find((v) => /google/i.test(v.name)) ?? voices[0] ?? null;
    speech.pitch = 1.05;
    speech.onend = speech.onerror = () => setSpeaking(false);
    speechSynthesis.cancel();
    setSpeaking(true);
    speechSynthesis.speak(speech);
  }

  useEffect(() => { // listen, send, wait for the answer to be spoken, listen again
    if (!live || busy || speaking) return;
    const again = () => setTimeout(() => setTick((t) => t + 1), 400);
    return recordOnce((text) => askRef.current(text, true), again, () => setLive(false), lang === "auto" ? "" : lang);
  }, [live, busy, speaking, lang, tick]);
  useEffect(() => { // wait to hear "Genie" (browsers often write it as Jenny or Jini)
    if (!wake || live || !Speech || !session.read()) return;
    const ear = new Speech();
    ear.lang = "en-IN";
    ear.continuous = ear.interimResults = true;
    ear.maxAlternatives = 4;
    ear.onresult = (e: any) => {
      const options = Array.from(e.results[e.results.length - 1]).map((a: any) => a.transcript as string);
      setEcho(options[0]);
      if (options.some((t) => /\b(genie|jeanie|jeannie|jenny|jennie|jini|jinny|jeeni|gini|ginny|g ?nee)|जीनी|जिनी/i.test(t))) {
        ear.onend = null; ear.abort(); setOpen(true); setLive(true); greetRef.current(true);
      }
    };
    ear.onerror = (e: any) => { if (e.error === "not-allowed") setWake(false); };
    ear.onend = () => setTimeout(() => setTick((t) => t + 1), 600);
    const start = setTimeout(() => { try { ear.start(); } catch { setTick((t) => t + 1); } }, 250);
    return () => { clearTimeout(start); ear.onend = null; ear.abort(); };
  }, [wake, live, tick]);
  useEffect(() => { // stop talking when the user cuts in
    if (!speaking || !live || !Speech) return;
    const ear = new Speech();
    ear.lang = "en-IN";
    ear.continuous = ear.interimResults = true;
    ear.onresult = (e: any) => {
      const words: string[] = e.results[e.results.length - 1][0].transcript.toLowerCase().match(/\p{L}+/gu) ?? [];
      const own = words.filter((w) => !spoken.current.includes(w)); // ignore Genie hearing itself
      if (own.length >= 2 || own.some((w) => /^(stop|wait|ruko|bas|genie)$/.test(w))) { speechSynthesis.cancel(); setSpeaking(false); }
    };
    try { ear.start(); } catch { return; }
    return () => ear.abort();
  }, [speaking, live]);
  useEffect(() => { if (pending?.need_address) send<Address[]>("GET", "/api/addresses").then(setPlaces).catch(() => {}); }, [pending]);
  useEffect(() => localStorage.setItem("wake", wake ? "on" : "off"), [wake]);
  useEffect(() => { if (session.read()) send<{ name: string; email: string | null }>("GET", "/api/me").then((u) => setName(u.name || u.email?.split("@")[0] || "")).catch(() => {}); }, [open]);
  greetRef.current = (aloud) => {
    const hello = `Hey ${name || "there"}! What would you like to eat today?`;
    if (!messages.length) setMessages([{ role: "assistant", content: hello }]);
    if (aloud) say(hello);
  };
  askRef.current = ask;
  const submit = (e: FormEvent) => { e.preventDefault(); ask(text); };
  const endChat = () => { setMessages([]); setMemory([]); setPending(null); setTools([]); setCards([]); setUpdates({}); setOpen(false); setLive(false); speechSynthesis.cancel(); };
  return (
    <>
      {!open && hello && (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="card fixed bottom-36 right-4 z-50 max-w-60 p-3 text-sm sm:bottom-28">
          Hey, I’m Genie! {wake ? "Say my name or tap me" : "Tap me"} and I’ll help you order.
          {Speech && !wake && <button className="mt-2 block font-semibold text-brand underline" onClick={() => setWake(true)}>Let me listen for “Genie”</button>}
          {wake && !!echo && <small className="block opacity-60">Heard: {echo}</small>}
          {wake && <button className="mt-2 block underline" onClick={() => setWake(false)}>🎙 Listening for my name. Turn off</button>}
          <button aria-label="Dismiss" className="absolute right-2 top-1" onClick={() => setHello(false)}>×</button>
        </motion.div>
      )}
      <motion.button aria-label="Genie, your food helper" aria-expanded={open} onClick={() => { if (!open && session.read()) greetRef.current(false); setOpen(!open); setWake(true); }}
        animate={{ y: open ? 0 : [0, -6, 0] }} transition={{ repeat: open ? 0 : Infinity, duration: 3 }} whileHover={{ scale: 1.1 }}
        className="btn fixed bottom-16 right-4 z-50 !rounded-full !p-4 text-3xl sm:bottom-6">🧞</motion.button>
      <motion.aside aria-label="Genie chat" initial={false} animate={open ? { x: 0, visibility: "visible" as const } : { x: "110%", transitionEnd: { visibility: "hidden" as const } }} inert={!open} transition={{ type: "spring", stiffness: 280, damping: 32 }}
        className="fixed inset-y-0 right-0 z-40 flex w-full max-w-sm flex-col border-l border-ink/10 bg-paper p-4 pb-36 shadow-2xl sm:pb-24">
        <div className="flex items-center justify-between gap-2"><h2 className="mr-auto font-display text-2xl font-extrabold">Genie</h2>
          <button className="chip" onClick={() => { setOpen(false); setLive(false); speechSynthesis.cancel(); }}>Hide</button><button className="chip" disabled={busy} onClick={endChat}>End chat</button></div>
        {!session.read() ? <p className="mt-6">Genie needs your food preferences. <Link to="/account" className="font-semibold text-brand underline">Log in first</Link>.</p> : <>
          {messages.length < 2 && <div className="mt-4 flex flex-wrap gap-2">{IDEAS.map((i) => <button key={i} className="chip" onClick={() => ask(i)}>{i}</button>)}</div>}
          {!!Object.keys(updates).length && (
            <details className="card mt-2 p-2 text-sm">
              <summary className="cursor-pointer">🛵 {Object.values(updates).at(-1)}</summary>
              {Object.values(updates).slice(0, -1).map((u) => <p key={u} className="mt-1 opacity-70">{u}</p>)}
            </details>
          )}
          <div className="my-3 min-h-0 flex-1 space-y-3 overflow-y-auto" aria-live="polite">
            {messages.map((m, i) => {
              const last = i === messages.length - 1 && m.role === "assistant";
              return (
                <Fragment key={i}>
                  {last && !!tools.length && <p className="text-xs opacity-60">{busy ? "" : "✓ "}{[...new Set(tools)].map((t) => STEPS[t] ?? "Working").join(" · ")}</p>}
                  <motion.p ref={m.role === "user" ? asked : undefined} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }}
                    className={`w-fit max-w-[88%] whitespace-pre-wrap [overflow-wrap:anywhere] rounded-2xl px-4 py-2 ${m.role === "user" ? "ml-auto bg-brand text-white" : "bg-brand-soft"}`}>{m.content}</motion.p>
                </Fragment>
              );
            })}
            {busy && messages.at(-1)?.role === "user" && <p className="text-xs opacity-60">{[...new Set(tools)].map((t) => STEPS[t] ?? "Working").join(" · ")}</p>}
            {busy && <motion.p animate={{ opacity: [0.3, 1, 0.3] }} transition={{ repeat: Infinity, duration: 1.2 }}>Genie is thinking…</motion.p>}
            {cards.map((d) => (
              <motion.div key={d.id} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="group card flex items-center gap-3 p-2">
                <Photo dish={d.name} className="h-14 w-14 shrink-0 rounded-lg" />
                <p className="min-w-0 flex-1 text-sm"><b>{d.name}</b><br />₹{d.price}, {d.place}</p>
                <button className="chip" onClick={() => change(d.id, 1, true)}>Add</button>
              </motion.div>
            ))}
            <div ref={end} />
          </div>
          {!!cart?.items.length && (
            <div aria-label="Live cart" className="card mb-2 max-h-32 overflow-y-auto p-3 text-sm">
              <p className="flex justify-between font-bold"><Link to="/cart" className="underline">Live cart</Link><span>₹{cart.subtotal}</span></p>
              {cart.items.map((i) => <motion.p layout key={i.dish_id} initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }}>{i.quantity} × {i.name}</motion.p>)}
            </div>
          )}
          {pending && !busy && (pending.need_address ? (
            <div className="mb-2 max-h-52 overflow-y-auto">
              {places.map((a) => <button key={a.id} className="chip mb-1 w-full text-left" onClick={() => ask(`Deliver to ${a.label}`, false, a.id)}><b>{a.label}</b>: {a.line}, {a.city}</button>)}
              {adding ? <AddressForm onCancel={() => setAdding(false)} onSaved={(r) => { setPlaces(r); setAdding(false); }} /> : <button className="text-brand underline" onClick={() => setAdding(true)}>+ Add new location</button>}
            </div>
          ) : <button className="btn mb-2" onClick={() => ask("yes")}>Yes, place the order</button>)}
          {!!navigator.mediaDevices && (
            <div className="mb-2 flex items-center gap-2 text-sm">
              <motion.button type="button" className="btn flex-1" onClick={() => { speechSynthesis.cancel(); setSpeaking(false); setLive(!live); }}
                animate={{ opacity: live && !busy && !speaking ? [1, 0.6, 1] : 1 }} transition={{ repeat: live ? Infinity : 0, duration: 1.4 }}>
                {!live ? "🎤 Start talking" : speaking ? "Speaking… tap to stop" : busy ? "Thinking… tap to stop" : "Listening… tap to stop"}
              </motion.button>
              <select aria-label="I speak" value={lang} onChange={(e) => setLang(e.target.value)} className="chip"><option value="auto">Hinglish / auto</option><option value="en">English</option><option value="hi">हिन्दी</option></select>
            </div>
          )}
          <form onSubmit={submit} className="flex gap-2">
            <input value={text} onChange={(e) => setText(e.target.value)} maxLength={500} aria-label="Message Genie" placeholder="Ask for any food" className="field min-w-0 flex-1" />
            <button className="btn" disabled={busy}>Send</button>
          </form>
        </>}
      </motion.aside>
    </>
  );
}
