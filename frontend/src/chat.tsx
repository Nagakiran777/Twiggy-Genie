import { AnimatePresence, motion } from "motion/react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { BASE, session } from "./api";
import { useCart } from "./cart";
import { Photo } from "./ui";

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
  const [saved] = useState(load);
  const [messages, setMessages] = useState<Msg[]>(saved.messages ?? []);
  const [memory, setMemory] = useState<string[]>(saved.memory ?? []);
  const end = useRef<HTMLDivElement>(null);
  const [tools, setTools] = useState<string[]>([]);
  const [pending, setPending] = useState<object | null>(saved.pending ?? null);
  useEffect(() => {
    sessionStorage.setItem("genie", JSON.stringify({ token: session.read(), messages, memory, pending }));
    end.current?.scrollIntoView({ block: "nearest" });
  }, [messages, memory, pending, tools, open]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const { reload, cart, change } = useCart();
  const [cards, setCards] = useState<{ id: string; name: string; price: number; place: string }[]>([]);

  async function ask(content: string) {
    if (!content.trim() || busy) return;
    const history: Msg[] = [...messages, { role: "user", content }];
    setMessages(history);
    setText("");
    setTools([]);
    setBusy(true);
    setCards([]);
    let streamed = "";
    const answer = (reply: string) => setMessages([...history, { role: "assistant", content: reply }]);
    try {
      const res = await fetch(`${BASE}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.read()}` },
        body: JSON.stringify({ messages: history.slice(-20), pending, memory }),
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
          if (event.tool) { setTools((t) => [...t, event.tool]); streamed = ""; reload(); }
          else if (event.delta) { streamed += event.delta; answer(streamed); }
          else { setCards(event.dishes ?? []); answer(event.reply); setPending(event.pending); if (event.memory) setMemory(event.memory); }
        }
      }
      reload();
    } catch (e) { answer((e as Error).message); }
    setBusy(false);
  }

  const submit = (e: FormEvent) => { e.preventDefault(); ask(text); };
  const endChat = () => { setMessages([]); setMemory([]); setPending(null); setTools([]); setOpen(false); };
  return (
    <>
      <motion.button aria-label="Genie, your food helper" aria-expanded={open} onClick={() => setOpen(!open)}
        animate={{ y: open ? 0 : [0, -6, 0] }} transition={{ repeat: open ? 0 : Infinity, duration: 3 }} whileHover={{ scale: 1.1 }}
        className="btn fixed bottom-16 right-4 z-50 !rounded-full !p-4 text-3xl sm:bottom-6">🧞</motion.button>
      <motion.aside aria-label="Genie chat" initial={false} animate={{ x: open ? 0 : "110%" }} inert={!open} transition={{ type: "spring", stiffness: 280, damping: 32 }}
        className="fixed inset-y-0 right-0 z-40 flex w-full max-w-sm flex-col border-l border-ink/10 bg-paper p-4 pb-36 shadow-2xl sm:pb-24">
        <div className="flex items-center justify-between gap-2"><h2 className="mr-auto font-display text-2xl font-extrabold">Genie</h2>
          <button className="chip" onClick={() => setOpen(false)}>Hide</button><button className="chip" disabled={busy} onClick={endChat}>End chat</button></div>
        {!session.read() ? <p className="mt-6">Genie needs your food preferences. <Link to="/account" className="font-semibold text-brand underline">Log in first</Link>.</p> : <>
          {!messages.length && <div className="mt-4 flex flex-wrap gap-2">{IDEAS.map((i) => <button key={i} className="chip" onClick={() => ask(i)}>{i}</button>)}</div>}
          <div className="my-3 min-h-0 flex-1 space-y-3 overflow-y-auto" aria-live="polite">
            {messages.map((m, i) => (
              <motion.p key={i} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }}
                className={`max-w-[88%] whitespace-pre-wrap rounded-2xl px-4 py-2 ${m.role === "user" ? "ml-auto bg-brand text-white" : "bg-brand-soft"}`}>{m.content}</motion.p>
            ))}
            {tools.map((t, i) => (
              <motion.p key={`${t}${i}`} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} className="flex items-center gap-2 text-sm opacity-70">
                {busy && i === tools.length - 1
                  ? <span aria-hidden className="h-3 w-3 animate-spin rounded-full border-2 border-brand border-t-transparent" />
                  : <span aria-hidden className="font-bold text-good">✓</span>}
                {STEPS[t] ?? "Working"}
              </motion.p>
            ))}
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
          {pending && !busy && <button className="btn mb-2" onClick={() => ask("yes")}>Yes, place the order</button>}
          <form onSubmit={submit} className="flex gap-2">
            <input value={text} onChange={(e) => setText(e.target.value)} maxLength={500} aria-label="Message Genie" placeholder="Ask for any food" className="field min-w-0 flex-1" />
            <button className="btn" disabled={busy}>Send</button>
          </form>
        </>}
      </motion.aside>
    </>
  );
}
