import { ABOUT } from "../aboutText";

export default function About() {
  return (
    <div>
      <h1 className="page-title">Інформація про сайт</h1>
      {ABOUT.map(({ q, p }) => (
        <div key={q[0]}>
          <h2 className="section-title">{q[0]}</h2>
          <div className="block">
            {p.map(([uk]) => <p key={uk}>{uk}</p>)}
          </div>
        </div>
      ))}
    </div>
  );
}
