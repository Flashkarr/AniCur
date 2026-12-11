import { Link } from "react-router-dom";
import "../styles/footer.css";

// Кожен пункт веде на відповідне сортування каталогу
const COLUMNS = [
  ["Аніме", "/anime", [
    ["Найпопулярніші релізи", "/anime?sort=popular"],
    ["Нещодавні релізи", "/anime?sort=new"],
    ["Старі релізи", "/anime?sort=old"],
  ]],
  ["Манга", "/manga", [
    ["Найпопулярніші релізи", "/manga?sort=popular"],
    ["Нещодавні релізи", "/manga?sort=new"],
    ["Старі релізи", "/manga?sort=old"],
  ]],
  ["Статті", "/articles", [
    ["Найпопулярніші", "/articles?sort=popular"],
    ["Нещодавні", "/articles?sort=new"],
    ["Старі", "/articles?sort=old"],
  ]],
];

export default function Footer() {
  return (
    <footer className="footer">
      <div className="footer-inner">
        <div className="footer-cols">
          <Link to="/" className="footer-col footer-title">Головна</Link>
          {COLUMNS.map(([title, to, items]) => (
            <div key={title} className="footer-col">
              <Link to={to} className="footer-title">{title}</Link>
              <hr />
              {items.map(([label, href]) => <Link key={label} to={href} className="footer-item">{label}</Link>)}
            </div>
          ))}
          <Link to="/about" className="footer-col footer-title">Про сайт</Link>
        </div>
        <div className="footer-bottom">
          <Link to="/" className="footer-logo-link"><img src="/logo.png" alt="AniComfort" className="footer-logo" /></Link>
          <div className="support">Підтримка<br /><a href="mailto:ktotoda05@gmail.com">ktotoda05@gmail.com</a></div>
        </div>
      </div>
    </footer>
  );
}
