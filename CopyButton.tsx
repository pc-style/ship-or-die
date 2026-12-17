import { useState } from "react";
import { Clipboard } from "lucide-react";
export function Copy({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 2000);
        } catch {
          prompt(label, text);
        }
      }}
    >
      <Clipboard size={16} />
      {done ? "Copied" : label}
    </button>
  );
}
