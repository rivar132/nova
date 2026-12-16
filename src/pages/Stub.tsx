export default function Stub({ title, milestone }: { title: string; milestone: string }) {
  return (
    <div className="page">
      <h1>{title}</h1>
      <div className="card empty">
        <h3>Not built yet</h3>
        <p className="muted">{title} is planned for {milestone}. Nothing on this page works yet.</p>
      </div>
    </div>
  );
}
