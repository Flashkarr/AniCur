import { useNavigate } from "react-router-dom";
import { PrivacyText } from "../components/AuthModal";

export default function Privacy() {
  const navigate = useNavigate();
  const back = () => (window.history.length > 1 ? navigate(-1) : navigate("/"));
  // Вкладку, відкриту з вікна реєстрації, закриваємо; якщо браузер не дозволив — йдемо на головну
  const close = () => { window.close(); setTimeout(() => navigate("/"), 150); };
  return (
    <div className="privacy-page">
      <div className="privacy-actions">
        <button type="button" className="btn-ghost" onClick={back}>← Назад</button>
        <button type="button" className="btn-ghost" onClick={close}>✕ Закрити</button>
      </div>
      <div className="block"><PrivacyText /></div>
    </div>
  );
}
