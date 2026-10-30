import React from "react";
import { motion } from "framer-motion";
import { Check } from "lucide-react";

// Horizontal progress through the claim workflow. Each step is
// { label, done, hint, onClick? }; the first unfinished step is "current".
// A pending step with onClick links to where the user can complete it.
export default function WorkflowTracker({ steps }) {
  const currentIndex = steps.findIndex((s) => !s.done);

  return (
    <div className="card p-4 sm:p-5 mb-5 overflow-x-auto">
      <ol className="flex min-w-[640px] items-start">
        {steps.map((step, i) => {
          const isCurrent = i === currentIndex;
          const isLast = i === steps.length - 1;
          const clickable = !step.done && typeof step.onClick === "function";
          const Wrapper = clickable ? "button" : "div";

          return (
            <li key={step.label} className="relative flex-1">
              {!isLast && (
                <div className="absolute top-4 left-1/2 w-full h-0.5 bg-surface-border dark:bg-slate-800">
                  <motion.div
                    className="h-full bg-gradient-to-r from-brand-500 to-violet-500"
                    initial={{ width: 0 }}
                    animate={{ width: step.done ? "100%" : "0%" }}
                    transition={{ duration: 0.5, delay: i * 0.08 }}
                  />
                </div>
              )}
              <Wrapper
                type={clickable ? "button" : undefined}
                onClick={clickable ? step.onClick : undefined}
                className={`relative flex flex-col items-center text-center w-full px-1 ${clickable ? "group cursor-pointer" : ""}`}
              >
                <motion.span
                  initial={{ scale: 0.6, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ delay: i * 0.06, type: "spring", stiffness: 400, damping: 22 }}
                  className={`relative z-10 h-8 w-8 rounded-full flex items-center justify-center text-xs font-semibold transition-colors ${
                    step.done
                      ? "bg-gradient-to-br from-brand-500 to-violet-600 text-white shadow-md shadow-brand-500/30"
                      : isCurrent
                        ? "bg-white dark:bg-slate-900 text-brand-700 dark:text-brand-300 ring-2 ring-brand-500"
                        : "bg-surface-muted dark:bg-slate-800 text-ink-400 dark:text-slate-500 ring-1 ring-surface-border dark:ring-slate-700"
                  }`}
                >
                  {isCurrent && (
                    <span className="absolute inset-0 rounded-full ring-2 ring-brand-400 animate-ping opacity-40" aria-hidden="true" />
                  )}
                  {step.done ? <Check size={15} strokeWidth={3} /> : i + 1}
                </motion.span>
                <span
                  className={`mt-2 text-xs font-semibold ${
                    step.done || isCurrent ? "text-ink-900 dark:text-white" : "text-ink-400 dark:text-slate-500"
                  } ${clickable ? "group-hover:text-brand-700 dark:group-hover:text-brand-300" : ""}`}
                >
                  {step.label}
                </span>
                <span className="mt-0.5 text-[11px] leading-4 text-ink-400 dark:text-slate-500">
                  {step.hint}
                  {clickable && <span className="text-brand-600 dark:text-brand-400"> →</span>}
                </span>
              </Wrapper>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
