import { AuthRedirect } from "../AuthModalContext";

// Відкриває вікно поверх головної сторінки
export default function Confirm() {
  return <AuthRedirect mode="confirm" />;
}
