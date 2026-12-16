import React, { lazy, Suspense, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import Button from "../../components/ui/Button";
import Header from "../../components/ui/Header";
import Footer from "../../components/ui/Footer";

const RegistrationForm = lazy(() => import("../../components/RegistrationForm"));

export async function request(path, body) {
  const response = await fetch(`/api${path}`, body === undefined ? {} : {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.headers.get("content-type")?.includes("application/json")) throw new Error("The service is unavailable. Please try again later.");
  const result = await response.json();
  if (!response.ok) {
    const error = new Error(result.error || "Something went wrong. Please try again.");
    error.status = response.status;
    throw error;
  }
  return result;
}

function openCheckout(url) {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" || parsed.hostname !== "checkout.paymongo.com") throw new Error("Invalid checkout address. Please contact support.");
  window.location.assign(parsed.href);
}

export function Page({ children, wide = false }) {
  return (
    <div className="min-h-screen bg-background">
      <Header />
      <main className={`mx-auto ${wide ? "max-w-6xl" : "max-w-2xl"} px-4 pb-20 pt-28 sm:px-6`}>
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-10">{children}</div>
      </main>
      <Footer />
    </div>
  );
}

export const linkStyle = "font-medium text-primary underline";
export const inputStyle = "mt-2 block w-full rounded-lg border border-slate-300 px-3 py-2.5 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30";

export function Message({ children, error = false }) {
  return <p role={error ? "alert" : "status"} className={error ? "rounded-lg bg-red-50 p-4 text-sm text-red-800" : "text-sm text-slate-600"}>{children}</p>;
}

export function RegistrationPage() {
  const [enabled, setEnabled] = useState(null);
  const [verificationRequired, setVerificationRequired] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    request("/registration/config").then((result) => {
      if (active) {
        setEnabled(result.enabled);
        setVerificationRequired(result.verificationRequired);
      }
    }).catch(() => {
      if (active) setEnabled(false);
    });
    return () => { active = false; };
  }, []);

  async function submit(data) {
    setError("");
    setSubmitting(true);
    try {
      const { checkoutUrl } = await request("/registration", data);
      openCheckout(checkoutUrl);
    } catch (err) {
      setError(`${err.message} If you already started registration, sign in to continue.`);
      setSubmitting(false);
    }
  }

  return <Page>
    {enabled === null ? <Message>Checking registration availability…</Message> : enabled ? <>
      <Suspense fallback={<Message>Loading registration form…</Message>}>
        <RegistrationForm onSubmit={submit} submitting={submitting} error={error} verificationRequired={verificationRequired} />
      </Suspense>
      <p className="mt-6 text-sm text-slate-600">Already started? <Link to="/sign-in" className={linkStyle}>Sign in to continue</Link>.</p>
    </> : <>
      <h1 className="mb-3 text-2xl font-bold text-slate-900">Registration unavailable</h1>
      <Message>Registration is not available right now. Please try again later.</Message>
    </>}
  </Page>;
}

export function PaymentReturnPage() {
  const [status, setStatus] = useState("loading");
  const [verificationRequired, setVerificationRequired] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    let timer;
    let checks = 0;
    const check = async () => {
      try {
        const result = await request("/registration/status");
        if (!active) return;
        setStatus(result.status);
        setVerificationRequired(result.verificationRequired);
        if (result.status === "pending" && ++checks < 10) timer = setTimeout(check, 3000);
      } catch (err) {
        if (active) { setError(err.message); setStatus("error"); }
      }
    };
    check();
    return () => { active = false; clearTimeout(timer); };
  }, []);

  async function resume() {
    setBusy(true);
    setError("");
    try {
      const result = await request("/registration/checkout", {});
      if (result.status === "paid") {
        setStatus("paid");
        setVerificationRequired(result.verificationRequired);
      }
      else openCheckout(result.checkoutUrl);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function checkAgain() {
    setBusy(true);
    setError("");
    try {
      const result = await request("/registration/status");
      setStatus(result.status);
      setVerificationRequired(result.verificationRequired);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return <Page>
    <h1 className="mb-4 text-2xl font-bold text-slate-900">Registration payment</h1>
    {status === "loading" && <Message>Checking your payment status…</Message>}
    {status === "paid" && <Message>{verificationRequired
      ? "Payment confirmed. Check your email for a verification link, then sign in. If the email does not arrive, sign in to request another."
      : "Payment confirmed. You can now sign in."}</Message>}
    {status === "pending" && <>
      <Message>We haven&apos;t confirmed your payment yet. Confirmation can take a little time. If you haven&apos;t paid, you can return to the same checkout.</Message>
      <div className="mt-6 flex flex-wrap gap-3">
        <Button onClick={resume} disabled={busy}>Return to checkout</Button>
        <Button variant="outline" onClick={checkAgain} loading={busy}>Check payment status</Button>
      </div>
    </>}
    {error && <div className="mt-4"><Message error>{error}</Message></div>}
    <p className="mt-6 text-sm"><Link to="/sign-in" className={linkStyle}>Go to sign in</Link></p>
  </Page>;
}

export function SignInPage() {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  async function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const result = await request("/auth/sign-in", { username: form.get("username"), password: form.get("password") });
      if (result.status === "pending") navigate("/registration/payment-return");
      else if (result.status === "verification_required") setMessage("Please check your email for a verification link before signing in.");
      else if (result.status === "signed_in") navigate("/account");
      else throw new Error("Unexpected sign-in response. Please try again.");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return <Page>
    <h1 className="mb-6 text-2xl font-bold text-slate-900">Sign in</h1>
    <form onSubmit={submit} className="space-y-5" aria-busy={busy}>
      {error && <Message error>{error}</Message>}
      {message && <Message>{message}</Message>}
      <div><label htmlFor="signin-username" className="text-sm font-medium">Username</label><input id="signin-username" name="username" autoComplete="username" required maxLength={64} className={inputStyle} /></div>
      <div><label htmlFor="signin-password" className="text-sm font-medium">Password</label><input id="signin-password" name="password" type="password" autoComplete="current-password" required maxLength={128} className={inputStyle} /></div>
      <Button type="submit" fullWidth loading={busy}>Sign in</Button>
    </form>
    <p className="mt-6 text-sm text-slate-600">New to SnapDesk? <Link to="/register" className={linkStyle}>Create an account</Link>.</p>
    <p className="mt-2 text-sm"><Link to="/forgot-password" className={linkStyle}>Forgot your password?</Link></p>
  </Page>;
}

export function ForgotPasswordPage() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  async function submit(event) {
    event.preventDefault();
    const email = new FormData(event.currentTarget).get("email");
    setBusy(true);
    setError("");
    try {
      await request("/auth/forgot-password", { email });
      setMessage("If an account exists for that address, a reset link has been sent. For an unpaid registration, please contact support.");
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  return <Page>
    <h1 className="mb-4 text-2xl font-bold text-slate-900">Reset your password</h1>
    {message ? <Message>{message}</Message> : <form onSubmit={submit} className="space-y-5" aria-busy={busy}>
      {error && <Message error>{error}</Message>}
      <div><label htmlFor="reset-email" className="text-sm font-medium">Email address</label><input id="reset-email" name="email" type="email" autoComplete="email" required maxLength={254} className={inputStyle} /></div>
      <Button type="submit" fullWidth loading={busy}>Send reset link</Button>
    </form>}
    <p className="mt-6 text-sm"><Link to="/sign-in" className={linkStyle}>Back to sign in</Link></p>
  </Page>;
}

export function ResetPasswordPage() {
  const [token] = useState(() => window.location.hash.slice(1));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  useEffect(() => { window.history.replaceState(null, "", window.location.pathname); }, []);
  async function submit(event) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    if (data.get("password") !== data.get("confirmation")) { setError("Passwords do not match."); return; }
    setBusy(true);
    setError("");
    try {
      await request("/auth/reset-password", { token, password: data.get("password") });
      setDone(true);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  return <Page>
    <h1 className="mb-4 text-2xl font-bold text-slate-900">Choose a new password</h1>
    {done ? <Message>Your password has been updated. Sign in with your new password.</Message> : !token ?
      <Message error>This reset link is invalid. Request another.</Message> :
      <form onSubmit={submit} className="space-y-5" aria-busy={busy}>
        {error && <Message error>{error}</Message>}
        <div><label htmlFor="reset-password" className="text-sm font-medium">New password (at least 12 characters)</label><input id="reset-password" name="password" type="password" autoComplete="new-password" required minLength={12} maxLength={128} className={inputStyle} /></div>
        <div><label htmlFor="reset-confirm" className="text-sm font-medium">Confirm new password</label><input id="reset-confirm" name="confirmation" type="password" autoComplete="new-password" required minLength={12} maxLength={128} className={inputStyle} /></div>
        <Button type="submit" fullWidth loading={busy}>Update password</Button>
      </form>}
    <p className="mt-6 text-sm"><Link to={done ? "/sign-in" : "/forgot-password"} className={linkStyle}>{done ? "Go to sign in" : "Request another link"}</Link></p>
  </Page>;
}

export function VerifyEmailPage() {
  const [state, setState] = useState({ loading: true, error: "" });
  useEffect(() => {
    const token = window.location.hash.slice(1);
    window.history.replaceState(null, "", window.location.pathname);
    if (!token) { setState({ loading: false, error: "This verification link is invalid. Sign in to request another." }); return; }
    let active = true;
    request("/auth/verify-email", { token }).then(() => {
      if (active) setState({ loading: false, error: "" });
    }).catch((err) => {
      if (active) setState({ loading: false, error: err.message });
    });
    return () => { active = false; };
  }, []);
  return <Page>
    <h1 className="mb-4 text-2xl font-bold text-slate-900">Email verification</h1>
    {state.loading ? <Message>Verifying your email…</Message> : state.error ? <Message error>{state.error}</Message> : <Message>Your email is verified. You can now sign in.</Message>}
    <p className="mt-6 text-sm"><Link to="/sign-in" className={linkStyle}>Go to sign in</Link></p>
  </Page>;
}

export function AccountPage() {
  const navigate = useNavigate();
  const [account, setAccount] = useState(null);
  const [error, setError] = useState("");
  const [choosingRole, setChoosingRole] = useState(false);
  useEffect(() => {
    let active = true;
    request("/auth/session").then((result) => { if (active) setAccount(result); }).catch((err) => { if (active) setError(err.message); });
    return () => { active = false; };
  }, []);
  async function signOut() {
    try {
      await request("/auth/sign-out", {});
      navigate("/sign-in");
    } catch (err) { setError(err.message); }
  }
  async function selectRole(event) {
    event.preventDefault();
    const accountRole = new FormData(event.currentTarget).get("accountRole");
    setChoosingRole(true);
    setError("");
    try {
      const result = await request("/auth/role", { accountRole });
      setAccount((previous) => ({ ...previous, accountRole: result.accountRole }));
    } catch (err) { setError(err.message); }
    finally { setChoosingRole(false); }
  }
  return <Page>
    <h1 className="mb-4 text-2xl font-bold text-slate-900">Your account</h1>
    {error && <Message error>{error} {!account && <Link to="/sign-in" className={linkStyle}>Sign in</Link>}</Message>}
    {!account && !error && <Message>Loading your account…</Message>}
    {account && <>
      <p className="text-slate-700">Welcome, {account.fullName}.</p>
      {!account.accountRole && <form onSubmit={selectRole} className="mt-6 space-y-4" aria-busy={choosingRole}>
        <fieldset disabled={choosingRole} className="space-y-3">
          <legend className="font-semibold">Choose your account type</legend>
          <p className="text-sm text-slate-600">Choose one role. This selection cannot be changed here.</p>
          <label className="flex items-center gap-2 text-sm"><input type="radio" name="accountRole" value="client" required /> Client: post jobs and review applicants</label>
          <label className="flex items-center gap-2 text-sm"><input type="radio" name="accountRole" value="talent" required /> Talent: find jobs and apply</label>
        </fieldset>
        <Button type="submit" loading={choosingRole}>Save account type</Button>
      </form>}
      <nav aria-label="Account" className="mt-6 flex flex-wrap gap-4 text-sm">
        {account.accountRole === "talent" && <><Link to="/jobs" className={linkStyle}>Find Work</Link><Link to="/applications" className={linkStyle}>Your applications</Link></>}
        {account.accountRole === "client" && <Link to="/client/jobs" className={linkStyle}>Manage your jobs</Link>}
        {account.accountRole && <Link to="/profile" className={linkStyle}>Your profile</Link>}
        {account.isAdmin && <Link to="/admin/jobs" className={linkStyle}>Manage jobs</Link>}
      </nav>
      <Button className="mt-6" variant="outline" onClick={signOut}>Sign out</Button>
    </>}
  </Page>;
}
