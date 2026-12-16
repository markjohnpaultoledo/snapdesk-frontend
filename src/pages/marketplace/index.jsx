import React, { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import Button from "../../components/ui/Button";
import { inputStyle, linkStyle, Message, Page, request } from "../registration";

const labelStyle = "block text-sm font-medium text-slate-900";
const cardStyle = "rounded-xl border border-slate-200 bg-white p-5";
const statuses = ["submitted", "reviewed", "shortlisted", "declined"];
const skillArray = (value) => value.split(",").map((skill) => skill.trim()).filter(Boolean);

function useResource(path, revision = 0) {
  const [state, setState] = useState({ loading: true, data: null, error: null });
  useEffect(() => {
    let active = true;
    setState({ loading: true, data: null, error: null });
    request(path).then((data) => {
      if (active) setState({ loading: false, data, error: null });
    }).catch((error) => {
      if (active) setState({ loading: false, data: null, error });
    });
    return () => { active = false; };
  }, [path, revision]);
  return state;
}

function ProtectedPage({ children, admin = false, role }) {
  const { loading, data, error } = useResource("/auth/session");
  return <Page wide>
    {loading ? <Message>Checking your account…</Message> : error ? <>
      <Message error>{error.message}</Message>
      {error.status === 401 && <p className="mt-4"><Link className={linkStyle} to="/sign-in">Sign in</Link></p>}
    </> : !data.accountRole && !admin ? <Message>Choose your account type on your <Link className={linkStyle} to="/account">account page</Link>.</Message>
      : admin && !data.isAdmin ? <Message error>Staff access is required for this page.</Message>
      : role && data.accountRole !== role ? <Message error>This page requires a {role} account.</Message> : <>
      <nav aria-label="Account navigation" className="mb-8 flex flex-wrap gap-x-5 gap-y-2 text-sm">
        <Link className={linkStyle} to="/account">Account</Link>
        {data.accountRole === "talent" && <><Link className={linkStyle} to="/jobs">Find jobs</Link><Link className={linkStyle} to="/applications">Applications</Link></>}
        {data.accountRole === "client" && <Link className={linkStyle} to="/client/jobs">Manage your jobs</Link>}
        {data.accountRole && <Link className={linkStyle} to="/profile">Profile</Link>}
        {data.isAdmin && <Link className={linkStyle} to="/admin/jobs">Manage jobs</Link>}
      </nav>
      {children}
    </>}
  </Page>;
}

function Pagination({ page, hasMore, setPage }) {
  return <div className="mt-6 flex items-center gap-4">
    <Button variant="outline" size="sm" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</Button>
    <span className="text-sm text-slate-600">Page {page}</span>
    <Button variant="outline" size="sm" disabled={!hasMore} onClick={() => setPage(page + 1)}>Next</Button>
  </div>;
}

function Field({ label, children }) {
  return <label className={labelStyle}>{label}{children}</label>;
}

function Skills({ skills }) {
  if (!skills.length) return null;
  return <ul aria-label="Skills" className="mt-3 flex flex-wrap gap-2">
    {skills.map((skill) => <li key={skill} className="rounded-full bg-primary/5 px-3 py-1 text-xs text-primary">{skill}</li>)}
  </ul>;
}

function Budget({ job }) {
  const format = (value) => new Intl.NumberFormat("en", { style: "currency", currency: job.currency }).format(Number(value));
  return <span>{format(job.budget_min)}–{format(job.budget_max)} {job.job_type === "hourly" ? "per hour" : "fixed price"}</span>;
}

function JobList() {
  const [filters, setFilters] = useState("");
  const [page, setPage] = useState(1);
  const [filterError, setFilterError] = useState("");
  const { loading, data, error } = useResource(`/marketplace/jobs?${filters}${filters ? "&" : ""}page=${page}`);
  function search(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const values = Object.fromEntries(form);
    if ((values.min || values.max) && !values.currency) {
      setFilterError("Choose a currency when filtering by budget.");
      return;
    }
    if (values.min && values.max && Number(values.min) > Number(values.max)) {
      setFilterError("Minimum budget cannot exceed maximum budget.");
      return;
    }
    setFilterError("");
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(values)) if (value.trim()) params.set(key, value.trim());
    setPage(1);
    setFilters(params.toString());
  }
  return <>
    <h1 className="text-2xl font-bold text-slate-900">Find jobs</h1>
    <p className="mt-2 text-sm text-slate-600">Explore open opportunities and apply directly through SnapDesk.</p>
    <form onSubmit={search} className="mt-6 grid gap-4 rounded-xl bg-slate-50 p-4 sm:grid-cols-2 lg:grid-cols-5">
      <Field label="Keywords"><input name="search" maxLength={100} className={inputStyle} placeholder="Title, skills or description" /></Field>
      <Field label="Job type"><select name="type" className={inputStyle}><option value="">All types</option><option value="fixed">Fixed price</option><option value="hourly">Hourly</option></select></Field>
      <Field label="Currency"><select name="currency" className={inputStyle}><option value="">Any currency</option><option>PHP</option><option>USD</option><option>AUD</option></select></Field>
      <Field label="Minimum budget"><input name="min" type="number" min="0" max="9999999999.99" step="0.01" className={inputStyle} /></Field>
      <Field label="Maximum budget"><input name="max" type="number" min="0" max="9999999999.99" step="0.01" className={inputStyle} /></Field>
      {filterError && <div className="sm:col-span-2 lg:col-span-5"><Message error>{filterError}</Message></div>}
      <div className="sm:col-span-2 lg:col-span-5"><Button type="submit" size="sm">Search jobs</Button></div>
    </form>
    <div className="mt-6" aria-live="polite">
      {loading ? <Message>Loading jobs…</Message> : error ? <Message error>{error.message}</Message> : <>
        {!data.items.length ? <Message>No jobs match your search. Try different filters or check back later.</Message> :
          <div className="grid gap-4">{data.items.map((job) => <article key={job.id} className={cardStyle}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><h2 className="text-lg font-semibold"><Link className={linkStyle} to={`/jobs/${job.id}`}>{job.title}</Link></h2>
                <p className="mt-1 text-sm text-slate-600">{job.client_name} · {job.location}</p></div>
              <p className="text-sm font-medium text-slate-800"><Budget job={job} /></p>
            </div>
            <p className="mt-3 line-clamp-3 whitespace-pre-wrap text-sm text-slate-700">{job.description}</p>
            <Skills skills={job.skills} />
            {job.applied && <p className="mt-3 text-sm text-slate-600">Application submitted</p>}
          </article>)}</div>}
        <Pagination page={page} hasMore={data.hasMore} setPage={setPage} />
      </>}
    </div>
  </>;
}

export function JobsPage() {
  return <ProtectedPage role="talent"><JobList /></ProtectedPage>;
}

function JobDetails() {
  const { id } = useParams();
  const { loading, data: job, error } = useResource(`/marketplace/jobs/${encodeURIComponent(id)}`);
  const [busy, setBusy] = useState(false);
  const [applyError, setApplyError] = useState("");
  const [submitted, setSubmitted] = useState(false);
  async function apply(event) {
    event.preventDefault();
    const coverLetter = new FormData(event.currentTarget).get("coverLetter").trim();
    if (!coverLetter) { setApplyError("Enter a cover letter."); return; }
    setBusy(true);
    setApplyError("");
    try {
      await request(`/marketplace/jobs/${encodeURIComponent(id)}/applications`, { coverLetter });
      setSubmitted(true);
    } catch (err) { setApplyError(err.message); }
    finally { setBusy(false); }
  }
  return <>
    <Link to="/jobs" className={`${linkStyle} text-sm`}>Back to jobs</Link>
    {loading ? <div className="mt-5"><Message>Loading job…</Message></div> : error ? <div className="mt-5"><Message error>{error.message}</Message></div> : <>
      <h1 className="mt-5 text-2xl font-bold text-slate-900">{job.title}</h1>
      <p className="mt-2 text-sm text-slate-600">{job.client_name} · {job.location}</p>
      <p className="mt-3 font-medium"><Budget job={job} /></p>
      <Skills skills={job.skills} />
      <h2 className="mt-8 text-lg font-semibold">Job details</h2>
      <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-700">{job.description}</p>
      <section className="mt-8 border-t border-slate-200 pt-6">
        <h2 className="text-lg font-semibold">Apply for this job</h2>
        {submitted || job.applied ? <div className="mt-3"><Message>Your application was submitted. <Link className={linkStyle} to="/applications">Track your applications</Link>.</Message></div> :
          <form onSubmit={apply} className="mt-4 space-y-4" aria-busy={busy}>
            {applyError && <Message error>{applyError}</Message>}
            <Field label="Cover letter"><textarea name="coverLetter" required maxLength={5000} rows={7} className={inputStyle} /></Field>
            <p className="text-sm text-slate-600">The client who posted this job and SnapDesk staff can review your application, profile, email and contact number.</p>
            <Button type="submit" loading={busy}>Submit application</Button>
          </form>}
      </section>
    </>}
  </>;
}

export function JobPage() {
  return <ProtectedPage role="talent"><JobDetails /></ProtectedPage>;
}

function ProfileEditor({ profile }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  async function save(event) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      await request("/marketplace/profile", {
        headline: values.get("headline"), bio: values.get("bio"),
        skills: skillArray(values.get("skills")), portfolioUrl: values.get("portfolioUrl")
      });
      setSaved(true);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  return <form onSubmit={save} className="mt-6 space-y-5" aria-busy={busy}>
    {error && <Message error>{error}</Message>}
    {saved && <Message>Profile saved.</Message>}
    <p className="text-sm text-slate-600">{profile.full_name} · {profile.email}{profile.contact_number ? ` · ${profile.contact_number}` : ""}</p>
    <p className="text-sm text-slate-600">{profile.account_role === "talent" ? "The job's client and SnapDesk staff can see your profile and contact details when you apply." : "Your profile is not displayed on job listings."}</p>
    <Field label={profile.account_role === "client" ? "Company or organization" : "Professional headline"}><input name="headline" maxLength={120} defaultValue={profile.headline} className={inputStyle} placeholder={profile.account_role === "client" ? "Your company" : "e.g. Virtual assistant and customer support specialist"} /></Field>
    <Field label={profile.account_role === "client" ? "About your business" : "About you"}><textarea name="bio" maxLength={5000} rows={6} defaultValue={profile.bio} className={inputStyle} /></Field>
    {profile.account_role === "talent" ? <Field label="Skills (up to 10, separated by commas)"><input name="skills" defaultValue={profile.skills.join(", ")} className={inputStyle} /></Field> : <input name="skills" type="hidden" value="" />}
    <Field label={profile.account_role === "client" ? "Website URL (HTTPS)" : "Portfolio URL (HTTPS)"}><input name="portfolioUrl" type="url" maxLength={2048} defaultValue={profile.portfolio_url} className={inputStyle} placeholder="https://" /></Field>
    <Button type="submit" loading={busy}>Save profile</Button>
  </form>;
}

function Profile() {
  const { loading, data, error } = useResource("/marketplace/profile");
  return <><h1 className="text-2xl font-bold text-slate-900">Your profile</h1>
    {loading ? <div className="mt-5"><Message>Loading profile…</Message></div> : error ? <div className="mt-5"><Message error>{error.message}</Message></div> : <ProfileEditor profile={data} />}
  </>;
}

export function ProfilePage() {
  return <ProtectedPage><Profile /></ProtectedPage>;
}

function Applications() {
  const [page, setPage] = useState(1);
  const { loading, data, error } = useResource(`/marketplace/applications?page=${page}`);
  return <><h1 className="text-2xl font-bold text-slate-900">Your applications</h1>
    <div className="mt-5" aria-live="polite">
      {loading ? <Message>Loading applications…</Message> : error ? <Message error>{error.message}</Message> : <>
        {!data.items.length ? <Message>You haven&apos;t applied for any jobs yet. <Link className={linkStyle} to="/jobs">Explore jobs</Link>.</Message> :
          <div className="grid gap-4">{data.items.map((application) => <article key={application.id} className={cardStyle}>
            <h2 className="font-semibold">{application.job_status === "open" ? <Link className={linkStyle} to={`/jobs/${application.job_id}`}>{application.title}</Link> : application.title}</h2>
            <p className="mt-1 text-sm text-slate-600">{application.client_name} · {application.job_status === "closed" ? "Job closed · " : ""}Status: {application.status}</p>
            <details className="mt-3 text-sm"><summary className="cursor-pointer font-medium">Your cover letter</summary><p className="mt-2 whitespace-pre-wrap">{application.cover_letter}</p></details>
          </article>)}</div>}
        <Pagination page={page} hasMore={data.hasMore} setPage={setPage} />
      </>}
    </div>
  </>;
}

export function ApplicationsPage() {
  return <ProtectedPage role="talent"><Applications /></ProtectedPage>;
}

function JobCreationForm({ onCreated, basePath }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    setBusy(true);
    setError("");
    setSuccess(false);
    try {
      await request(`/marketplace/${basePath}/jobs`, { ...values, skills: skillArray(values.skills) });
      form.reset();
      setSuccess(true);
      onCreated();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  return <form onSubmit={submit} className="mt-5 space-y-4" aria-busy={busy}>
    {error && <Message error>{error}</Message>}
    {success && <Message>Job published.</Message>}
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Job title"><input name="title" required maxLength={160} className={inputStyle} /></Field>
      <Field label="Client name"><input name="clientName" required maxLength={160} className={inputStyle} /></Field>
      <Field label="Location or remote"><input name="location" required maxLength={160} className={inputStyle} placeholder="e.g. Remote" /></Field>
      <Field label="Skills (up to 10, separated by commas)"><input name="skills" className={inputStyle} /></Field>
      <Field label="Job type"><select name="jobType" className={inputStyle}><option value="fixed">Fixed price</option><option value="hourly">Hourly</option></select></Field>
      <Field label="Currency"><select name="currency" className={inputStyle}><option>PHP</option><option>USD</option><option>AUD</option></select></Field>
      <Field label="Minimum budget"><input name="budgetMin" type="number" min="0" max="9999999999.99" step="0.01" required className={inputStyle} /></Field>
      <Field label="Maximum budget"><input name="budgetMax" type="number" min="0" max="9999999999.99" step="0.01" required className={inputStyle} /></Field>
    </div>
    <Field label="Job description"><textarea name="description" rows={7} required maxLength={10000} className={inputStyle} /></Field>
    <Button type="submit" loading={busy}>Publish job</Button>
  </form>;
}

function ManageJobs({ basePath }) {
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [actionError, setActionError] = useState("");
  const [closing, setClosing] = useState("");
  const { loading, data, error } = useResource(`/marketplace/${basePath}/jobs?page=${page}`, revision);
  async function close(id) {
    if (!window.confirm("Close this job? New applications will no longer be accepted.")) return;
    setClosing(id);
    setActionError("");
    try { await request(`/marketplace/${basePath}/jobs/${id}/close`, {}); setRevision((value) => value + 1); }
    catch (err) { setActionError(err.message); }
    finally { setClosing(""); }
  }
  function created() { setPage(1); setRevision((value) => value + 1); }
  return <><h1 className="text-2xl font-bold text-slate-900">Manage jobs</h1>
    <details className="mt-5 rounded-xl border border-slate-200 p-5">
      <summary className="cursor-pointer font-semibold">Publish a job</summary>
      <JobCreationForm onCreated={created} basePath={basePath} />
    </details>
    <h2 className="mt-8 text-lg font-semibold">Job posts</h2>
    {actionError && <div className="mt-3"><Message error>{actionError}</Message></div>}
    <div className="mt-4" aria-live="polite">
      {loading ? <Message>Loading jobs…</Message> : error ? <Message error>{error.message}</Message> : <>
        {!data.items.length ? <Message>No jobs have been published yet.</Message> :
          <div className="grid gap-4">{data.items.map((job) => <article key={job.id} className={cardStyle}>
            <h3 className="font-semibold">{job.title}</h3>
            <p className="mt-1 text-sm text-slate-600">{job.client_name} · {job.status} · {job.application_count} applications</p>
            <div className="mt-4 flex flex-wrap items-center gap-4">
              <Link className={`${linkStyle} text-sm`} to={`/${basePath}/jobs/${job.id}/applications`}>Review applications</Link>
              {job.status === "open" && <Button variant="outline" size="sm" disabled={!!closing} onClick={() => close(job.id)}>{closing === job.id ? "Closing…" : "Close job"}</Button>}
            </div>
          </article>)}</div>}
        <Pagination page={page} hasMore={data.hasMore} setPage={setPage} />
      </>}
    </div>
  </>;
}

export function AdminJobsPage() {
  return <ProtectedPage admin><ManageJobs basePath="admin" /></ProtectedPage>;
}

export function ClientJobsPage() {
  return <ProtectedPage role="client"><ManageJobs basePath="client" /></ProtectedPage>;
}

function ReviewCard({ application, basePath }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  async function update(event) {
    event.preventDefault();
    const status = new FormData(event.currentTarget).get("status");
    setBusy(true);
    setError("");
    setSaved(false);
    try { await request(`/marketplace/${basePath}/applications/${application.id}/status`, { status }); setSaved(true); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  return <article className={cardStyle}>
    <h2 className="text-lg font-semibold">{application.full_name}</h2>
    {application.headline && <p className="mt-1 text-sm text-slate-700">{application.headline}</p>}
    <p className="mt-2 break-all text-sm text-slate-600">{application.email}{application.contact_number ? ` · ${application.contact_number}` : ""}</p>
    <Skills skills={application.skills} />
    {application.bio && <><h3 className="mt-4 font-medium">About</h3><p className="mt-1 whitespace-pre-wrap text-sm">{application.bio}</p></>}
    {application.portfolio_url && <p className="mt-3 text-sm"><a className={linkStyle} href={application.portfolio_url} target="_blank" rel="noopener noreferrer">View portfolio</a></p>}
    <h3 className="mt-4 font-medium">Cover letter</h3>
    <p className="mt-1 whitespace-pre-wrap text-sm">{application.cover_letter}</p>
    <form onSubmit={update} className="mt-4 flex flex-wrap items-end gap-3" aria-busy={busy}>
      <Field label="Application status"><select name="status" defaultValue={application.status} className={inputStyle}>{statuses.map((status) => <option key={status} value={status}>{status}</option>)}</select></Field>
      <Button type="submit" size="sm" loading={busy}>Update status</Button>
    </form>
    {error && <div className="mt-3"><Message error>{error}</Message></div>}
    {saved && <div className="mt-3"><Message>Status updated.</Message></div>}
  </article>;
}

function ReviewApplications({ basePath }) {
  const { id } = useParams();
  const [page, setPage] = useState(1);
  const { loading, data, error } = useResource(`/marketplace/${basePath}/jobs/${encodeURIComponent(id)}/applications?page=${page}`);
  return <><Link to={`/${basePath}/jobs`} className={`${linkStyle} text-sm`}>Back to job management</Link>
    <h1 className="mt-5 text-2xl font-bold text-slate-900">Applications{data ? `: ${data.jobTitle}` : ""}</h1>
    <div className="mt-5" aria-live="polite">
      {loading ? <Message>Loading applications…</Message> : error ? <Message error>{error.message}</Message> : <>
        {!data.items.length ? <Message>No applications yet.</Message> :
          <div className="grid gap-4">{data.items.map((application) => <ReviewCard key={application.id} application={application} basePath={basePath} />)}</div>}
        <Pagination page={page} hasMore={data.hasMore} setPage={setPage} />
      </>}
    </div>
  </>;
}

export function AdminApplicationsPage() {
  return <ProtectedPage admin><ReviewApplications basePath="admin" /></ProtectedPage>;
}

export function ClientApplicationsPage() {
  return <ProtectedPage role="client"><ReviewApplications basePath="client" /></ProtectedPage>;
}
