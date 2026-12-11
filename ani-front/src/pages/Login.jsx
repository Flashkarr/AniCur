import { AuthRedirect } from "../AuthModalContext";

// Відкриває вікно поверх головної сторінки
export default function Login() {
  return <AuthRedirect mode="login" />;
}
