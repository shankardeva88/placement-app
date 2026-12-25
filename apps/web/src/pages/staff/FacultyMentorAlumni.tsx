import { useMemo, useState } from "react";
import { Phone, Search, Users2 } from "lucide-react";
import type { AlumniRecord, Department, Offer, Student } from "@placement-app/types";
import { useAuth } from "../../auth/AuthContext";
import { useStudentsDirectory } from "../../lib/studentsDirectoryLib";
import { useMyMentees } from "../../lib/menteeFollowUpLib";
import { useAllAlumni, createAlumniRecord, updateAlumniRecord } from "../../lib/alumniLib";
import type { AlumniInput } from "../../lib/alumniLib";
import { useAllOffers } from "../../lib/offersManagementLib";
import { useDrivesById } from "../../lib/graduateBatchLib";
import { AlumniForm, STATUS_BADGE, STATUS_LABEL } from "./Alumni";
import { useToast } from "../../components/ui/Toast";
import { Card } from "../../components/ui/Card";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { EmptyState } from "../../components/ui/EmptyState";
import { Skeleton } from "../../components/ui/Skeleton";
import { PageHeader } from "../../components/ui/PageHeader";

const inputClass =
  "w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500";
const labelClass = "mb-1 block text-sm font-medium text-slate-700";

interface AlumniRow {
  key: string;
  student: Student | null;
  record: AlumniRecord | null;
  rollNo: string;
  name: string;
  department: Department | undefined;
  batchYear: number | undefined;
}

/** A "placed" alumnus with no offer letter or joining report on file yet is
 * exactly the gap this page exists to close — the alumnus has no login to
 * fill that in themselves, so until their mentor calls them and records it,
 * the record just stays incomplete. */
function isMissingInfo(record: AlumniRecord | null): boolean {
  if (!record) return true;
  return record.placementStatus === "placed" && (!record.offerLetterUrl || !record.joiningReportUrl);
}

/** Mentor-scoped view of alumni this mentor is responsible for following up
 * with — unlike the other read-only mentor pages (Drives/Internships/
 * Training/Offers), this one IS write-capable (see database.rules.json's
 * alumni write rule): alumni can't log back in to update their own record,
 * so when one lands an offer or finishes joining after graduating, nobody
 * updates it unless their mentor calls them and fills it in by hand.
 * Create/Delete/Bulk-import/Graduate-a-batch stay coordinator-tier, same
 * split as Alumni.tsx's own GRADUATE_ROLES — only "update an existing
 * record" is exposed here.
 *
 * Two different sources feed this list, because not every alumnus has the
 * same history:
 *  - Former mentees who graduated through the app (Student.isAlumni, see
 *    graduateBatchLib.ts) — mentorMapping survives graduation, so these are
 *    just this mentor's own mentees, matched to their AlumniRecord by
 *    rollNo (AlumniRecord has no studentId — see its doc comment in
 *    packages/types).
 *  - Alumni bulk-imported straight into the `alumni` node (a batch that
 *    never existed as a live Student record at all, so there's no
 *    mentorMapping to find a mentor through) — these rely entirely on
 *    AlumniRecord.assignedMentorId, set by a coordinator on the Alumni page.
 * Deduped by alumniId so a record matching both ways doesn't show twice —
 * but NOT deduped by rollNo: a mentee with two offers has two AlumniRecord
 * rows, and both need their own card (and their own "Update details") so
 * the mentor can fill in whichever one's offer letter/joining report is
 * still missing, not just whichever happens to be most recently updated. */
export default function FacultyMentorAlumni() {
  const { appUser, firebaseUser } = useAuth();
  const mentees = useMyMentees(appUser, firebaseUser?.uid);
  const students = useStudentsDirectory(appUser);
  const alumni = useAllAlumni();
  const offers = useAllOffers(appUser);
  const drivesById = useDrivesById();
  const { showToast } = useToast();

  const [search, setSearch] = useState("");
  const [batchFilter, setBatchFilter] = useState<number | "">("");
  const [missingOnly, setMissingOnly] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  // "Graduate a Batch" only ever records one (the best) offer per person —
  // see bestOffer() in graduateBatchLib.ts — so a genuinely multi-offer
  // alumnus still only has one AlumniRecord until someone adds the second
  // one by hand. Coordinators do that from Alumni.tsx's "Add Alumnus"; this
  // is the mentor-side equivalent, scoped to one specific row they're
  // already looking at rather than a blank "add anyone" form.
  const [addingOfferFor, setAddingOfferFor] = useState<AlumniRow | null>(null);

  const studentsByUid = useMemo(() => Object.fromEntries((students ?? []).map((s) => [s.uid, s])), [students]);

  const alumniMenteeStudents = useMemo(() => {
    if (!mentees) return [];
    return mentees.map((m) => studentsByUid[m.studentId]).filter((s): s is Student => !!s && !!s.isAlumni);
  }, [mentees, studentsByUid]);

  // Every record per roll number, not just one — someone with two offers
  // (two separate companies) genuinely has two AlumniRecord rows, each with
  // its own offer letter/joining report to chase, so collapsing to "the
  // most recent one" (like Alumni.tsx's own flat-list view does, which is
  // fine there since it's just a summary) would silently hide the other
  // offer from the mentor who needs to update it.
  const alumniRecordsByRollNo = useMemo(() => {
    const map = new Map<string, AlumniRecord[]>();
    for (const a of alumni ?? []) {
      if (!map.has(a.rollNo)) map.set(a.rollNo, []);
      map.get(a.rollNo)!.push(a);
    }
    return map;
  }, [alumni]);

  const rows = useMemo(() => {
    const byKey = new Map<string, AlumniRow>();

    for (const student of alumniMenteeStudents) {
      const records = alumniRecordsByRollNo.get(student.rollNo) ?? [];
      if (records.length === 0) {
        const key = `student:${student.uid}`;
        byKey.set(key, {
          key,
          student,
          record: null,
          rollNo: student.rollNo,
          name: student.name,
          department: student.department,
          batchYear: student.batchYear,
        });
        continue;
      }
      for (const record of records) {
        byKey.set(record.alumniId, {
          key: record.alumniId,
          student,
          record,
          rollNo: student.rollNo,
          name: student.name,
          department: student.department,
          batchYear: student.batchYear,
        });
      }
    }

    if (firebaseUser) {
      for (const record of alumni ?? []) {
        if (record.assignedMentorId !== firebaseUser.uid) continue;
        if (byKey.has(record.alumniId)) continue; // already covered via the mentee match above
        byKey.set(record.alumniId, {
          key: record.alumniId,
          student: null,
          record,
          rollNo: record.rollNo,
          name: record.name,
          department: record.department,
          batchYear: record.batchYear,
        });
      }
    }

    return Array.from(byKey.values()).sort((a, b) => a.rollNo.localeCompare(b.rollNo));
  }, [alumniMenteeStudents, alumniRecordsByRollNo, alumni, firebaseUser]);

  const batchYears = useMemo(() => Array.from(new Set(rows.map((r) => r.batchYear).filter((y): y is number => y != null))).sort((a, b) => b - a), [rows]);

  const missingCount = useMemo(() => rows.filter((r) => isMissingInfo(r.record)).length, [rows]);

  // >1 here means a genuine multi-offer alumnus (one row per offer, see the
  // rows memo above) — surfaced on each of their cards so it reads as "2 of
  // their offers" rather than looking like an accidental duplicate.
  const rowCountByRollNo = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of rows) counts.set(r.rollNo, (counts.get(r.rollNo) ?? 0) + 1);
    return counts;
  }, [rows]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return rows
      .filter((r) => !batchFilter || r.batchYear === batchFilter)
      .filter((r) => !missingOnly || isMissingInfo(r.record))
      .filter((r) => !term || r.rollNo.toLowerCase().includes(term) || r.name.toLowerCase().includes(term));
  }, [rows, search, batchFilter, missingOnly]);

  const offersByStudentUid = useMemo(() => {
    const map = new Map<string, Offer[]>();
    for (const o of offers ?? []) {
      if (!map.has(o.studentId)) map.set(o.studentId, []);
      map.get(o.studentId)!.push(o);
    }
    return map;
  }, [offers]);

  // An offer the student already has on file (from before they graduated)
  // is almost always the "second offer" a mentor is trying to add here —
  // no reason to make them retype company/designation/CTC/offer letter by
  // hand when it's already in the system. Excludes companies that already
  // have an Alumni record for this roll number, so a offer that's already
  // been turned into one doesn't get suggested again.
  const candidateOffersFor = useMemo(() => {
    if (!addingOfferFor?.student) return [];
    const existingCompanies = new Set(
      (alumniRecordsByRollNo.get(addingOfferFor.rollNo) ?? []).map((a) => (a.companyName ?? "").trim().toLowerCase()).filter(Boolean)
    );
    return (offersByStudentUid.get(addingOfferFor.student.uid) ?? []).filter((o) => {
      const companyName = drivesById?.[o.driveId]?.companyName ?? "";
      return !existingCompanies.has(companyName.trim().toLowerCase());
    });
  }, [addingOfferFor, alumniRecordsByRollNo, offersByStudentUid, drivesById]);

  const loading = mentees === null || students === null || alumni === null;

  async function handleSaveEdit(input: AlumniInput) {
    if (!editingId) return;
    await updateAlumniRecord(editingId, input);
    showToast("Alumnus updated");
    setEditingId(null);
  }

  async function handleAddOffer(input: AlumniInput) {
    if (!firebaseUser) return;
    await createAlumniRecord(input, firebaseUser.uid);
    showToast("Offer added");
    setAddingOfferFor(null);
  }

  async function handleUseOffer(offer: Offer) {
    if (!addingOfferFor || !firebaseUser) return;
    await createAlumniRecord(
      {
        rollNo: addingOfferFor.rollNo,
        name: addingOfferFor.name,
        department: addingOfferFor.department ?? "CSE",
        batchYear: addingOfferFor.batchYear ?? new Date().getFullYear(),
        placementStatus: "placed",
        companyName: drivesById?.[offer.driveId]?.companyName,
        designation: offer.designation,
        ctc: offer.ctc,
        offerLetterUrl: offer.offerLetterUrl,
        assignedMentorId: firebaseUser.uid,
      },
      firebaseUser.uid
    );
    showToast("Offer added");
    setAddingOfferFor(null);
  }

  const editingRecord = editingId ? alumni?.find((a) => a.alumniId === editingId) : undefined;

  return (
    <div>
      <PageHeader
        title="Alumni"
        subtitle={
          loading
            ? undefined
            : `${filtered.length} of ${rows.length} alumni${missingCount > 0 ? ` — ${missingCount} missing offer letter / joining report` : ""}`
        }
        icon={Users2}
        gradient="from-slate-500 to-slate-700"
      />

      {editingRecord && (
        <Card className="mb-6">
          <h3 className="mb-4 text-base font-semibold text-slate-900">Update alumnus details</h3>
          <AlumniForm initial={editingRecord} onSubmit={handleSaveEdit} onCancel={() => setEditingId(null)} />
        </Card>
      )}

      {addingOfferFor && (
        <Card className="mb-6">
          <h3 className="mb-4 text-base font-semibold text-slate-900">
            {addingOfferFor.record ? `Add another offer for ${addingOfferFor.name}` : `Add alumni record for ${addingOfferFor.name}`}
          </h3>
          {addingOfferFor.record && (
            <p className="mb-4 text-sm text-slate-500">
              For a second (or third) offer at a different company — this adds a new record, it doesn't replace the
              existing one(s).
            </p>
          )}

          {candidateOffersFor.length > 0 && (
            <div className="mb-4 space-y-2 rounded-lg bg-slate-50 p-3">
              <p className="text-sm font-medium text-slate-700">Already on file from before they graduated:</p>
              {candidateOffersFor.map((o) => (
                <div key={o.offerId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white p-2">
                  <p className="text-sm text-slate-600">
                    {drivesById?.[o.driveId]?.companyName ?? o.driveId} — {o.designation} · {o.ctc} LPA
                  </p>
                  <Button variant="secondary" onClick={() => handleUseOffer(o)} className="!px-2.5 !py-1 text-xs">
                    Use this offer
                  </Button>
                </div>
              ))}
              <p className="text-xs text-slate-500">...or fill in a different company by hand below.</p>
            </div>
          )}

          <AlumniForm
            seed={{
              rollNo: addingOfferFor.rollNo,
              name: addingOfferFor.name,
              department: addingOfferFor.department ?? "CSE",
              batchYear: addingOfferFor.batchYear ?? new Date().getFullYear(),
              assignedMentorId: firebaseUser?.uid,
            }}
            onSubmit={handleAddOffer}
            onCancel={() => setAddingOfferFor(null)}
          />
        </Card>
      )}

      <Card className="mb-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className={labelClass}>Search</label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                placeholder="Roll no or name"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className={`${inputClass} pl-9`}
              />
            </div>
          </div>
          {batchYears.length > 1 && (
            <div>
              <label className={labelClass}>Batch</label>
              <select
                value={batchFilter}
                onChange={(e) => setBatchFilter(e.target.value ? Number(e.target.value) : "")}
                className={inputClass}
              >
                <option value="">All batches</option>
                {batchYears.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
          )}
          {missingCount > 0 && (
            <div className="flex items-end">
              <Button variant="secondary" onClick={() => setMissingOnly((v) => !v)} className="w-full sm:w-auto">
                {missingOnly ? "Show all" : `Show missing only (${missingCount})`}
              </Button>
            </div>
          )}
        </div>
      </Card>

      {loading && <Skeleton className="h-40" />}

      {!loading && rows.length === 0 && <EmptyState icon={Users2} title="No alumni assigned to you yet" />}

      {!loading && rows.length > 0 && filtered.length === 0 && <EmptyState icon={Search} title="No alumni match these filters" />}

      {!loading && filtered.length > 0 && (
        <div className="space-y-3">
          {filtered.map((row) => (
            <Card key={row.key}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-medium text-slate-900">
                    {row.rollNo} — {row.name}
                    {(rowCountByRollNo.get(row.rollNo) ?? 0) > 1 && (
                      <span className="ml-2 text-xs font-normal text-slate-400">(multiple offers)</span>
                    )}
                  </p>
                  <p className="text-sm text-slate-500">
                    {row.department} · Batch {row.batchYear}
                  </p>
                  {row.record && (row.record.companyName || row.record.designation || row.record.ctc != null) && (
                    <p className="text-sm text-slate-500">
                      {row.record.companyName}
                      {row.record.designation ? ` · ${row.record.designation}` : ""}
                      {row.record.ctc != null ? ` · ${row.record.ctc} LPA` : ""}
                    </p>
                  )}
                  {(() => {
                    const phone = row.record?.contactPhone || row.student?.studentPhone;
                    const email = row.record?.contactEmail || row.student?.personalEmail || row.student?.email;
                    return (
                      (phone || email) && (
                        <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-400">
                          <Phone className="h-3 w-3" />
                          {[phone, email].filter(Boolean).join(" · ")}
                        </p>
                      )
                    );
                  })()}
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  {row.record ? (
                    <Badge variant={STATUS_BADGE[row.record.placementStatus]}>{STATUS_LABEL[row.record.placementStatus]}</Badge>
                  ) : (
                    <Badge variant="neutral">No alumni record</Badge>
                  )}
                  {isMissingInfo(row.record) && <Badge variant="warning">Missing details</Badge>}
                </div>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-3">
                {row.record?.offerLetterUrl && (
                  <a href={row.record.offerLetterUrl} target="_blank" rel="noreferrer" className="text-xs font-medium text-brand-600 hover:underline">
                    View offer letter
                  </a>
                )}
                {row.record?.joiningReportUrl && (
                  <a href={row.record.joiningReportUrl} target="_blank" rel="noreferrer" className="text-xs font-medium text-brand-600 hover:underline">
                    View joining report
                  </a>
                )}
                {row.record && (
                  <button onClick={() => setEditingId(row.record!.alumniId)} className="text-xs font-medium text-brand-700 hover:underline">
                    Update details
                  </button>
                )}
                <button onClick={() => setAddingOfferFor(row)} className="text-xs font-medium text-brand-700 hover:underline">
                  {row.record ? "Add another offer" : "Add alumni record"}
                </button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
