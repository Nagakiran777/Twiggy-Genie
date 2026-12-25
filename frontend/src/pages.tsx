import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { Link, useLocation, useParams, useSearchParams } from "react-router";
import { send, session, type Menu, type Restaurant } from "./api";
import { useCart } from "./cart";
import { Suggestions } from "./suggest";
import { COVER, cuisinePhotos, restaurantPhotos, Failed, Photo, Skeleton, useApi } from "./ui";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
const spring = { type: "spring", stiffness: 260, damping: 30 } as const;

export function Discover() {
  const [params, setParams] = useSearchParams();
  const [home, setHome] = useState(session.read() ? "" : CITIES[0]);
  useEffect(() => { if (session.read()) send<{ city: string }>("GET", "/api/me").then((u) => setHome(u.city)).catch(() => setHome(CITIES[0])); }, []);
  const city = params.get("city") ?? (home || CITIES[0]);
  const [cuisine, setCuisine] = useState("All");
  const [top, setTop] = useState(false);
  const [veg, setVeg] = useState(false);
  const [text, setText] = useState("");
  const [price, setPrice] = useState("");
  const [eta, setEta] = useState("");
  const { data, error, retry } = useApi<Restaurant[]>(`/api/restaurants?city=${city}&veg=${veg}${price && `&max_price=${price}`}${eta && `&max_eta=${eta}`}`);
  const rows = data?.filter((r) => (cuisine === "All" || r.cuisine === cuisine) && (!top || r.rating >= 4) && `${r.name} ${r.cuisine}`.toLowerCase().includes(text.trim().toLowerCase()));
  return (
    <>
      <header className="hero -mx-5 px-5 py-12 text-white sm:mx-0 sm:mt-5 sm:rounded-3xl sm:px-10">
        <h1 className="font-display text-4xl font-extrabold sm:text-5xl">Food you’ll love, delivered</h1>
        {["🍛", "🥟", "🍰"].map((e, i) => <motion.span key={e} aria-hidden className="absolute text-5xl max-sm:hidden" style={{ right: 40 + i * 90, top: 30 + (i % 2) * 30 }} animate={{ y: [0, -14, 0], rotate: [-6, 6, -6] }} transition={{ repeat: Infinity, duration: 4 + i }}>{e}</motion.span>)}
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <select aria-label="Delivery city" value={city} onChange={(e) => setParams({ city: e.target.value })} className="field text-ink sm:w-48">{CITIES.map((c) => <option key={c}>{c}</option>)}</select>
          <input type="search" aria-label="Search restaurants" placeholder="Search for restaurants or dishes" value={text} onChange={(e) => setText(e.target.value)} className="field flex-1 text-ink" />
        </div>
      </header>
      {!text.trim() && <Suggestions />}
      <h2 className="mt-8 font-display text-2xl font-semibold">What’s on your mind?</h2>
      <div className="flex gap-5 overflow-x-auto py-4">
        {Object.keys(COVER).map((c) => (
          <button key={c} aria-pressed={c === cuisine} onClick={() => setCuisine(c === cuisine ? "All" : c)} className="group w-24 shrink-0 cursor-pointer text-sm font-semibold aria-pressed:text-brand">
            <Photo dish={COVER[c]} sources={cuisinePhotos(c)} className="mx-auto h-24 w-24 rounded-full ring-brand ring-offset-2 ring-offset-paper group-aria-pressed:ring-4" />
            <span className="mt-2 block">{c}</span>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2 border-y border-ink/15 py-4">
        <button className="chip" aria-pressed={top} onClick={() => setTop(!top)}>Rated 4 and up</button>
        <button className="chip" aria-pressed={veg} onClick={() => setVeg(!veg)}>Has veg dishes</button>
        <select aria-label="Highest dish price" className="chip bg-paper" value={price} onChange={(e) => setPrice(e.target.value)}><option value="">Any price</option><option value="150">Dishes to ₹150</option><option value="300">Dishes to ₹300</option></select>
        <select aria-label="Delivery time" className="chip bg-paper" value={eta} onChange={(e) => setEta(e.target.value)}><option value="">Any time</option><option value="30">In 30 min</option><option value="45">In 45 min</option></select>
      </div>
      {text.trim() && <h2 className="pt-6 font-display text-2xl font-semibold">Restaurants</h2>}
      {error ? <Failed retry={retry} /> : !rows ? <Skeleton /> : !rows.length ? <p className="py-10">No restaurants match. Try another search or filter.</p> : (
        <ul className="grid gap-6 py-8 sm:grid-cols-2 lg:grid-cols-4">
          {rows.map((r) => (
            <motion.li layout key={r.id} transition={spring} whileHover={{ y: -6 }}>
              <Link to={`/restaurant/${r.id}`} state={r} className="group block">
                <motion.div layoutId={r.id} transition={spring} className="relative">
                  <Photo dish={COVER[r.cuisine]} sources={restaurantPhotos(r.id, r.cuisine)} className={`h-44 rounded-2xl shadow-sm ${r.is_open ? "" : "grayscale"}`} />
                  <span className="absolute bottom-2 left-2 rounded-lg bg-paper px-2 py-1 text-xs font-semibold">{r.is_open ? `${r.eta_minutes} min` : "Closed"}</span>
                </motion.div>
                <h2 className="mt-3 truncate font-display text-lg font-semibold">{r.name}</h2>
                <p className="flex items-center gap-2 text-sm"><span className="rounded bg-good px-1.5 font-semibold text-paper">★ {r.rating.toFixed(1)}</span>{"₹".repeat(r.price_band)}</p>
                <p className="text-sm opacity-60">{r.cuisine}</p>
              </Link>
            </motion.li>
          ))}
        </ul>
      )}
      {text.trim().length >= 2 && <DishResults q={text.trim()} city={city} />}
    </>
  );
}

type Hit = { id: string; name: string; price: number; restaurant_id: string; restaurant: string; rating: number; is_open: boolean; eta_minutes: number; veg_type: string };

function DishResults({ q, city }: { q: string; city: string }) {
  const { data, error, retry } = useApi<Hit[]>(`/api/search/dishes?city=${city}&q=${encodeURIComponent(q)}`);
  const { change, busy } = useCart();
  if (error) return <Failed retry={retry} />;
  if (!data) return <Skeleton />;
  return (
    <section className="py-4">
      <h2 className="font-display text-2xl font-semibold">Dishes</h2>
      {!data.length && <p className="py-4">No dishes match “{q}” in {city}.</p>}
      <ul className="mt-4 grid gap-4 md:grid-cols-2">
        {data.map((d) => (
          <motion.li key={d.id} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="group card flex gap-4 p-4">
            <div className="min-w-0 flex-1">
              <Link to={`/restaurant/${d.restaurant_id}`} className="text-sm font-semibold underline">{d.restaurant}</Link>
              <p className="text-sm opacity-60">★ {d.rating.toFixed(1)}, {d.is_open ? `${d.eta_minutes} min` : "closed"}</p>
              <h3 className="mt-2 font-display text-lg font-semibold">{d.name}</h3>
              <p className={`text-sm ${d.veg_type === "veg" ? "text-good" : "text-chilli"}`}>{d.veg_type === "veg" ? "Vegetarian" : d.veg_type === "egg" ? "Contains egg" : "Non-vegetarian"}</p>
              <p className="font-bold">₹{d.price}</p>
            </div>
            <div className="w-28 shrink-0 text-center"><Photo dish={d.name} className="h-28 w-28 rounded-xl" />
              <button className="chip relative -mt-5 font-bold text-brand" disabled={busy || !d.is_open} onClick={() => change(d.id, 1, true)}>Add</button></div>
          </motion.li>
        ))}
      </ul>
    </section>
  );
}

export function MenuPage() {
  const { id = "" } = useParams();
  const preview = useLocation().state as Restaurant | null;
  const { data, error, retry } = useApi<Menu>(`/api/restaurants/${id}/menu`);
  const [veg, setVeg] = useState(false);
  const { change, busy } = useCart();
  const r = data?.restaurant ?? preview;
  return (
    <>
      <Link to={data ? `/?city=${data.restaurant.city}` : "/"} className="chip my-4 inline-block">Back to restaurants</Link>
      {r && <><motion.div layoutId={id} transition={spring}><Photo dish={COVER[r.cuisine]} sources={restaurantPhotos(id, r.cuisine)} className="h-56 rounded-3xl sm:h-72" /></motion.div>
        <div className="relative -mt-12 mx-3 rounded-2xl border border-ink/10 bg-paper p-5 shadow-lg sm:mx-8"><h1 className="font-display text-3xl font-extrabold sm:text-4xl">{r.name}</h1>
        <p>{r.cuisine}, rated {r.rating.toFixed(1)}{data && `, open ${data.restaurant.open_hours}`}</p>
        {!r.is_open && <p className="text-chilli">Closed now, so it can’t take orders.</p>}</div></>}
      <button className="chip mt-6" aria-pressed={veg} onClick={() => setVeg(!veg)}>Vegetarian only</button>
      {error ? <Failed retry={retry} /> : !data ? <Skeleton /> : (
        <ul className="grid gap-x-12 py-6 md:grid-cols-2">
          {data.dishes.filter((d) => !veg || d.veg_type === "veg").map((d) => (
            <motion.li layout key={d.id} initial={{ opacity: 0, y: 12 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} className="group flex gap-4 border-b border-ink/15 py-5">
              <div className="flex-1">
                <p className={`text-sm ${d.veg_type === "veg" ? "text-brand" : "text-chilli"}`}>{d.veg_type === "veg" ? "Vegetarian" : d.veg_type === "egg" ? "Contains egg" : "Non-vegetarian"}</p>
                <h2 className="font-display text-xl font-semibold">{d.name}</h2>
                <p className="font-semibold">₹{d.price}</p>
                <p className="text-sm opacity-70">Ready in {d.prep_minutes} min, spice {d.spice_level} of 5</p>
                {d.allergens.length > 0 && <p className="text-sm opacity-70">Allergens: {d.allergens.join(", ").replace("_", " ")}</p>}
              </div>
              <div className="w-28 shrink-0 text-center"><Photo dish={d.name} className="h-28 w-28 rounded-xl" />
                <button className="relative -mt-5 cursor-pointer rounded-lg border border-ink/15 bg-paper px-6 py-1.5 font-bold text-brand shadow-md disabled:opacity-40" disabled={busy || !r?.is_open} onClick={() => change(d.id, 1, true)}>Add</button></div>
            </motion.li>
          ))}
        </ul>
      )}
    </>
  );
}
