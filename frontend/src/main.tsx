import { MotionConfig } from "motion/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Link, Route, Routes } from "react-router";
import { Account } from "./account";
import { Discover, MenuPage } from "./pages";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <BrowserRouter>
        <div className="mx-auto max-w-6xl px-5 pb-16">
          <nav className="flex items-center justify-between border-b border-ink/15 py-4">
            <Link to="/" className="font-display text-2xl font-extrabold text-leaf">Twiggy Genie</Link>
            <Link to="/account" className="chip">Account</Link>
          </nav>
          <p className="pt-2 text-right text-sm opacity-70">Photos are illustrations. <a className="underline" href="/dishes/credits.json">Credits</a></p>
          <main><Routes>
            <Route path="/" element={<Discover />} />
            <Route path="/restaurant/:id" element={<MenuPage />} />
            <Route path="/account" element={<Account />} />
            <Route path="*" element={<p className="py-10">Page not found. <Link to="/" className="underline">See restaurants</Link></p>} />
          </Routes></main>
        </div>
      </BrowserRouter>
    </MotionConfig>
  </StrictMode>,
);
