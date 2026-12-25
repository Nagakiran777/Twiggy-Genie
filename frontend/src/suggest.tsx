import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { send, session } from "./api";
import type { Address } from "./account";
import { useCart } from "./cart";
import { Photo } from "./ui";

type Card = { id: string; name: string; price: number; restaurant: string };
type Data = { title: string; picks: Card[]; usuals: Card[] };

export function Suggestions() {
  const [rows, setRows] = useState<Address[]>([]);
  const [at, setAt] = useState<number>();
  const [data, setData] = useState<Data>();
  const { change, busy } = useCart();
  useEffect(() => { if (session.read()) send<Address[]>("GET", "/api/addresses").then(setRows).catch(() => {}); }, []);
  useEffect(() => { if (session.read()) send<Data>("GET", `/api/suggestions${at ? `?address_id=${at}` : ""}`).then(setData).catch(() => {}); }, [at]);
  if (!data) return null;
  const row = (title: string, cards: Card[]) => !!cards.length && (
    <>
      <h2 className="mt-8 font-display text-2xl font-semibold">{title}</h2>
      <div className="mt-3 flex gap-4 overflow-x-auto pb-3">
        {cards.map((d) => (
          <motion.div key={d.id} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} whileHover={{ y: -5 }} className="group card w-48 shrink-0 p-3">
            <Photo dish={d.name} className="h-28 rounded-xl" />
            <p className="mt-2 truncate font-semibold">{d.name}</p>
            <p className="truncate text-sm opacity-60">{d.restaurant}</p>
            <div className="flex items-center justify-between"><b>₹{d.price}</b><button className="chip" disabled={busy} onClick={() => change(d.id, 1, true)}>Add</button></div>
          </motion.div>
        ))}
      </div>
    </>
  );
  return (
    <section>
      {rows.length > 1 && (
        <label className="mt-6 block text-sm">Suggestions for <select className="chip ml-2" value={at ?? rows.find((a) => a.is_default)?.id} onChange={(e) => setAt(Number(e.target.value))}>{rows.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}</select></label>
      )}
      {row("Your usuals here", data.usuals)}
      {row(data.title, data.picks)}
    </section>
  );
}
