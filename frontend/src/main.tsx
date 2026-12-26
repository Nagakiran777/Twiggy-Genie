import { MotionConfig } from "motion/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Link, NavLink, Route, Routes } from "react-router";
import { Account } from "./account";
import { CartPage, CartProvider, CartToast, useCart } from "./cart";
import { Orders } from "./orders";
import { GenieDock } from "./chat";
import { GroupBanner, GroupPage } from "./group";
import { Discover, MenuPage } from "./pages";
import "./styles.css";

const TABS = [["/", "Home"], ["/cart", "Cart"], ["/group", "Group"], ["/orders", "Orders"], ["/account", "Account"]];

function Tabs({ className = "" }) {
  const count = useCart().cart?.items.reduce((s, i) => s + i.quantity, 0);
  return <>{TABS.map(([to, label]) => <NavLink key={to} to={to} end className={`tab whitespace-nowrap max-sm:px-2 max-sm:text-sm ${className}`}>{label}{to === "/cart" && !!count && ` (${count})`}</NavLink>)}</>;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <BrowserRouter><CartProvider>
        <header className="sticky top-0 z-30 border-b border-ink/10 bg-paper/95 backdrop-blur">
          <nav className="mx-auto flex max-w-6xl items-center gap-2 px-5 py-3">
            <Link to="/" className="mr-auto font-display text-2xl font-extrabold text-brand">Twiggy Genie</Link>
            <Tabs className="max-sm:hidden" />
          </nav>
        </header>
        <div className="mx-auto max-w-6xl px-5 pb-32">
          <GroupBanner />
          <main><Routes>
            <Route path="/" element={<Discover />} />
            <Route path="/restaurant/:id" element={<MenuPage />} />
            <Route path="/account" element={<Account />} />
            <Route path="/orders" element={<Orders />} />
            <Route path="/cart" element={<CartPage />} />
            <Route path="/group" element={<GroupPage />} />
            <Route path="/group/:code" element={<GroupPage />} />
            <Route path="*" element={<p className="py-10">Page not found. <Link to="/" className="underline">See restaurants</Link></p>} />
          </Routes></main>
          <p className="py-8 text-center text-xs opacity-60">Photos are illustrations. <a className="underline" href="/image_credits.json">Credits</a>, <a className="underline" href="/dishes/credits.json">more credits</a></p>
          <CartToast />
          <GenieDock />
        </div>
        <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 flex justify-around border-t border-ink/10 bg-paper py-2 sm:hidden">
          <Tabs />
        </nav>
      </CartProvider></BrowserRouter>
    </MotionConfig>
  </StrictMode>,
);
