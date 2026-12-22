const BASE = import.meta.env.VITE_API_URL ?? "http://localhost:8000";

export type Health = { env: string; restaurants: number; dishes: number };
export type Restaurant = { id: string; name: string; cuisine: string; rating: number; is_open: boolean; price_band: number };

export async function get<T>(path: string): Promise<T> {
  const res = await fetch(BASE + path);
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  return res.json();
}
