interface AdminEmptyPanelProps {
  title: string;
  subtitle?: string;
  message?: string;
}

export default function AdminEmptyPanel({
  title,
  subtitle = "Not connected yet",
  message = "This section is ready for data once its server endpoints are built.",
}: AdminEmptyPanelProps) {
  return (
    <section className="gd-panel" data-gd-enter>
      <header className="gd-panel-head">
        <div>
          <h2>{title}</h2>
          <p>{subtitle}</p>
        </div>
      </header>
      <p className="gd-empty">{message}</p>
    </section>
  );
}
