import React from "react";
import { Link } from "react-router-dom";
import { getCountries, getCountryCallingCode } from "libphonenumber-js";
import { normalizeContactNumber } from "../../shared/phone.mjs";
import "country-flag-icons/3x2/flags.css";
import Icon from "./AppIcon";
import Button from "./ui/Button";

const regionNames = new Intl.DisplayNames(["en"], { type: "region" });
const phoneCountries = getCountries().map((code) => ({
  code,
  name: regionNames.of(code),
  callingCode: getCountryCallingCode(code),
})).sort((a, b) => a.name.localeCompare(b.name));

function latestEligibleBirthday() {
  const today = new Date();
  const year = today.getUTCFullYear() - 18;
  const month = today.getUTCMonth();
  const day = Math.min(today.getUTCDate(), new Date(Date.UTC(year, month + 1, 0)).getUTCDate());
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

const fieldClassName =
  "mt-2 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-slate-900 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30 disabled:opacity-60";

/**
 * Collects registration details. The caller owns submission and payment state.
 */
export default function RegistrationForm({ onSubmit, submitting = false, error, verificationRequired = false }) {
  const id = React.useId();
  const [step, setStep] = React.useState("role");
  const [accountRole, setAccountRole] = React.useState("");
  const [phoneCountry, setPhoneCountry] = React.useState("");
  const roleHeadingRef = React.useRef(null);
  const formHeadingRef = React.useRef(null);

  React.useEffect(() => {
    if (step === "details") formHeadingRef.current?.focus();
    else if (accountRole) roleHeadingRef.current?.focus();
  }, [step, accountRole]);

  const selectRole = (role) => {
    setAccountRole(role);
    setStep("details");
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const contactNumber = form.elements.namedItem("contactNumber");
    const phoneCountry = form.elements.namedItem("phoneCountry");
    for (const name of ["address", "city", "country"]) {
      const field = form.elements.namedItem(name);
      field.setCustomValidity(field.value.trim() ? "" : "Please fill out this field.");
    }
    contactNumber.setCustomValidity(normalizeContactNumber(phoneCountry.value, contactNumber.value.trim())
      ? "" : "Enter a possible phone number for the selected country and calling code.");
    if (!form.reportValidity()) return;

    const data = new FormData(form);
    onSubmit({
      fullName: data.get("fullName").trim(),
      email: data.get("email").trim(),
      address: data.get("address").trim(),
      city: data.get("city").trim(),
      country: data.get("country").trim(),
      postalCode: data.get("postalCode").trim(),
      phoneCountry: data.get("phoneCountry"),
      contactNumber: data.get("contactNumber").trim(),
      username: data.get("username").trim(),
      birthday: data.get("birthday"),
      gender: data.get("gender"),
      password: data.get("password"),
      accountRole,
    });
  };

  return (
    <>
    <section hidden={step !== "role"} aria-labelledby={`${id}-role-heading`}>
      <div className="text-center">
        <h1 ref={roleHeadingRef} id={`${id}-role-heading`} tabIndex={-1} className="text-2xl font-bold text-slate-900 focus:outline-none sm:text-3xl">Join SnapDesk</h1>
        <p className="mt-3 text-sm text-slate-600 sm:text-base">How would you like to use SnapDesk?</p>
      </div>
      <div className="mt-8 grid gap-4 sm:grid-cols-2">
        {[
          { role: "client", label: "Client", title: "Hire talent", description: "Post jobs and review applicants", icon: "Briefcase" },
          { role: "talent", label: "Talent", title: "Find work", description: "Explore jobs and submit applications", icon: "Laptop" },
        ].map((option) => (
          <button
            key={option.role}
            type="button"
            disabled={submitting}
            onClick={() => selectRole(option.role)}
            className={`group rounded-2xl border p-4 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${accountRole === option.role ? "border-primary bg-primary/5" : "border-slate-200 bg-slate-50 hover:border-primary"}`}
          >
            <span className="flex aspect-[4/3] items-center justify-center rounded-xl bg-gradient-to-br from-primary/10 to-accent/20 text-primary">
              <Icon name={option.icon} size={48} strokeWidth={1.5} aria-hidden="true" />
            </span>
            <span className="mt-4 block text-xs font-semibold uppercase tracking-wide text-primary">{option.label}</span>
            <span className="mt-1 flex items-center justify-between gap-2 text-lg font-semibold text-slate-900">
              {option.title}
              <Icon name="ArrowRight" size={20} aria-hidden="true" className="shrink-0 text-primary" />
            </span>
            <span className="mt-1 block text-sm text-slate-600">{option.description}</span>
          </button>
        ))}
      </div>
      <p className="mt-6 text-center text-sm text-slate-600">
        One-time registration fee: <strong>₱100</strong>. Your account is created after payment is confirmed.
      </p>
    </section>

    <form hidden={step !== "details"} onSubmit={handleSubmit} aria-busy={submitting} className="space-y-6">
      <div>
        <button type="button" disabled={submitting} onClick={() => setStep("role")} className="mb-4 inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-60">
          <Icon name="ArrowLeft" size={16} aria-hidden="true" /> Change account type
        </button>
        <h1 ref={formHeadingRef} tabIndex={-1} className="text-2xl font-bold text-slate-900 focus:outline-none sm:text-3xl">Create your {accountRole === "client" ? "client" : "talent"} account</h1>
        <p className="mt-2 text-sm text-slate-600">
          All fields except ZIP/postal code are required. You must be at least 18 years old to register.
        </p>
        <p className="mt-2 text-sm text-slate-600">Your account type cannot be changed after registration.</p>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-800">
          {error}
        </div>
      )}

      <fieldset disabled={submitting} className="space-y-5">
        <div>
          <label htmlFor={`${id}-full-name`} className="text-sm font-medium text-slate-900">
            Full name
          </label>
          <input id={`${id}-full-name`} name="fullName" type="text" autoComplete="name" required pattern=".*\S.*" title="Enter your full name." maxLength={200} className={fieldClassName} />
        </div>

        <div>
          <label htmlFor={`${id}-email`} className="text-sm font-medium text-slate-900">
            Email address
          </label>
          <input id={`${id}-email`} name="email" type="email" autoComplete="email" required maxLength={254} aria-describedby={`${id}-email-hint`} className={fieldClassName} />
          <p id={`${id}-email-hint`} className="mt-1 text-sm text-slate-600">
            {verificationRequired ? "You will need to verify this address before signing in." : "Use an address you can access for account recovery."}
          </p>
        </div>

        <div>
          <label htmlFor={`${id}-address`} className="text-sm font-medium text-slate-900">
            Address
          </label>
          <input id={`${id}-address`} name="address" autoComplete="address-line1" required maxLength={500} onInput={(event) => event.currentTarget.setCustomValidity("")} className={fieldClassName} />
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <label htmlFor={`${id}-city`} className="text-sm font-medium text-slate-900">City</label>
            <input id={`${id}-city`} name="city" autoComplete="address-level2" required maxLength={160} onInput={(event) => event.currentTarget.setCustomValidity("")} className={fieldClassName} />
          </div>
          <div>
            <label htmlFor={`${id}-country`} className="text-sm font-medium text-slate-900">Country</label>
            <input id={`${id}-country`} name="country" autoComplete="country-name" required maxLength={160} onInput={(event) => event.currentTarget.setCustomValidity("")} className={fieldClassName} />
          </div>
          <div>
            <label htmlFor={`${id}-postal-code`} className="text-sm font-medium text-slate-900">ZIP / postal code (optional)</label>
            <input id={`${id}-postal-code`} name="postalCode" autoComplete="postal-code" maxLength={32} className={fieldClassName} />
          </div>
        </div>

        <div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor={`${id}-phone-country`} className="text-sm font-medium text-slate-900">Phone country and calling code</label>
              <div className="relative">
                {phoneCountry && <span aria-hidden="true" className={`flag:${phoneCountry} pointer-events-none absolute left-3 top-1/2 -translate-y-1/2`} />}
                <select id={`${id}-phone-country`} name="phoneCountry" required value={phoneCountry} className={`${fieldClassName} ${phoneCountry ? "pl-11" : ""}`} onChange={(event) => {
                  setPhoneCountry(event.currentTarget.value);
                  event.currentTarget.form.elements.namedItem("contactNumber").setCustomValidity("");
                }}>
                  <option value="" disabled>Select a country</option>
                  {phoneCountries.map(({ code, name, callingCode }) => <option key={code} value={code}>{name} (+{callingCode})</option>)}
                </select>
              </div>
            </div>
            <div>
              <label htmlFor={`${id}-contact-number`} className="text-sm font-medium text-slate-900">Contact number</label>
              <input id={`${id}-contact-number`} name="contactNumber" type="tel" autoComplete="tel-national" required maxLength={40} aria-describedby={`${id}-contact-number-hint`} onInput={(event) => event.currentTarget.setCustomValidity("")} className={fieldClassName} />
            </div>
          </div>
          <p id={`${id}-contact-number-hint`} className="mt-1 text-sm text-slate-600">
            Enter your national number or an international number matching the selected calling code.
          </p>
        </div>

        <div>
          <label htmlFor={`${id}-username`} className="text-sm font-medium text-slate-900">
            Username
          </label>
          <input id={`${id}-username`} name="username" type="text" autoComplete="username" required pattern="[A-Za-z0-9](?:[A-Za-z0-9._]|-){2,63}" title="Use 3 to 64 letters, numbers, dots, underscores or hyphens; start with a letter or number." maxLength={64} aria-describedby={`${id}-username-hint`} className={fieldClassName} />
          <p id={`${id}-username-hint`} className="mt-1 text-sm text-slate-600">
            3–64 letters, numbers, dots, underscores or hyphens; start with a letter or number.
          </p>
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <label htmlFor={`${id}-birthday`} className="text-sm font-medium text-slate-900">
              Date of birth
            </label>
            <input id={`${id}-birthday`} name="birthday" type="date" autoComplete="bday" required min="1900-01-01" max={latestEligibleBirthday()} className={fieldClassName} />
          </div>
          <div>
            <label htmlFor={`${id}-gender`} className="text-sm font-medium text-slate-900">
              Gender
            </label>
            <select id={`${id}-gender`} name="gender" required defaultValue="" className={fieldClassName}>
              <option value="" disabled>Select an option</option>
              <option value="male">Male</option>
              <option value="female">Female</option>
            </select>
          </div>
        </div>

        <div>
          <label htmlFor={`${id}-password`} className="text-sm font-medium text-slate-900">
            Password
          </label>
          <input id={`${id}-password`} name="password" type="password" autoComplete="new-password" required minLength={12} maxLength={128} aria-describedby={`${id}-password-hint`} className={fieldClassName} />
          <p id={`${id}-password-hint`} className="mt-1 text-sm text-slate-600">
            Use at least 12 characters.
          </p>
        </div>
      </fieldset>

      <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
        <div className="flex items-center justify-between gap-4 font-semibold text-slate-900">
          <span>Registration fee</span>
          <span>₱100.00</span>
        </div>
        <p className="mt-2 text-sm text-slate-600">
          A one-time fee to join the SnapDesk marketplace.
        </p>
        <p className="mt-2 text-sm text-slate-600">
          Once payment is confirmed, we&apos;ll create your account.
          {verificationRequired && " Verify your email before signing in."}
        </p>
      </div>

      <p className="text-sm text-slate-600">
        Read our <Link to="/privacy-policy" className="text-primary underline">Privacy Policy</Link> and{" "}
        <Link to="/terms-and-conditions" className="text-primary underline">Terms and Conditions</Link>.
      </p>

      <Button type="submit" size="lg" fullWidth loading={submitting}>
        {submitting ? "Preparing checkout..." : "Continue to payment"}
      </Button>
    </form>
    </>
  );
}
