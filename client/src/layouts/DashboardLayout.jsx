import React, { useState } from "react";
import { useLocation } from "react-router-dom";
import Sidebar from "../components/Sidebar";
import Topbar from "../components/Topbar";
import PageTransition from "../components/PageTransition";

export default function DashboardLayout({ title, children }) {
  const { pathname } = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  return (
    <div className="relative isolate min-h-screen bg-surface-muted dark:bg-slate-950">
      {/* Faint brand wash, purely decorative. -z-10 inside the isolated root
          keeps it behind the content without covering the fixed sidebar. */}
      <div
        className="pointer-events-none fixed inset-0 -z-10 bg-[radial-gradient(ellipse_at_top_right,rgba(99,102,241,0.08),transparent_55%),radial-gradient(ellipse_at_bottom_left,rgba(139,92,246,0.06),transparent_50%)]"
        aria-hidden="true"
      />
      <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      <div className="md:pl-64 flex flex-col min-h-screen">
        <Topbar title={title} onMenuToggle={() => setSidebarOpen(true)} />
        <main className="flex-1 p-6 max-w-7xl w-full mx-auto">
          <PageTransition keyProp={pathname}>{children}</PageTransition>
        </main>
      </div>
    </div>
  );
}
