import { useState } from "react";
import { Info } from "lucide-react";

interface InfoTipProps {
  text: string;
  label?: string;
  align?: "left" | "right" | "center";
}

export function InfoTip({ text, label = "Info", align = "center" }: InfoTipProps) {
  const [open, setOpen] = useState(false);

  return (
    <span
      className={`infotip-wrap ${open ? "open" : ""}`}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        className="infotip-btn"
        aria-label={label}
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        onBlur={() => setOpen(false)}
      >
        <Info size={14} />
      </button>
      <span role="tooltip" className={`infotip-bubble align-${align}`}>
        {text}
      </span>
    </span>
  );
}
