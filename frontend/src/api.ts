const BASE = import.meta.env.VITE_API_URL ?? "http://localhost:8000";

export type Restaurant = { id: string; name: string; cuisine: string; rating: number; is_open: boolean; price_band: number };
export type Dish = { id: string; name: string; veg_type: "veg" | "egg" | "nonveg"; jain_friendly: boolean; spice_level: number; allergens: string[]; price: number; prep_minutes: number; rating: number };
export type Menu = { restaurant: Restaurant & { city: string; open_hours: string }; dishes: Dish[] };

export async function get<T>(path: string): Promise<T> {
  const res = await fetch(BASE + path);
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  return res.json();
}
