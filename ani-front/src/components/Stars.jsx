// Рейтинг з API — від 0 до 10, показує як 5 зірок (з заповненням)
export default function Stars({ rating = 0 }) {
  const filled = Math.max(0, Math.min(5, rating / 2));
  return (
    <span className="stars" aria-label={`Рейтинг ${rating}`}>
      {[0, 1, 2, 3, 4].map((i) => {
        const fill = Math.max(0, Math.min(1, filled - i)) * 100;
        return (
          <span key={i} className="star" style={{ "--fill": `${fill}%` }}>
            ★
          </span>
        );
      })}
    </span>
  );
}
