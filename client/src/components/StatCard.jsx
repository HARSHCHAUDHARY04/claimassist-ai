import React from "react";
import { motion } from "framer-motion";
import AnimatedNumber from "./AnimatedNumber";

// icon: the tile behind the icon; glow: soft corner wash; bar: hover accent line.
const ACCENTS = {
  brand: { icon: "from-brand-500 to-brand-700 shadow-brand-500/30", glow: "bg-brand-400/15", bar: "from-brand-500 to-brand-300" },
  green: { icon: "from-emerald-500 to-green-700 shadow-green-500/30", glow: "bg-emerald-400/15", bar: "from-emerald-500 to-green-300" },
  amber: { icon: "from-amber-400 to-orange-600 shadow-amber-500/30", glow: "bg-amber-400/15", bar: "from-amber-500 to-orange-300" },
  red: { icon: "from-rose-500 to-red-700 shadow-red-500/30", glow: "bg-rose-400/15", bar: "from-rose-500 to-red-300" },
  violet: { icon: "from-violet-500 to-purple-700 shadow-violet-500/30", glow: "bg-violet-400/15", bar: "from-violet-500 to-purple-300" },
};

export default function StatCard({ label, value, icon: Icon, accent = "brand", sub, prefix = "", animateValue = true, onClick }) {
  const numeric = typeof value === "number";
  const clickable = typeof onClick === "function";
  const Component = clickable ? motion.button : motion.div;
  const tone = ACCENTS[accent] || ACCENTS.brand;

  return (
    <Component
      type={clickable ? "button" : undefined}
      onClick={onClick}
      whileHover={{ y: -3 }}
      whileTap={clickable ? { scale: 0.98 } : undefined}
      transition={{ type: "spring", stiffness: 400, damping: 25 }}
      className={`card relative overflow-hidden p-5 hover:shadow-lg w-full text-left group ${clickable ? "cursor-pointer" : ""}`}
    >
      <div className={`pointer-events-none absolute -right-8 -top-8 h-24 w-24 rounded-full blur-2xl ${tone.glow}`} aria-hidden="true" />
      <div
        className={`pointer-events-none absolute inset-x-0 bottom-0 h-0.5 bg-gradient-to-r ${tone.bar} scale-x-0 group-hover:scale-x-100 origin-left transition-transform duration-300`}
        aria-hidden="true"
      />
      <div className="relative flex items-start justify-between">
        <div>
          <p className="text-xs font-medium text-ink-500 dark:text-slate-400">{label}</p>
          <p className="mt-1.5 text-2xl font-display font-semibold text-ink-900 dark:text-white">
            {numeric && animateValue ? (
              <>
                {prefix}
                <AnimatedNumber value={value} />
              </>
            ) : (
              value
            )}
          </p>
          {sub && <p className="mt-1 text-xs text-ink-400 dark:text-slate-500">{sub}</p>}
        </div>
        {Icon && (
          <div
            className={`h-10 w-10 rounded-xl flex items-center justify-center text-white bg-gradient-to-br shadow-md transition-transform ${clickable ? "group-hover:scale-110 group-hover:rotate-3" : ""} ${tone.icon}`}
          >
            <Icon size={18} />
          </div>
        )}
      </div>
    </Component>
  );
}
