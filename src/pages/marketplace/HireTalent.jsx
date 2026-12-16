import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import Icon from "../../components/AppIcon";
import Button from "../../components/ui/Button";
import { inputStyle, Message } from "../registration";
import { Pagination, ProtectedPage, Skills, useResource } from "./index";

function Avatar({ name, large = false }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  return <div aria-hidden="true" className={`flex shrink-0 items-center justify-center rounded-full bg-[#dcefed] font-semibold text-[#176968] ${large ? "h-20 w-20 text-2xl" : "h-14 w-14 text-lg"}`}>{initials}</div>;
}

function TalentCard({ talent, onOpen }) {
  return <article className="flex h-full flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-subtle sm:p-6">
    <div className="flex items-start gap-4">
      <Avatar name={talent.full_name} />
      <div className="min-w-0 flex-1">
        <h3 className="break-words text-lg font-semibold text-slate-900">{talent.full_name}</h3>
        {talent.headline && <p className="mt-1 break-words text-sm text-slate-700">{talent.headline}</p>}
      </div>
    </div>
    <Skills skills={talent.skills} />
    {talent.bio && <p className="mt-4 line-clamp-3 break-words whitespace-pre-wrap text-sm leading-6 text-slate-600">{talent.bio}</p>}
    <div className="mt-auto pt-5">
      <Button type="button" onClick={onOpen} aria-label={`View profile of ${talent.full_name}`} className="rounded-full bg-[#176968] px-5 text-white hover:bg-[#125754]">View profile</Button>
    </div>
  </article>;
}

function TalentDrawer({ id, onClose }) {
  const dialogRef = useRef(null);
  const closeRef = useRef(null);
  const { loading, data, error } = useResource(`/marketplace/talent/${encodeURIComponent(id)}`);

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    closeRef.current.focus();
    return () => { if (dialog.open) dialog.close(); };
  }, []);

  return <dialog ref={dialogRef} onClose={onClose} onKeyDown={(event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.currentTarget.close();
    }
  }} onClick={(event) => {
    if (event.target === event.currentTarget) event.currentTarget.close();
  }} aria-labelledby="talent-drawer-heading" className="fixed inset-y-0 right-0 m-0 ml-auto h-full max-h-none w-full max-w-3xl overflow-y-auto bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-950/50">
    <div className="sticky top-0 z-10 flex items-center justify-between gap-4 border-b border-slate-200 bg-white px-5 py-4 sm:px-8">
      <h2 id="talent-drawer-heading" className="text-lg font-semibold">Talent profile</h2>
      <form method="dialog"><button ref={closeRef} type="submit" aria-label="Close profile" className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#176968]"><Icon name="X" size={22} aria-hidden="true" /></button></form>
    </div>
    <div className="p-5 sm:p-8">
      {loading ? <Message>Loading profile…</Message> : error ? <Message error>{error.message}</Message> : <>
        <div className="flex flex-wrap items-center gap-5">
          <Avatar name={data.full_name} large />
          <div className="min-w-0">
            <h3 className="break-words text-2xl font-semibold">{data.full_name}</h3>
            {data.headline && <p className="mt-2 break-words text-sm text-slate-600">{data.headline}</p>}
          </div>
        </div>
        <section aria-labelledby="talent-about-heading" className="mt-8 rounded-2xl border border-slate-200 p-5 sm:p-6">
          <h4 id="talent-about-heading" className="text-lg font-semibold">About</h4>
          <p className="mt-4 break-words whitespace-pre-wrap text-sm leading-7 text-slate-700">{data.bio || "This talent has not added an introduction yet."}</p>
        </section>
        {data.skills.length > 0 && <section aria-labelledby="talent-skills-heading" className="mt-5 rounded-2xl border border-slate-200 p-5 sm:p-6">
          <h4 id="talent-skills-heading" className="text-lg font-semibold">Skills</h4>
          <Skills skills={data.skills} />
        </section>}
        {data.portfolio_url && <section aria-labelledby="talent-portfolio-heading" className="mt-5 rounded-2xl border border-slate-200 p-5 sm:p-6">
          <h4 id="talent-portfolio-heading" className="text-lg font-semibold">Portfolio</h4>
          <a href={data.portfolio_url} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex items-center gap-2 break-all text-sm font-medium text-[#176968] underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#176968]">Visit portfolio <Icon name="ExternalLink" size={15} aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span></a>
        </section>}
      </>}
    </div>
  </dialog>;
}

function TalentDirectory() {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState(null);
  const params = new URLSearchParams({ page: String(page) });
  if (search) params.set("search", search);
  const { loading, data, error } = useResource(`/marketplace/talent?${params}`);

  function submitSearch(event) {
    event.preventDefault();
    setPage(1);
    setSearch(new FormData(event.currentTarget).get("search").trim());
  }

  return <>
    <section className="rounded-2xl bg-gradient-to-br from-[#eef8f7] via-white to-[#faf6e9] px-5 py-8 text-center sm:px-8 sm:py-12">
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#235e5e]">Hire talent with SnapDesk</p>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight text-slate-900 sm:text-4xl">Find the right talent for your next project</h1>
      <p className="mx-auto mt-3 max-w-2xl text-sm leading-6 text-slate-600 sm:text-base">Explore profiles shared by professionals and discover the skills your team needs.</p>
      <Link to="/client/jobs" className="mt-6 inline-flex min-h-11 items-center rounded-full bg-[#176968] px-6 text-sm font-semibold text-white hover:bg-[#125754] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#176968]">Manage your job posts</Link>
    </section>
    <section aria-labelledby="talent-search-heading" className="mt-8">
      <h2 id="talent-search-heading" className="text-lg font-semibold text-slate-900">Search talent</h2>
      <form onSubmit={submitSearch} className="mt-4 flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
        <label className="min-w-0 flex-1 basis-64 text-sm font-medium text-slate-900">Keywords
          <input name="search" maxLength={100} className={inputStyle} placeholder="Name, headline or skill" />
        </label>
        <Button type="submit" className="bg-[#176968] text-white hover:bg-[#125754]">Search talent</Button>
      </form>
    </section>
    <section aria-labelledby="talent-results-heading" className="mt-10">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div><p className="text-xs font-semibold uppercase tracking-[0.15em] text-[#235e5e]">Find your next collaborator</p><h2 id="talent-results-heading" className="mt-2 text-2xl font-semibold">Talent profiles</h2></div>
        {!loading && !error && data && <p className="text-sm text-slate-600">Showing {data.items.length} {data.items.length === 1 ? "profile" : "profiles"} on this page</p>}
      </div>
      <div className="mt-5" aria-live="polite">
        {loading ? <Message>Loading talent…</Message> : error ? <Message error>{error.message}</Message> : <>
          {data.items.length ? <div className="grid gap-4 md:grid-cols-2">{data.items.map((talent) => <TalentCard key={talent.id} talent={talent} onOpen={() => setSelectedId(talent.id)} />)}</div> :
            <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center"><p className="font-semibold text-slate-900">No matching profiles yet</p><p className="mt-2 text-sm text-slate-600">Try different keywords or check back later.</p></div>}
          <Pagination page={page} hasMore={data.hasMore} setPage={setPage} />
        </>}
      </div>
    </section>
    {selectedId && <TalentDrawer key={selectedId} id={selectedId} onClose={() => setSelectedId(null)} />}
  </>;
}

export default function HireTalentPage() {
  return <ProtectedPage role="client"><TalentDirectory /></ProtectedPage>;
}
