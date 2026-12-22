import { motion } from "motion/react";
import { useState } from "react";
import { Link, useLocation, useParams, useSearchParams } from "react-router";
import type { Menu, Restaurant } from "./api";
import { COVER, Failed, Photo, Skeleton, useApi } from "./ui";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
const spring = { type: "spring", stiffness: 260, damping: 30 } as const;

export function Discover() {
  const [params, setParams] = useSearchParams();
  const city = params.get("city") ?? CITIES[0];
  const [cuisine, setCuisine] = useState("All");
  const [top, setTop] = useState(false);
  const { data, error, retry } = useApi<Restaurant[]>(`/api/restaurants?city=${city}`);
  const rows = data?.filter((r) => (cuisine === "All" || r.cuisine === cuisine) && (!top || r.rating >= 4));
  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-6 py-10">
        <h1 className="max-w-2xl font-display text-5xl font-extrabold leading-[0.95] sm:text-7xl">What sounds good in {city}?</h1>
        <label className="text-sm">Deliver in
          <select value={city} onChange={(e) => setParams({ city: e.target.value })} className="chip ml-2 bg-paper">{CITIES.map((c) => <option key={c}>{c}</option>)}</select>
        </label>
      </header>
      <div className="flex flex-wrap gap-2 border-y border-ink/15 py-4">
        {["All", ...Object.keys(COVER)].map((c) => <button key={c} className="chip" aria-pressed={c === cuisine} onClick={() => setCuisine(c)}>{c}</button>)}
        <button className="chip" aria-pressed={top} onClick={() => setTop(!top)}>Rated 4 and up</button>
      </div>
      {error ? <Failed retry={retry} /> : !rows ? <Skeleton /> : !rows.length ? <p className="py-10">Nothing matches. Try another cuisine or turn off the rating filter.</p> : (
        <ul className="grid gap-x-8 gap-y-12 py-10 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map((r, i) => (
            <motion.li layout key={r.id} transition={spring} className={i === 0 ? "sm:col-span-2" : ""}>
              <Link to={`/restaurant/${r.id}`} state={r} className="group block">
                <motion.div layoutId={r.id} transition={spring}><Photo dish={COVER[r.cuisine]} className={i === 0 ? "h-80" : "h-56"} /></motion.div>
                <div className="flex items-start justify-between gap-3 pt-3">
                  <div><h2 className="font-display text-2xl font-semibold">{r.name}</h2>
                    <p className="text-sm opacity-70">{r.cuisine}, {"₹".repeat(r.price_band)}</p>
                    {!r.is_open && <p className="text-sm text-chilli">Closed now</p>}</div>
                  <span className="bg-turmeric px-2 py-1 font-semibold text-[#16211d]">{r.rating.toFixed(1)}</span>
                </div>
              </Link>
            </motion.li>
          ))}
        </ul>
      )}
    </>
  );
}

export function MenuPage() {
  const { id = "" } = useParams();
  const preview = useLocation().state as Restaurant | null;
  const { data, error, retry } = useApi<Menu>(`/api/restaurants/${id}/menu`);
  const [veg, setVeg] = useState(false);
  const r = data?.restaurant ?? preview;
  return (
    <>
      <Link to={data ? `/?city=${data.restaurant.city}` : "/"} className="my-4 inline-block underline">Back to restaurants</Link>
      {r && <><motion.div layoutId={id} transition={spring}><Photo dish={COVER[r.cuisine]} className="h-64 sm:h-96" /></motion.div>
        <h1 className="mt-6 font-display text-4xl font-extrabold sm:text-6xl">{r.name}</h1>
        <p>{r.cuisine}, rated {r.rating.toFixed(1)}{data && `, open ${data.restaurant.open_hours}`}</p>
        {!r.is_open && <p className="text-chilli">Closed now, so it can’t take orders.</p>}</>}
      <button className="chip mt-6" aria-pressed={veg} onClick={() => setVeg(!veg)}>Vegetarian only</button>
      {error ? <Failed retry={retry} /> : !data ? <Skeleton /> : (
        <ul className="grid gap-x-12 py-6 md:grid-cols-2">
          {data.dishes.filter((d) => !veg || d.veg_type === "veg").map((d) => (
            <motion.li layout key={d.id} initial={{ opacity: 0, y: 12 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} className="group flex gap-4 border-b border-ink/15 py-5">
              <div className="flex-1">
                <p className={`text-sm ${d.veg_type === "veg" ? "text-leaf" : "text-chilli"}`}>{d.veg_type === "veg" ? "Vegetarian" : d.veg_type === "egg" ? "Contains egg" : "Non-vegetarian"}</p>
                <h2 className="font-display text-xl font-semibold">{d.name}</h2>
                <p className="font-semibold">₹{d.price}</p>
                <p className="text-sm opacity-70">Ready in {d.prep_minutes} min, spice {d.spice_level} of 5</p>
                {d.allergens.length > 0 && <p className="text-sm opacity-70">Allergens: {d.allergens.join(", ").replace("_", " ")}</p>}
              </div>
              <Photo dish={d.name} className="h-28 w-28 shrink-0" />
            </motion.li>
          ))}
        </ul>
      )}
    </>
  );
}
