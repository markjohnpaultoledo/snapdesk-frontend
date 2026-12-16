import React, { useEffect, useRef, useState } from 'react';
import Icon from '../../../components/AppIcon';

export default function RegistrationPrompt({ isSignedIn }) {
  const dialogRef = useRef(null);
  const closeRef = useRef(null);
  const [available, setAvailable] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (isSignedIn !== false) return;
    const controller = new AbortController();
    fetch('/api/registration/config', { cache: 'no-store', signal: controller.signal })
      .then(async (response) => {
        if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) {
          throw new Error('Registration availability could not be checked');
        }
        const config = await response.json();
        if (typeof config.enabled !== 'boolean') throw new Error('Invalid registration availability response');
        return config.enabled;
      })
      .then((enabled) => setAvailable(enabled))
      .catch((error) => {
        if (error.name !== 'AbortError') console.error('Unable to check registration availability:', error.message);
      });
    return () => controller.abort();
  }, [isSignedIn]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !available || dismissed || isSignedIn !== false) return;
    const previousOverflow = document.body.style.overflow;
    dialog.showModal();
    closeRef.current?.focus();
    document.body.style.overflow = 'hidden';
    return () => {
      if (dialog.open) dialog.close();
      document.body.style.overflow = previousOverflow;
    };
  }, [available, dismissed, isSignedIn]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="registration-prompt-title"
      aria-describedby="registration-prompt-description"
      onCancel={(event) => { event.preventDefault(); setDismissed(true); }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          setDismissed(true);
        }
      }}
      className="m-auto max-h-[calc(100vh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-0 text-left shadow-strong backdrop:bg-slate-950/60"
    >
      <div className="p-6 sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <span className="rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-primary">
            For freelancers
          </span>
          <button
            ref={closeRef}
            type="button"
            onClick={() => setDismissed(true)}
            aria-label="Close registration prompt"
            className="rounded-lg p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <Icon name="X" size={20} />
          </button>
        </div>
        <h2 id="registration-prompt-title" className="mt-4 text-2xl font-bold text-slate-900 sm:text-3xl">
          Find your next opportunity
        </h2>
        <p id="registration-prompt-description" className="mt-3 text-sm leading-6 text-slate-600">
          Create a SnapDesk account to explore opportunities and show clients what you can do.
        </p>
        <ul className="mt-5 space-y-3 text-sm text-slate-700">
          <li className="flex items-start gap-3"><Icon name="Search" size={18} className="mt-0.5 shrink-0 text-primary" /><span>Browse job listings and client requirements</span></li>
          <li className="flex items-start gap-3"><Icon name="User" size={18} className="mt-0.5 shrink-0 text-primary" /><span>Build a profile with your skills and portfolio</span></li>
          <li className="flex items-start gap-3"><Icon name="Briefcase" size={18} className="mt-0.5 shrink-0 text-primary" /><span>Apply for jobs and track your applications</span></li>
        </ul>
        <p className="mt-5 rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
          Registration fee: <strong>₱100</strong>. Your account is created after payment is confirmed.
        </p>
        <div className="mt-6 grid gap-3">
          <a href="/register" className="rounded-lg bg-primary px-4 py-3 text-center text-sm font-semibold text-white transition-colors hover:bg-primary/90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
            Create an account
          </a>
          <button type="button" onClick={() => setDismissed(true)} className="rounded-lg px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
            Maybe later
          </button>
        </div>
        <p className="mt-4 text-center text-sm text-slate-600">
          Already registered? <a href="/sign-in" className="font-medium text-primary underline">Sign in</a>
        </p>
      </div>
    </dialog>
  );
}
