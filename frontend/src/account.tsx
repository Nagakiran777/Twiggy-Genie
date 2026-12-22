import { motion } from "motion/react";
import { type FormEvent, useEffect, useState } from "react";
import { send, session } from "./api";

type User = { email: string | null; name: string; address: string; city: string; diet: string; allergens: string[]; budget: number | null };
const field = "mt-1 block w-full border-b-2 border-ink/25 bg-paper py-2 focus:border-leaf";
const ALLERGENS = ["dairy", "gluten", "soy", "peanut", "tree_nut", "egg", "shellfish"];

export function Account() {
  const [token, setToken] = useState(session.read());
  const [user, setUser] = useState<User>();
  const [signup, setSignup] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (token) send<User>("GET", "/api/me").then(setUser).catch((e) => { setNote(e.message); setToken(session.read()); });
  }, [token]);

  async function run(event: FormEvent, action: () => Promise<void>) {
    event.preventDefault();
    setBusy(true);
    setNote("");
    try { await action(); } catch (e) { setNote((e as Error).message); }
    setBusy(false);
  }

  const enter = (e: FormEvent<HTMLFormElement>) => {
    const body = Object.fromEntries(new FormData(e.currentTarget));
    run(e, async () => {
      const res = await send<{ token: string }>("POST", `/api/auth/${signup ? "signup" : "login"}`, body);
      session.save(res.token);
      setToken(res.token);
    });
  };

  const save = (e: FormEvent<HTMLFormElement>) => {
    const form = new FormData(e.currentTarget);
    const body = { ...Object.fromEntries(form), allergens: form.getAll("allergens"), budget: Number(form.get("budget")) || null };
    run(e, async () => { setUser(await send<User>("PUT", "/api/me", body)); setNote("Profile saved"); });
  };

  const logout = async () => {
    await send("POST", "/api/auth/logout").catch(() => {});
    session.save(null);
    setToken(null);
    setUser(undefined);
    setNote("");
  };

  return (
    <motion.section key={token ? "profile" : "enter"} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="mx-auto max-w-xl py-10">
      <h1 className="font-display text-5xl font-extrabold">{token ? "Your food rules" : signup ? "Create your account" : "Welcome back"}</h1>
      {!token ? (
        <form onSubmit={enter} className="mt-8 space-y-5">
          <label className="block">Email<input name="email" type="email" required className={field} /></label>
          <label className="block">Password, 8 characters or more<input name="password" type="password" minLength={8} required className={field} /></label>
          <button className="chip" disabled={busy}>{signup ? "Create account" : "Log in"}</button>
          <button type="button" className="ml-4 underline" onClick={() => { setSignup(!signup); setNote(""); }}>{signup ? "I have an account" : "Create an account"}</button>
        </form>
      ) : !user ? <p className="mt-8">{note ? "Couldn’t load your profile. Reload the page." : "Loading…"}</p> : (
        <form onSubmit={save} className="mt-8 space-y-5">
          <label className="block">Name<input name="name" defaultValue={user.name} className={field} /></label>
          <label className="block">Address<input name="address" defaultValue={user.address} className={field} /></label>
          <label className="block">City<select name="city" defaultValue={user.city} className={field}>{["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"].map((c) => <option key={c}>{c}</option>)}</select></label>
          <label className="block">Diet<select name="diet" defaultValue={user.diet} className={field}><option value="veg">Vegetarian</option><option value="jain">Jain</option><option value="eggetarian">Eggetarian</option><option value="nonveg">Non-vegetarian</option></select></label>
          <fieldset><legend>Never serve me</legend>
            <div className="mt-2 flex flex-wrap gap-2">{[...new Set([...ALLERGENS, ...user.allergens])].map((a) => (
              <label key={a} className="chip has-checked:border-chilli has-checked:text-chilli"><input type="checkbox" name="allergens" value={a} defaultChecked={user.allergens.includes(a)} className="mr-2 accent-chilli" />{a.replace("_", " ")}</label>
            ))}</div>
          </fieldset>
          <label className="block">Usual budget in ₹<input name="budget" type="number" min={1} defaultValue={user.budget ?? ""} className={field} /></label>
          <button className="chip" disabled={busy}>Save profile</button>
          <button type="button" className="ml-4 underline" onClick={logout}>Log out</button>
        </form>
      )}
      <p role="status" className="mt-4 font-semibold">{note}</p>
    </motion.section>
  );
}
