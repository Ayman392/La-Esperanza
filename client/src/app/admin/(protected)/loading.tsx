import { Loader2 } from "lucide-react";

export default function AdminLoading() {
  return (
    <section
      aria-busy="true"
      aria-live="polite"
      className="gd-panel"
      role="status"
    >
      <p className="gd-empty flex items-center gap-2">
        <Loader2 aria-hidden="true" className="size-4 animate-spin" />
        Loading…
      </p>
    </section>
  );
}
