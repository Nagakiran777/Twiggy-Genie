import { useEffect, useState } from "react";
import { get } from "./api";

export function useApi<T>(path: string) {
  const [state, set] = useState<{ path: string; data?: T; error?: boolean }>({ path });
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let stale = false;
    set({ path });
    get<T>(path).then((data) => !stale && set({ path, data })).catch(() => !stale && set({ path, error: true }));
    return () => { stale = true; };
  }, [path, tries]);
  const current = state.path === path ? state : { path };
  return { ...current, retry: () => setTries((n) => n + 1) };
}

export function Photo({ dish, className = "" }: { dish: string; className?: string }) {
  const slug = dish.replace(/ \((Combo|Large|Regular|Special)\)$/, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const [failed, setFailed] = useState("");
  return (
    <div className={`relative grid place-items-center overflow-hidden bg-linear-to-br from-amber-300 via-orange-400 to-pink-500 ${className}`}>
      <span aria-hidden className="absolute text-4xl">🍽️</span>
      {failed !== slug && <img src={`/dishes/${slug}.jpg`} alt={`Illustration of ${dish}`} loading="lazy" onError={() => setFailed(slug)}
        className="relative h-full w-full object-cover transition-transform duration-700 group-hover:scale-105" />}
    </div>
  );
}

export const COVER: Record<string, string> = { "South Indian": "Masala Dosa", Chinese: "Veg Hakka Noodles", "Street Food": "Pav Bhaji", Healthy: "Quinoa Salad", "North Indian": "Paneer Butter Masala", Seafood: "Fish Fry", Biryani: "Hyderabadi Chicken Biryani", Desserts: "Gulab Jamun" };

export const Failed = ({ retry }: { retry: () => void }) => (
  <p role="alert" className="py-10">This didn’t load. Check that the backend is running. <button className="chip" onClick={retry}>Try again</button></p>
);

export const Skeleton = () => (
  <div aria-label="Loading" className="grid gap-8 py-6 sm:grid-cols-3">{[1, 2, 3].map((i) => <div key={i} className="h-56 animate-pulse bg-ink/10" />)}</div>
);
