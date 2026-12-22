import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { get, type Health, type Restaurant } from "./api";
import "./styles.css";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];

function App() {
  const [city, setCity] = useState(CITIES[0]);
  const [health, setHealth] = useState<Health>();
  const [rows, setRows] = useState<Restaurant[]>();
  const [error, setError] = useState("");

  useEffect(() => {
    let stale = false;
    setRows(undefined);
    setError("");
    Promise.all([get<Health>("/api/health"), get<Restaurant[]>(`/api/restaurants?city=${city}`)])
      .then(([h, r]) => { if (!stale) { setHealth(h); setRows(r); } })
      .catch(() => { if (!stale) setError("Can't load restaurants. Check that the backend and database are running, then reload."); });
    return () => { stale = true; };
  }, [city]);

  return (
    <main className="mx-auto max-w-5xl px-5 py-10">
      <h1 className="font-display text-5xl font-extrabold text-leaf">Twiggy Genie</h1>
      <p className="mt-2">{health ? `Connected: ${health.restaurants} restaurants, ${health.dishes} dishes (${health.env})` : "Connecting…"}</p>
      <nav aria-label="City" className="mt-8 flex flex-wrap gap-2">
        {CITIES.map((c) => (
          <button key={c} onClick={() => setCity(c)} aria-pressed={c === city}
            className="rounded-full border border-leaf px-4 py-2 transition-colors aria-pressed:bg-leaf aria-pressed:text-paper">{c}</button>
        ))}
      </nav>
      {error && <p role="alert" className="mt-6 text-chilli">{error}</p>}
      {!error && !rows && <p className="mt-6">Loading restaurants…</p>}
      <ul className="mt-6 grid gap-x-10 sm:grid-cols-2">
        {!error && rows?.map((r) => (
          <li key={r.id} className="flex justify-between border-b border-ink/15 py-4">
            <div>
              <h2 className="font-display text-xl font-semibold">{r.name}</h2>
              <p className="text-sm">{r.cuisine}, {"₹".repeat(r.price_band)}{!r.is_open && <span className="text-chilli">, closed</span>}</p>
            </div>
            <span className="self-center rounded bg-turmeric px-2 py-1 font-semibold">{r.rating.toFixed(1)}</span>
          </li>
        ))}
      </ul>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
