export default function StatSkeleton() {
  return (
    <div className="stat-skeleton">
      <p className="stat-sr-only" role="status">
        正在计算…
      </p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,minmax(0,1fr))', gap: 16 }}>
        {[0, 1, 2, 3].map((index) => (
          <div className="stat-skeleton-block" key={index} style={{ height: 100 }} />
        ))}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,2.3fr) minmax(0,1fr)', gap: 16 }}>
        <div className="stat-skeleton-block" style={{ height: 268 }} />
        <div className="stat-skeleton-block" style={{ height: 268 }} />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,minmax(0,1fr))', gap: 16 }}>
        {[0, 1, 2].map((index) => (
          <div className="stat-skeleton-block" key={index} style={{ height: 168 }} />
        ))}
      </div>
    </div>
  );
}
