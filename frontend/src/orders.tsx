import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { AddressForm, type Address } from "./account";
import { send, session } from "./api";

type Preview = { confirmation_id: string; total: number; address: string; eta_minutes: number; needs_large_order_confirmation: boolean };
type Order = { id: number; restaurant: string; total: number; status: string; can_cancel: boolean; items: { name: string; quantity: number }[] };
const STAGES = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
const label = (s: string) => s[0] + s.slice(1).toLowerCase().replaceAll("_", " ");

export function Checkout({ cartKey, dishIds, onDone }: { cartKey: string; dishIds: string[]; onDone: () => void }) {
  const [state, setState] = useState<{ key: string; preview: Preview }>();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const [rows, setRows] = useState<Address[]>([]);
  const [picked, setPicked] = useState<number>();
  const [adding, setAdding] = useState(false);
  const chosen = picked ?? rows.find((a) => a.is_default)?.id;
  const preview = state?.key === `${cartKey}${chosen}` ? state.preview : undefined; // any cart or address change hides it
  useEffect(() => { send<Address[]>("GET", "/api/addresses").then(setRows).catch((e) => setNote(e.message)); }, []);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setNote("");
    try { await action(); } catch (e) { setNote((e as Error).message); setState(undefined); }
    setBusy(false);
  }
  const ask = () => run(async () => setState({ key: `${cartKey}${chosen}`, preview: await send<Preview>("POST", "/api/orders/preview", { address_id: chosen, dish_ids: dishIds }) }));
  const place = () => run(async () => {
    await send("POST", "/api/orders", { confirmation_id: preview!.confirmation_id, confirm_large: preview!.needs_large_order_confirmation });
    onDone();
    navigate("/orders");
  });

  return (
    <div className="mt-5">
      <p className="font-semibold">Deliver to</p>
      {rows.map((a) => (
        <label key={a.id} className="card mt-2 flex cursor-pointer gap-3 p-3 has-checked:border-brand">
          <input type="radio" name="address" checked={a.id === chosen} onChange={() => setPicked(a.id)} />
          <span><b>{a.label}</b><br />{a.line}, {a.city}</span>
        </label>
      ))}
      {adding ? <AddressForm onCancel={() => setAdding(false)} onSaved={(r) => { setRows(r); setPicked(r[r.length - 1].id); setAdding(false); }} />
        : <button className="my-3 block font-semibold text-brand" onClick={() => setAdding(true)}>+ Add a new address</button>}
      {preview ? (
        <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} className="border-y-2 border-dashed border-ink/30 py-4">
          <p>Deliver to {preview.address} in about {preview.eta_minutes} min.</p>
          <p className="font-semibold">Total ₹{preview.total}</p>
          {preview.needs_large_order_confirmation && <p className="text-chilli">This is above ₹2,000. Please check it again.</p>}
          <motion.button whileTap={{ scale: 1.15, rotate: -6 }} className="chip mt-3 !border-chilli font-semibold text-chilli" disabled={busy} onClick={place}>
            {preview.needs_large_order_confirmation ? "Yes, place this large order" : "Confirm and order"}
          </motion.button>
        </motion.div>
      ) : <button className="btn w-full" disabled={busy || !dishIds.length} onClick={ask}>Preview order</button>}
      {note && <p role="alert" className="mt-2 text-chilli">{note}</p>}
    </div>
  );
}

export function Orders() {
  const [orders, setOrders] = useState<Order[]>();
  const [note, setNote] = useState("");
  const load = () => send<Order[]>("GET", "/api/orders").then((o) => { setOrders(o); setNote(""); }).catch((e) => setNote(e.message));

  useEffect(() => {
    if (!session.read()) return setNote("Log in from Account to see your orders.");
    load();
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, []);

  return (
    <section className="mx-auto max-w-2xl py-10">
      <h1 className="font-display text-5xl font-extrabold">Your orders</h1>
      <p role="status" className="mt-3">{note || (!orders ? "Loading…" : !orders.length ? "No orders yet." : "")}</p>
      {orders?.map((o) => (
        <motion.article layout key={o.id} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="border-b border-ink/15 py-6">
          <h2 className="font-display text-2xl font-semibold">{o.restaurant}, ₹{o.total}</h2>
          <p className="opacity-70">{o.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")}</p>
          <p className="mt-3 font-semibold">{label(o.status)}</p>
          {o.status !== "CANCELLED" && (
            <div className="mt-2 flex gap-1" aria-hidden>
              {STAGES.map((s, i) => (
                <div key={s} className="h-2 flex-1 bg-ink/15">
                  <motion.div className="h-full origin-left bg-brand" initial={{ scaleX: 0 }} animate={{ scaleX: i <= STAGES.indexOf(o.status) ? 1 : 0 }} transition={{ duration: 0.6 }} />
                </div>
              ))}
            </div>
          )}
          {o.can_cancel && <button className="chip mt-3" onClick={() => send("POST", `/api/orders/${o.id}/cancel`).then(load).catch((e) => setNote(e.message))}>Cancel order</button>}
        </motion.article>
      ))}
    </section>
  );
}
