import { AuthRedirect } from "../AuthModalContext";

// Відкриває вікно поверх головної сторінки
export default function Register() {
  return <AuthRedirect mode="register" />;
}
