import { useMemo, useState } from "react";
import { ChevronDown, ChevronUp, FileText, Search } from "lucide-react";
import type { JoiningReport, Offer, OfferStatus, Student } from "@placement-app/types";
import { useAuth } from "../../auth/AuthContext";
import { useMyMentees } from "../../lib/menteeFollowUpLib";
import { useStudentsDirectory } from "../../lib/studentsDirectoryLib";
import { useAllOffers, useAllJoiningReports } from "../../lib/offersManagementLib";
import { useDrivesById } from "../../lib/graduateBatchLib";
import { driveRoleSummary } from "../../lib/driveRolesLib";
import { Card } from "../../components/ui/Card";
import { Badge } from "../../components/ui/Badge";
import type { BadgeVariant } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { EmptyState } from "../../components/ui/EmptyState";
import { Skeleton } from "../../components/ui/Skeleton";
import { PageHeader } from "../../components/ui/PageHeader";

const inputClass =
  "rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500";

const OFFER_STATUS_BADGE: Record<OfferStatus, BadgeVariant> = {
  received: "brand",
  verified: "brand",
  accepted: "success",
  declined: "danger",
};
const OFFER_STATUS_OPTIONS: OfferStatus[] = ["received", "verified", "accepted", "declined"];

function OfferCard({
  offer,
  student,
  companyName,
  report,
}: {
  offer: Offer;
  student: Student | undefined;
  companyName: string;
  report: JoiningReport | undefined;
}) {
  return (
    <div className="rounded-lg border border-slate-200 p-3">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="flex items-center gap-1.5 font-medium text-slate-900">
            {student ? `${student.rollNo} — ${student.name}` : offer.studentId}
            {student?.pgProgram && <Badge variant="neutral">PG</Badge>}
          </p>
          <p className="text-sm text-slate-500">
            {companyName} — {offer.designation} · {offer.ctc} LPA
          </p>
        </div>
        <Badge variant={OFFER_STATUS_BADGE[offer.status]}>{offer.status}</Badge>
      </div>

      {(offer.offerLetterUrl || report) && (
        <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
          {offer.offerLetterUrl && (
            <a href={offer.offerLetterUrl} target="_blank" rel="noreferrer" className="font-medium text-brand-600 hover:underline">
              Offer letter
            </a>
          )}
          {report && (
            <>
              <Badge variant={report.status === "verified" ? "success" : "warning"}>Joining: {report.status}</Badge>
              <a href={report.proofUrl} target="_blank" rel="noreferrer" className="font-medium text-brand-600 hover:underline">
                Proof
              </a>
            </>
          )}
        </div>
      )}
    </div>
  );
}

// Company-first, click-to-expand — same pattern as the coordinator-side
// Offers page, just without the record/edit/delete/verify actions (those
// stay coordinator/hod-tier — see this page's own doc comment below).
function CompanyOffersGroup({
  companyName,
  roleSummary,
  offers,
  studentsByUid,
  joiningReports,
  expanded,
  onToggle,
}: {
  companyName: string;
  roleSummary: string;
  offers: Offer[];
  studentsByUid: Record<string, Student>;
  joiningReports: Record<string, JoiningReport>;
  expanded: boolean;
  onToggle: () => void;
}) {
  return (
    <Card>
      <button type="button" onClick={onToggle} className="flex w-full items-start justify-between gap-4 text-left">
        <div>
          <h3 className="text-base font-semibold text-slate-900">{companyName}</h3>
          <p className="text-sm text-slate-500">{roleSummary}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Badge variant="brand">
            {offers.length} mentee{offers.length === 1 ? "" : "s"}
          </Badge>
          {expanded ? <ChevronUp className="h-4 w-4 text-slate-400" /> : <ChevronDown className="h-4 w-4 text-slate-400" />}
        </div>
      </button>
      {expanded && (
        <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
          {offers.map((o) => (
            <OfferCard
              key={o.offerId}
              offer={o}
              student={studentsByUid[o.studentId]}
              companyName={companyName}
              report={joiningReports[o.offerId]}
            />
          ))}
        </div>
      )}
    </Card>
  );
}

/** Read-only — recording/editing an offer, and verifying a joining report,
 * stay coordinator/hod-tier, same split as FacultyMentorDrives.tsx and
 * FacultyMentorInternships.tsx. Scoped to this mentor's own mentees, not
 * the whole department. Same search/drive/batch/status filters and
 * company-wise/student-wise toggle as the coordinator-side Offers page. */
export default function FacultyMentorOffers() {
  const { appUser, firebaseUser } = useAuth();
  const [search, setSearch] = useState("");
  const [driveFilter, setDriveFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<OfferStatus | "">("");
  const [batchFilter, setBatchFilter] = useState<number | "">("");
  const [viewMode, setViewMode] = useState<"company" | "student">("company");
  // Only one company group open at a time — same fix as the coordinator
  // Offers page: each group used to track its own expanded state, so
  // opening a new one left every previously-opened group still expanded.
  const [expandedDriveId, setExpandedDriveId] = useState<string | null>(null);

  const mentees = useMyMentees(appUser, firebaseUser?.uid);
  const students = useStudentsDirectory(appUser);
  const offers = useAllOffers(appUser);
  const joiningReports = useAllJoiningReports(appUser);
  const drivesById = useDrivesById();

  const studentsByUid = useMemo(() => Object.fromEntries((students ?? []).map((s) => [s.uid, s])), [students]);
  const menteeUids = useMemo(() => new Set((mentees ?? []).map((m) => m.studentId)), [mentees]);

  const menteeOffers = useMemo(() => {
    if (!offers || !mentees) return null;
    return offers.filter((o) => menteeUids.has(o.studentId));
  }, [offers, mentees, menteeUids]);

  // Which drives actually have a mentee offer recorded — narrower than
  // every drive ever run, same convention as the coordinator-side page.
  const driveOptions = useMemo(() => {
    if (!menteeOffers) return [];
    const ids = Array.from(new Set(menteeOffers.map((o) => o.driveId)));
    return ids
      .map((id) => ({ id, name: drivesById?.[id]?.companyName ?? id }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [menteeOffers, drivesById]);

  // Batch years actually present among mentees with an offer — same "built
  // from loaded data" convention as driveOptions above.
  const batchYearOptions = useMemo(() => {
    if (!menteeOffers) return [];
    const years = new Set<number>();
    for (const o of menteeOffers) {
      const y = studentsByUid[o.studentId]?.batchYear;
      if (y != null) years.add(y);
    }
    return Array.from(years).sort((a, b) => a - b);
  }, [menteeOffers, studentsByUid]);

  const filtered = useMemo(() => {
    if (!menteeOffers) return null;
    const term = search.trim().toLowerCase();
    return menteeOffers
      .filter((o) => !driveFilter || o.driveId === driveFilter)
      .filter((o) => !statusFilter || o.status === statusFilter)
      .filter((o) => !batchFilter || studentsByUid[o.studentId]?.batchYear === batchFilter)
      .filter((o) => {
        if (!term) return true;
        const student = studentsByUid[o.studentId];
        return !!student && (student.rollNo.toLowerCase().includes(term) || student.name.toLowerCase().includes(term));
      })
      .sort((a, b) => (studentsByUid[a.studentId]?.rollNo ?? "").localeCompare(studentsByUid[b.studentId]?.rollNo ?? ""));
  }, [menteeOffers, search, driveFilter, statusFilter, batchFilter, studentsByUid]);

  const groupedByDrive = useMemo(() => {
    if (!filtered) return null;
    const map = new Map<string, Offer[]>();
    for (const o of filtered) {
      if (!map.has(o.driveId)) map.set(o.driveId, []);
      map.get(o.driveId)!.push(o);
    }
    return Array.from(map.entries())
      .map(([driveId, offersForDrive]) => ({ driveId, offers: offersForDrive }))
      .sort((a, b) => (drivesById?.[a.driveId]?.companyName ?? a.driveId).localeCompare(drivesById?.[b.driveId]?.companyName ?? b.driveId));
  }, [filtered, drivesById]);

  return (
    <div>
      <PageHeader
        title="Offers"
        subtitle="Offers recorded for your mentees — read-only, same records your coordinator manages."
        icon={FileText}
        gradient="from-emerald-500 to-teal-600"
      />

      {menteeOffers !== null && menteeOffers.length > 0 && (
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          <div className="relative flex-1 sm:min-w-[200px]">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              placeholder="Search by roll number or name"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className={`${inputClass} w-full pl-9`}
            />
          </div>
          <select value={driveFilter} onChange={(e) => setDriveFilter(e.target.value)} className={`${inputClass} sm:w-56`}>
            <option value="">All drives</option>
            {driveOptions.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as OfferStatus | "")} className={`${inputClass} sm:w-40`}>
            <option value="">All statuses</option>
            {OFFER_STATUS_OPTIONS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          {batchYearOptions.length > 0 && (
            <select
              value={batchFilter}
              onChange={(e) => setBatchFilter(e.target.value ? Number(e.target.value) : "")}
              className={`${inputClass} sm:w-40`}
            >
              <option value="">All batches</option>
              {batchYearOptions.map((y) => (
                <option key={y} value={y}>
                  Batch {y}
                </option>
              ))}
            </select>
          )}
          <Button
            variant="secondary"
            onClick={() => setViewMode((v) => (v === "company" ? "student" : "company"))}
            className="w-full sm:w-auto"
          >
            {viewMode === "company" ? "Student-wise" : "Company-wise"}
          </Button>
        </div>
      )}

      {menteeOffers === null && (
        <div className="space-y-3">
          <Skeleton className="h-32" />
        </div>
      )}

      {menteeOffers !== null && menteeOffers.length === 0 && (
        <EmptyState icon={FileText} title="No offers recorded for your mentees yet" />
      )}

      {filtered !== null && menteeOffers !== null && menteeOffers.length > 0 && filtered.length === 0 && (
        <EmptyState icon={Search} title="No offers match your filters" />
      )}

      {viewMode === "company" ? (
        <div className="space-y-4">
          {groupedByDrive?.map((g) => (
            <CompanyOffersGroup
              key={g.driveId}
              companyName={drivesById?.[g.driveId]?.companyName ?? g.driveId}
              roleSummary={drivesById?.[g.driveId] ? driveRoleSummary(drivesById[g.driveId]) : ""}
              offers={g.offers}
              studentsByUid={studentsByUid}
              joiningReports={joiningReports}
              expanded={expandedDriveId === g.driveId}
              onToggle={() => setExpandedDriveId((id) => (id === g.driveId ? null : g.driveId))}
            />
          ))}
        </div>
      ) : (
        <div className="space-y-3">
          {filtered?.map((o) => (
            <OfferCard
              key={o.offerId}
              offer={o}
              student={studentsByUid[o.studentId]}
              companyName={drivesById?.[o.driveId]?.companyName ?? o.driveId}
              report={joiningReports[o.offerId]}
            />
          ))}
        </div>
      )}
    </div>
  );
}
