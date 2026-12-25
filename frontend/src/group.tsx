import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { AddressForm, type Address } from "./account";
import { send, session } from "./api";
import { Discover } from "./pages";

type Item = { dish_id: string; name: string; price: number; quantity: number; restaurant: string; mine: boolean; who: string; blocked: string | null };
type Group = { is_open: boolean; host: boolean; city: string; items: Item[]; total: number };

export function GroupPage() {
  const { code } = useParams();
  const navigate = useNavigate();
  const [group, setGroup] = useState<Group>();
  const [check, setCheck] = useState<{ confirmation_id: string; total: number; address: string; large: boolean }>();
  const [note, setNote] = useState("");
  const [places, setPlaces] = useState<Address[]>([]);
  const [at, setAt] = useState<number>();
  const [adding, setAdding] = useState(false);
  useEffect(() => { if (session.read()) send<Address[]>("GET", "/api/addresses").then(setPlaces).catch(() => {}); }, []);
  const [params, setParams] = useSearchParams();
  useEffect(() => { if (group?.city && !params.get("city")) setParams({ city: group.city }, { replace: true }); }, [group?.city, params]);
  const saved = localStorage.getItem("group");
  useEffect(() => { if (!code && saved) navigate(`/group/${saved}`, { replace: true }); }, [code, saved]);
  const fail = (e: Error) => { setNote(e.message); setCheck(undefined); };
  const load = () => send<Group>("GET", `/api/groups/${code}`).then((g: Group) => { setGroup(g); if (g.is_open) localStorage.setItem("group", code!); else localStorage.removeItem("group"); }).catch(fail);

  useEffect(() => {
    if (!code || !session.read()) return;
    load();
    const timer = setInterval(load, 4000);
    return () => clearInterval(timer);
  }, [code]);


  if (!session.read()) return <p className="py-10"><Link to="/account" className="underline">Log in</Link>, then open the group link again.</p>;
  if (!code) return (
    <section className="card mx-auto mt-10 max-w-md p-8">
      <h1 className="font-display text-3xl font-extrabold">Order together</h1>
      <p className="my-4">Share a link. Friends add their own dishes and you place the order.</p>
      <button className="btn" onClick={() => send<{ code: string }>("POST", "/api/groups").then((g) => navigate(`/group/${g.code}`)).catch(fail)}>Start a group order</button>
      <p className="text-chilli">{note}</p>
    </section>
  );
  const put = (id: string, quantity: number) => send<Group>("PUT", `/api/groups/${code}/items/${id}`, { quantity }).then((g) => { setGroup(g); setCheck(undefined); setNote(""); }).catch(fail);
  if (!group) return <p className="py-10">{note || "Loading…"}</p>;
  return (
    <>
    <section className="mx-auto max-w-2xl py-8">
      <h1 className="font-display text-4xl font-extrabold">Group order</h1>
      {!group.is_open ? <p className="card mt-4 p-5">This group order is closed.</p> : (
        <div className="mt-3 flex gap-2">
          <button className="chip" onClick={() => navigator.clipboard.writeText(location.href).then(() => setNote("Link copied"))}>Copy invite link</button>
          <button className="chip" onClick={() => (group.host ? send("POST", `/api/groups/${code}/cancel`) : Promise.resolve()).then(() => { localStorage.removeItem("group"); navigate("/"); }).catch(fail)}>{group.host ? "Cancel group order" : "Leave group"}</button>
        </div>
      )}
      {group.host && group.is_open && (
        <div className="mt-4">
          <label className="text-sm">Deliver to <select className="chip ml-2" value={at ?? places.find((a) => a.is_default)?.id ?? ""} onChange={(e) => { setAt(Number(e.target.value)); setCheck(undefined); }}>{places.map((a) => <option key={a.id} value={a.id}>{a.label}: {a.line}</option>)}</select></label>
          {adding ? <AddressForm onCancel={() => setAdding(false)} onSaved={(r) => { setPlaces(r); setAt(r[r.length - 1].id); setAdding(false); }} /> : <button className="ml-3 text-brand underline" onClick={() => setAdding(true)}>+ Add new location</button>}
        </div>
      )}
      <div className="card mt-6 p-5">
        {!group.items.length && <p>No dishes yet.</p>}
        {group.items.map((i) => (
          <div key={i.who + i.dish_id} className="flex items-center gap-3 border-b border-ink/10 py-2">
            <p className="flex-1"><b>{i.who}</b>: {i.quantity} × {i.name}<br /><small>{i.restaurant}</small>{i.blocked && <small className="block text-chilli">{i.blocked}</small>}</p>
            <b>₹{i.price * i.quantity}</b>
            {i.mine && group.is_open && <><button className="chip" onClick={() => put(i.dish_id, Math.min(i.quantity + 1, 20))}>+</button><button className="chip" onClick={() => put(i.dish_id, i.quantity - 1)}>−</button></>}
          </div>
        ))}
        <p className="pt-3 text-right font-display text-3xl font-extrabold">₹{group.total}</p>
        {group.host && group.is_open && (check ? (
          <button className="btn mt-3 w-full" onClick={() => send("POST", `/api/groups/${code}/place`, { confirmation_id: check.confirmation_id, confirm_large: check.large }).then(() => { localStorage.removeItem("group"); navigate("/orders"); }).catch(fail)}>
            {check.large ? "Above ₹2,000. Yes, order" : "Confirm"} ₹{check.total} to {check.address}
          </button>
        ) : <button className="btn mt-3 w-full" onClick={() => send<NonNullable<typeof check>>("POST", `/api/groups/${code}/preview${at ? `?address_id=${at}` : ""}`).then(setCheck).catch(fail)}>Preview group order</button>)}
      </div>
      <p role="status" className="mt-3 font-semibold">{note}</p>
    </section>
      {group.is_open && <Discover />}
    </>
  );
}

export function GroupBanner() {
  const { pathname } = useLocation();
  const code = localStorage.getItem("group");
  if (!code || pathname.startsWith("/group")) return null;
  return <p className="card mt-3 flex justify-between p-3 text-sm">New dishes go to your group order.<Link to={`/group/${code}`} className="font-semibold text-brand underline">Open group</Link></p>;
}
