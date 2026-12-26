import { AnimatePresence, motion } from "motion/react";
import { createContext, type ReactNode, useContext, useEffect, useState } from "react";
import { Link, useLocation } from "react-router";
import { send, session } from "./api";
import { Checkout } from "./orders";
import { Photo } from "./ui";

type Item = { dish_id: string; name: string; price: number; quantity: number; blocked: string | null; restaurant_id: string; restaurant: string; veg_type: string; spice_level: number; allergens: string[]; eta_minutes: number };
type Cart = { items: Item[]; subtotal: number; over_budget: boolean };
type Store = { cart?: Cart; busy: boolean; note: string; change: (id: string, n: number, add?: boolean) => void; clear: () => void; reload: () => void };

const Context = createContext<Store>(null!);
export const useCart = () => useContext(Context);

export function CartProvider({ children }: { children: ReactNode }) {
  const [cart, setCart] = useState<Cart>();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const { pathname } = useLocation();

  const reload = () => {
    if (!session.read()) return setCart(undefined);
    send<Cart>("GET", "/api/cart").then(setCart).catch((e) => setNote(e.message));
  };
  useEffect(() => { setNote(""); reload(); }, [pathname]);
  useEffect(() => { if (note) { const t = setTimeout(() => setNote(""), 3500); return () => clearTimeout(t); } }, [note]);

  async function run(request: () => Promise<Cart>, done = "") {
    setBusy(true);
    try { setCart(await request()); setNote(done); } catch (e) { setNote((e as Error).message); }
    setBusy(false);
  }
  const change = (id: string, n: number, add = false) => {
    if (!session.read()) return setNote("Log in from Account to add dishes.");
    const code = localStorage.getItem("group");
    if (code && add) {
      send<{ items: { dish_id: string; mine: boolean; quantity: number }[] }>("GET", `/api/groups/${code}`)
        .then((g) => send("PUT", `/api/groups/${code}/items/${id}`, { quantity: (g.items.find((i) => i.mine && i.dish_id === id)?.quantity ?? 0) + n }))
        .then(() => setNote("Added to the group order"))
        .catch((e) => { if (/closed|not found/i.test(e.message)) localStorage.removeItem("group"); setNote(e.message); });
      return;
    }
    const have = cart?.items.find((i) => i.dish_id === id)?.quantity ?? 0;
    run(() => send<Cart>("PUT", `/api/cart/items/${id}`, { quantity: add ? have + n : n }), add ? "Added to cart" : "");
  };
  const clear = () => run(() => send<Cart>("DELETE", "/api/cart"));

  return <Context.Provider value={{ cart, busy, note, change, clear, reload }}>{children}</Context.Provider>;
}

export function CartToast() {
  const { note } = useCart();
  return (
    <AnimatePresence>
      {note && <motion.p role="status" initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ opacity: 0 }}
        className="fixed bottom-20 left-4 z-50 max-w-xs rounded-xl bg-ink px-4 py-3 text-paper shadow-xl">{note}</motion.p>}
    </AnimatePresence>
  );
}

export function CartPage() {
  const { cart, busy, change, clear, reload } = useCart();
  const [skip, setSkip] = useState<string[]>([]); // unticked dishes
  if (!session.read()) return <p className="py-10"><Link to="/account" className="underline">Log in</Link> to see your cart.</p>;
  if (!cart) return <p className="py-10">Loading your cart…</p>;
  const picked = (cart?.items ?? []).filter((i) => !i.blocked && !skip.includes(i.dish_id));
  const tick = (ids: string[], on: boolean) => setSkip((s) => on ? s.filter((id) => !ids.includes(id)) : [...s, ...ids]);
  const places = [...new Set(cart.items.map((i) => i.restaurant_id))];
  return (
    <section className="mx-auto max-w-3xl py-8">
      <h1 className="font-display text-5xl font-extrabold">Your cart</h1>
      {!places.length && <p className="mt-6">Your cart is empty. <Link to="/" className="underline">Find food</Link></p>}
      {places.length > 1 && <p className="mt-2 opacity-70">Tick what you want now. Each restaurant is delivered separately.</p>}
      {places.map((place) => {
        const items = cart.items.filter((i) => i.restaurant_id === place);
        return (
          <motion.div layout key={place} initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} className="card mt-6 p-5">
            <label className="flex items-center gap-3">
              <input type="checkbox" className="h-5 w-5 accent-brand" checked={items.every((i) => picked.includes(i))} onChange={(e) => tick(items.map((i) => i.dish_id), e.target.checked)} />
              <Link to={`/restaurant/${place}`} className="font-display text-2xl font-semibold">{items[0].restaurant}</Link>
            </label>
            <p className="text-sm opacity-70">About {Math.max(...items.map((i) => i.eta_minutes))} min</p>
            {items.map((i) => (
              <motion.div layout key={i.dish_id} className="group flex gap-2 border-t sm:gap-4 border-ink/10 py-4">
                <input type="checkbox" aria-label={`Order ${i.name}`} className="mt-9 h-5 w-5 shrink-0 accent-brand" checked={picked.includes(i)} disabled={!!i.blocked} onChange={(e) => tick([i.dish_id], e.target.checked)} />
                <Photo dish={i.name} className="h-16 w-16 shrink-0 rounded-xl sm:h-24 sm:w-24" />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{i.name}</p>
                  <p className={`text-sm ${i.veg_type === "veg" ? "text-good" : "text-chilli"}`}>{i.veg_type === "veg" ? "Vegetarian" : i.veg_type === "egg" ? "Contains egg" : "Non-vegetarian"}, spice {i.spice_level} of 5</p>
                  <p className="text-sm opacity-60">{i.allergens.length ? `Allergens: ${i.allergens.join(", ").replaceAll("_", " ")}` : "No listed allergens"}</p>
                  {i.blocked && <p className="text-sm text-chilli">{i.blocked}. Remove it.</p>}
                  <div className="mt-2 flex flex-wrap items-center gap-2 sm:gap-3">
                    <button className="chip" disabled={busy} aria-label="One less" onClick={() => change(i.dish_id, i.quantity - 1)}>−</button>
                    {i.quantity}
                    <button className="chip" disabled={busy || i.quantity >= 20} aria-label="One more" onClick={() => change(i.dish_id, i.quantity + 1)}>+</button>
                    <button className="text-sm underline" disabled={busy} onClick={() => change(i.dish_id, 0)}>Remove</button>
                    <b className="ml-auto">₹{i.price * i.quantity}</b>
                  </div>
                </div>
              </motion.div>
            ))}
            <p className="border-t border-ink/10 pt-3 text-right font-display text-2xl font-extrabold">₹{items.reduce((s, i) => s + i.price * i.quantity, 0)}</p>
          </motion.div>
        );
      })}
      {places.length > 0 && (
        <div className="card mt-6 p-5">
          <div className="flex items-baseline justify-between"><p>{picked.length} of {cart.items.length} dishes selected</p>
            <p className="font-display text-3xl font-extrabold">₹{picked.reduce((s, i) => s + i.price * i.quantity, 0)}</p></div>
          <Checkout cartKey={JSON.stringify(picked)} dishIds={picked.map((i) => i.dish_id)} onDone={reload} />
          <button className="mt-4 underline" disabled={busy} onClick={clear}>Clear cart</button>
        </div>
      )}
    </section>
  );
}
