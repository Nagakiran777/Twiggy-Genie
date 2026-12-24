import { AnimatePresence, motion } from "motion/react";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { send, session } from "./api";

type User = { email: string | null; name: string; address: string; city: string; diet: string; allergens: string[]; budget: number | null };
export type Address = { id: number; label: string; line: string; city: string; is_default: boolean };
const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
const ALLERGENS = ["dairy", "gluten", "soy", "peanut", "tree_nut", "egg", "shellfish"];
const DIETS: Record<string, string> = { veg: "Vegetarian", jain: "Jain", eggetarian: "Eggetarian", nonveg: "Anything (veg and non-veg)" };
const read = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); return new FormData(e.currentTarget); };

export function AddressForm({ start, onSaved, onCancel }: { start?: Address; onSaved: (rows: Address[]) => void; onCancel: () => void }) {
  const [note, setNote] = useState("");
  const submit = (e: FormEvent<HTMLFormElement>) => {
    const body = Object.fromEntries(read(e));
    send<Address[]>(start ? "PUT" : "POST", `/api/addresses${start ? `/${start.id}` : ""}`, { ...body, make_default: "make_default" in body })
      .then(onSaved).catch((x) => setNote(x.message));
  };
  return (
    <motion.form initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} onSubmit={submit} className="mt-3 grid gap-3">
      <input name="label" required maxLength={30} placeholder="Label, such as Home or Work" defaultValue={start?.label} className="field" />
      <input name="line" required minLength={5} placeholder="Flat, street and area" defaultValue={start?.line} className="field" />
      <select name="city" aria-label="City" defaultValue={start?.city} className="field">{CITIES.map((c) => <option key={c}>{c}</option>)}</select>
      <label><input type="checkbox" name="make_default" defaultChecked={start?.is_default} className="mr-2" />Make this my default</label>
      <div className="flex gap-3"><button className="btn">Save address</button><button type="button" className="chip" onClick={onCancel}>Cancel</button></div>
      <p role="alert" className="text-chilli">{note}</p>
    </motion.form>
  );
}

function Card({ title, action, onAction, children }: { title: string; action: string; onAction: () => void; children: ReactNode }) {
  return (
    <motion.section layout initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} className="card p-6">
      <div className="flex items-center justify-between"><h2 className="font-display text-2xl font-semibold">{title}</h2><button className="chip" onClick={onAction}>{action}</button></div>
      <div className="mt-4">{children}</div>
    </motion.section>
  );
}

export function Account() {
  const [token, setToken] = useState(session.read());
  const [user, setUser] = useState<User>();
  const [rows, setRows] = useState<Address[]>([]);
  const [editing, setEditing] = useState<string>("");
  const [signup, setSignup] = useState(false);
  const [note, setNote] = useState("");
  const refresh = () => send<User>("GET", "/api/me").then(setUser);
  const saved = (r: Address[]) => { setRows(r); setEditing(""); refresh(); };

  useEffect(() => {
    if (token) refresh().then(() => send<Address[]>("GET", "/api/addresses").then(setRows)).catch((e) => { setNote(e.message); setToken(session.read()); });
  }, [token]);

  const enter = (e: FormEvent<HTMLFormElement>) => {
    const body = Object.fromEntries(read(e));
    send<{ token: string }>("POST", `/api/auth/${signup ? "signup" : "login"}`, body)
      .then((r) => { session.save(r.token); setNote(""); setToken(r.token); }).catch((x) => setNote(x.message));
  };
  const update = (change: object) => send<User>("PUT", "/api/me", { ...user, ...change }).then((u) => { setUser(u); setEditing(""); setNote(""); }).catch((x) => setNote(x.message));
  const logout = async () => { await send("POST", "/api/auth/logout").catch(() => {}); session.save(null); setToken(null); setUser(undefined); setRows([]); };
  const toggle = (name: string) => setEditing(editing === name ? "" : name);

  if (!token) return (
    <motion.section initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} className="card mx-auto mt-10 max-w-md p-8">
      <h1 className="font-display text-4xl font-extrabold">{signup ? "Create your account" : "Welcome back"}</h1>
      <form onSubmit={enter} className="mt-6 grid gap-4">
        <input name="email" type="email" required placeholder="Email" aria-label="Email" className="field" />
        <input name="password" type="password" required minLength={8} placeholder="Password, 8 or more characters" aria-label="Password" className="field" />
        <button className="btn">{signup ? "Create account" : "Log in"}</button>
      </form>
      <button className="mt-4 underline" onClick={() => setSignup(!signup)}>{signup ? "I have an account" : "Create an account"}</button>
      <p role="alert" className="mt-3 text-chilli">{note}</p>
    </motion.section>
  );
  if (!user) return <p className="py-10">{note || "Loading…"}</p>;
  return (
    <div className="mx-auto grid max-w-2xl gap-6 py-8">
      <Card title="Your details" action={editing === "details" ? "Cancel" : "Edit"} onAction={() => toggle("details")}>
        {editing === "details" ? (
          <form onSubmit={(e) => update(Object.fromEntries(read(e)))} className="grid gap-3">
            <input name="name" aria-label="Name" placeholder="Name" defaultValue={user.name} className="field" /><button className="btn">Save</button>
          </form>
        ) : <><p className="text-xl font-semibold">{user.name || "Add your name"}</p><p className="opacity-70">{user.email}</p></>}
      </Card>
      <Card title="Food preferences" action={editing === "food" ? "Cancel" : "Edit"} onAction={() => toggle("food")}>
        {editing === "food" ? (
          <form onSubmit={(e) => { const f = read(e); update({ diet: f.get("diet"), allergens: f.getAll("allergens"), budget: Number(f.get("budget")) || null }); }} className="grid gap-3">
            <label htmlFor="diet" className="font-semibold">What do you eat?</label>
            <select id="diet" name="diet" defaultValue={user.diet} className="field">{Object.entries(DIETS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            <fieldset><legend className="mb-2 font-semibold">Select anything you want to avoid (allergies)</legend><div className="flex flex-wrap gap-2">{[...new Set([...ALLERGENS, ...user.allergens])].map((a) => <label key={a} className="chip has-checked:border-chilli has-checked:text-chilli"><input type="checkbox" name="allergens" value={a} defaultChecked={user.allergens.includes(a)} className="mr-2" />{a.replace("_", " ")}</label>)}</div></fieldset>
            <input name="budget" type="number" min={1} aria-label="Usual budget" placeholder="Usual budget in ₹" defaultValue={user.budget ?? ""} className="field" />
            <button className="btn">Save</button>
          </form>
        ) : <p>{DIETS[user.diet]}. Avoids {user.allergens.join(", ").replaceAll("_", " ") || "nothing"}. Budget {user.budget ? `₹${user.budget}` : "not set"}.</p>}
      </Card>
      <Card title="Addresses" action={editing === "new" ? "Cancel" : "Add new"} onAction={() => toggle("new")}>
        <AnimatePresence>{editing === "new" && <AddressForm onSaved={saved} onCancel={() => setEditing("")} />}</AnimatePresence>
        {!rows.length && editing !== "new" && <p>No saved address yet.</p>}
        {rows.map((a) => editing === `a${a.id}` ? <AddressForm key={a.id} start={a} onSaved={saved} onCancel={() => setEditing("")} /> : (
          <div key={a.id} className="border-t border-ink/10 py-3">
            <p className="font-semibold">{a.label}{a.is_default && <span className="ml-2 rounded-full bg-brand-soft px-2 py-0.5 text-xs text-brand">Default</span>}</p>
            <p className="opacity-70">{a.line}, {a.city}</p>
            <button className="mr-4 underline" onClick={() => setEditing(`a${a.id}`)}>Edit</button>
            <button className="underline" onClick={() => send<Address[]>("DELETE", `/api/addresses/${a.id}`).then(saved).catch((x) => setNote(x.message))}>Remove</button>
          </div>
        ))}
      </Card>
      <p role="alert" className="text-chilli">{note}</p>
      <button className="chip justify-self-start" onClick={logout}>Log out</button>
    </div>
  );
}
