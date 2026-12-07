"use client";

import React from "react";

export default function CaseIdLinks({
  value,
  onOpen,
  className = "text-amber-200 hover:text-[#ffd000]",
}: {
  value?: string | null;
  onOpen?: (caseId: string) => void;
  className?: string;
}) {
  const raw = String(value || "").trim();
  if (!raw) return <span className="text-slate-500">—</span>;

  const tokens = raw
    .split(/\s*\/\s*/)
    .map((t) => t.trim())
    .filter(Boolean);

  if (!tokens.length) return <span className="text-slate-500">—</span>;
  if (!onOpen) return <span className="font-mono">{raw}</span>;

  return (
    <span className="inline-flex flex-wrap items-center gap-1 font-mono">
      {tokens.map((tok, idx) => (
        <React.Fragment key={`${tok}-${idx}`}>
          {idx > 0 && <span className="text-slate-500">/</span>}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpen(tok);
            }}
            title={`คลิกเพื่อเปิดแฟ้มสรุปคดี (Case Dossier): ${tok}`}
            className={`underline-offset-2 hover:underline cursor-pointer font-semibold ${className}`}
          >
            {tok}
          </button>
        </React.Fragment>
      ))}
    </span>
  );
}
