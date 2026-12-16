import React from "react";
import { Link } from "react-router-dom";
import Button from "./ui/Button";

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
  const handleSubmit = (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const address = form.elements.namedItem("address");
    const contactNumber = form.elements.namedItem("contactNumber");
    const phone = contactNumber.value.trim();
    const digitCount = phone.replace(/\D/g, "").length;
    address.setCustomValidity(address.value.trim() ? "" : "Enter your address.");
    contactNumber.setCustomValidity(phone && (!/^[+0-9().\s-]+$/.test(phone) || digitCount < 7 || digitCount > 20)
      ? "Enter a contact number with 7 to 20 digits."
      : "");
    if (!form.reportValidity()) return;

    const data = new FormData(form);
    onSubmit({
      fullName: data.get("fullName").trim(),
      email: data.get("email").trim(),
      address: data.get("address").trim(),
      contactNumber: data.get("contactNumber").trim(),
      username: data.get("username").trim(),
      birthday: data.get("birthday"),
      gender: data.get("gender"),
      password: data.get("password"),
      accountRole: data.get("accountRole"),
    });
  };

  return (
    <form onSubmit={handleSubmit} aria-busy={submitting} className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">Create your account</h1>
        <p className="mt-2 text-sm text-slate-600">
          All fields are required. You must be at least 18 years old to register.
        </p>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-800">
          {error}
        </div>
      )}

      <fieldset disabled={submitting} className="space-y-5">
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-slate-900">I want to</legend>
          <p className="text-sm text-slate-600">Choose one account type. You cannot change it yourself later.</p>
          <label className="flex items-start gap-3 text-sm text-slate-700">
            <input type="radio" name="accountRole" value="client" required className="mt-1" />
            <span><strong>Hire talent</strong> as a client and post jobs.</span>
          </label>
          <label className="flex items-start gap-3 text-sm text-slate-700">
            <input type="radio" name="accountRole" value="talent" required className="mt-1" />
            <span><strong>Find work</strong> as talent and apply for jobs.</span>
          </label>
        </fieldset>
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
          <textarea id={`${id}-address`} name="address" autoComplete="street-address" required maxLength={500} rows={3} aria-describedby={`${id}-address-hint`} onInput={(event) => event.currentTarget.setCustomValidity("")} className={fieldClassName} />
          <p id={`${id}-address-hint`} className="mt-1 text-sm text-slate-600">
            Include your city, postal code and country.
          </p>
        </div>

        <div>
          <label htmlFor={`${id}-contact-number`} className="text-sm font-medium text-slate-900">
            Contact number
          </label>
          <input id={`${id}-contact-number`} name="contactNumber" type="tel" autoComplete="tel" required maxLength={40} aria-describedby={`${id}-contact-number-hint`} onInput={(event) => event.currentTarget.setCustomValidity("")} className={fieldClassName} />
          <p id={`${id}-contact-number-hint`} className="mt-1 text-sm text-slate-600">
            Enter 7 to 20 digits; include the country code if applicable.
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
          Both clients and talent pay the same one-time registration fee.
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
  );
}
