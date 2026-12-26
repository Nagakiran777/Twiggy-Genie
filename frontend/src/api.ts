export const BASE = import.meta.env.VITE_API_URL ?? "http://localhost:8000";

export type Restaurant = { id: string; name: string; cuisine: string; rating: number; is_open: boolean; price_band: number; eta_minutes?: number };
export type Dish = { id: string; name: string; veg_type: "veg" | "egg" | "nonveg"; jain_friendly: boolean; spice_level: number; allergens: string[]; price: number; prep_minutes: number; rating: number };
export type Menu = { restaurant: Restaurant & { city: string; open_hours: string }; dishes: Dish[] };

async function wake(url: string): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url).catch(() => null);
    if (res && res.status < 502) return res;
    if (attempt === 6) throw new Error("The server didn’t answer. Try again in a minute.");
    await new Promise((done) => setTimeout(done, attempt * 3000));
  }
}

export async function get<T>(path: string): Promise<T> {
  const res = await wake(BASE + path);
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  return res.json();
}

export const session = {
  read: () => localStorage.getItem("token"),
  save: (token: string | null) => (token ? localStorage.setItem("token", token) : localStorage.removeItem("token")),
};

export async function send<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = session.read();
  const res = await fetch(BASE + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path === "/api/me") session.save(null);
  if (!res.ok) throw new Error(typeof data.detail === "string" ? data.detail : data.detail?.[0]?.msg ?? "Something went wrong");
  return data;
}
