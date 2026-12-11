import BrandMark from "../components/BrandMark";
import LoginPage from "./LoginPage";

type Props = {
  onLogin: () => Promise<void>;
  onGoogleLogin?: () => void;
  onEmailAuth?: (
    email: string,
    password: string,
    mode: "signin" | "register",
  ) => Promise<void>;
  googleError?: string | null;
  emailError?: string | null;
};

/** Sign-in screen with product mark. Legal links live on LoginPage only. */
export default function HomePage({
  onLogin,
  onGoogleLogin,
  onEmailAuth,
  googleError,
  emailError,
}: Props) {
  return (
    <div className="public-shell">
      <header className="public-hero">
        <p className="public-brand">
          <BrandMark size={36} className="brand-mark" />
          <span>DMS Planner</span>
        </p>
      </header>

      <section className="public-sign-in" aria-label="Sign in">
        <LoginPage
          embedded
          onLogin={onLogin}
          onGoogleLogin={onGoogleLogin}
          onEmailAuth={onEmailAuth}
          googleError={googleError}
          emailError={emailError}
        />
      </section>
    </div>
  );
}
