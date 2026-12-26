import { useMemo, useState } from "react";
import { ChevronDown, ChevronUp, Phone, Search, Users2 } from "lucide-react";
import type { AlumniPlacementStatus, AlumniRecord, Department, Offer, Student } from "@placement-app/types";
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

// "Update"/"Add another offer" open a form near the top of the page, but
// get clicked from inside a person's card further down the list — without
// this, the form renders off-screen above the scroll position.
function scrollIntoViewOnMount(node: HTMLDivElement | null) {
  if (node) node.scrollIntoView({ behavior: "smooth", block: "start" });
}

interface AlumniRow {
  key: string;
  student: Student | null;
  record: AlumniRecord | null;
  rollNo: string;
  name: string;
  department: Department | undefined;
  batchYear: number | undefined;
}

// One card per PERSON instead of one per offer — a multi-offer alumnus
// used to produce two separate, identical-looking cards with no visible
// link between them, which is exactly what made it hard to tell "this
// person has 2 offers and one's incomplete" at a glance. Grouping by
// rollNo puts every one of their offers under a single header, each still
// editable on its own.
interface PersonGroup {
  rollNo: string;
  name: string;
  department: Department | undefined;
  batchYear: number | undefined;
  student: Student | null;
  offers: AlumniRow[];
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
  const [statusFilter, setStatusFilter] = useState<AlumniPlacementStatus | "">("");
  const [companyFilter, setCompanyFilter] = useState("");
  const [activeTab, setActiveTab] = useState<"all" | "followup">("all");
  const [editingId, setEditingId] = useState<string | null>(null);
  // "Graduate a Batch" only ever records one (the best) offer per person —
  // see bestOffer() in graduateBatchLib.ts — so a genuinely multi-offer
  // alumnus still only has one AlumniRecord until someone adds the second
  // one by hand. Coordinators do that from Alumni.tsx's "Add Alumnus"; this
  // is the mentor-side equivalent, scoped to one specific row they're
  // already looking at rather than a blank "add anyone" form.
  const [addingOfferFor, setAddingOfferFor] = useState<AlumniRow | null>(null);
  // Every person's offers used to render expanded all the time — fine for
  // one or two people, cluttered once there were a dozen, each with its own
  // offer details always on screen. Click-to-expand, one person at a time,
  // same pattern as the company groups on the Offers/Alumni pages.
  const [expandedRollNo, setExpandedRollNo] = useState<string | null>(null);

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
      // assignedMentorId is set per-offer (see AlumniRecord's doc comment),
      // but a second offer added later — by hand, or by a coordinator who
      // didn't re-pick the mentor — often has no assignedMentorId of its
      // own. Rather than leaving that offer invisible until someone
      // remembers to assign it individually, treat "any offer for this
      // roll number assigned to me" as "I own this whole person" and pull
      // in every offer under that roll number, assigned or not.
      const rollNosAssignedToMe = new Set((alumni ?? []).filter((a) => a.assignedMentorId === firebaseUser.uid).map((a) => a.rollNo));
      for (const record of alumni ?? []) {
        if (!rollNosAssignedToMe.has(record.rollNo)) continue;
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

  const statusOptions = useMemo(
    () => Array.from(new Set(rows.map((r) => r.record?.placementStatus).filter((s): s is AlumniPlacementStatus => !!s))),
    [rows]
  );

  const companyOptions = useMemo(
    () => Array.from(new Set(rows.map((r) => r.record?.companyName).filter((c): c is string => !!c))).sort((a, b) => a.localeCompare(b)),
    [rows]
  );

  const missingCount = useMemo(() => rows.filter((r) => isMissingInfo(r.record)).length, [rows]);

  const groups = useMemo(() => {
    const byRollNo = new Map<string, PersonGroup>();
    for (const row of rows) {
      let group = byRollNo.get(row.rollNo);
      if (!group) {
        group = { rollNo: row.rollNo, name: row.name, department: row.department, batchYear: row.batchYear, student: row.student, offers: [] };
        byRollNo.set(row.rollNo, group);
      }
      if (row.student) group.student = row.student;
      group.offers.push(row);
    }
    return Array.from(byRollNo.values()).sort((a, b) => a.rollNo.localeCompare(b.rollNo));
  }, [rows]);

  const followUpCount = useMemo(() => groups.filter((g) => g.offers.some((o) => isMissingInfo(o.record))).length, [groups]);

  const filteredGroups = useMemo(() => {
    const term = search.trim().toLowerCase();
    return groups
      .filter((g) => !batchFilter || g.batchYear === batchFilter)
      .filter((g) => !statusFilter || g.offers.some((o) => o.record?.placementStatus === statusFilter))
      .filter((g) => !companyFilter || g.offers.some((o) => o.record?.companyName === companyFilter))
      .filter((g) => activeTab !== "followup" || g.offers.some((o) => isMissingInfo(o.record)))
      .filter((g) => !term || g.rollNo.toLowerCase().includes(term) || g.name.toLowerCase().includes(term));
  }, [groups, search, batchFilter, statusFilter, companyFilter, activeTab]);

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
            : `${groups.length} alumni (${rows.length} offer${rows.length === 1 ? "" : "s"})${missingCount > 0 ? ` — ${missingCount} missing offer letter / joining report` : ""}`
        }
        icon={Users2}
        gradient="from-slate-500 to-slate-700"
      />

      <div className="mb-4 flex gap-2 border-b border-slate-200">
        <button
          onClick={() => setActiveTab("all")}
          className={`border-b-2 px-3 py-2 text-sm font-medium ${
            activeTab === "all" ? "border-brand-600 text-brand-700" : "border-transparent text-slate-500 hover:text-slate-700"
          }`}
        >
          All Alumni ({groups.length})
        </button>
        <button
          onClick={() => setActiveTab("followup")}
          className={`border-b-2 px-3 py-2 text-sm font-medium ${
            activeTab === "followup" ? "border-brand-600 text-brand-700" : "border-transparent text-slate-500 hover:text-slate-700"
          }`}
        >
          Needs Follow-up ({followUpCount})
        </button>
      </div>

      {editingRecord && (
        <div ref={scrollIntoViewOnMount}>
          <Card className="mb-6">
            <h3 className="mb-4 text-base font-semibold text-slate-900">Update alumnus details</h3>
            <AlumniForm initial={editingRecord} onSubmit={handleSaveEdit} onCancel={() => setEditingId(null)} />
          </Card>
        </div>
      )}

      {addingOfferFor && (
        <div ref={scrollIntoViewOnMount}>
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
        </div>
      )}

      <Card className="mb-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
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
          {statusOptions.length > 1 && (
            <div>
              <label className={labelClass}>Placement status</label>
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as AlumniPlacementStatus | "")} className={inputClass}>
                <option value="">All statuses</option>
                {statusOptions.map((s) => (
                  <option key={s} value={s}>
                    {STATUS_LABEL[s]}
                  </option>
                ))}
              </select>
            </div>
          )}
          {companyOptions.length > 1 && (
            <div>
              <label className={labelClass}>Company</label>
              <select value={companyFilter} onChange={(e) => setCompanyFilter(e.target.value)} className={inputClass}>
                <option value="">All companies</option>
                {companyOptions.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </Card>

      {loading && <Skeleton className="h-40" />}

      {!loading && groups.length === 0 && <EmptyState icon={Users2} title="No alumni assigned to you yet" />}

      {!loading && groups.length > 0 && filteredGroups.length === 0 && (
        <EmptyState icon={Search} title={activeTab === "followup" ? "Nobody needs follow-up right now" : "No alumni match these filters"} />
      )}

      {!loading && filteredGroups.length > 0 && (
        <div className="space-y-3">
          {filteredGroups.map((group) => {
            const phone = group.offers.find((o) => o.record?.contactPhone)?.record?.contactPhone || group.student?.studentPhone;
            const email =
              group.offers.find((o) => o.record?.contactEmail)?.record?.contactEmail || group.student?.personalEmail || group.student?.email;
            const expanded = expandedRollNo === group.rollNo;
            return (
              <Card key={group.rollNo}>
                <button
                  type="button"
                  onClick={() => setExpandedRollNo((r) => (r === group.rollNo ? null : group.rollNo))}
                  className="flex w-full flex-wrap items-start justify-between gap-3 text-left"
                >
                  <div>
                    <p className="font-medium text-slate-900">
                      {group.rollNo} — {group.name}
                      {group.offers.length > 1 && <span className="ml-2 text-xs font-normal text-slate-400">({group.offers.length} offers)</span>}
                    </p>
                    <p className="text-sm text-slate-500">
                      {group.department} · Batch {group.batchYear}
                    </p>
                    {(phone || email) && (
                      <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-400">
                        <Phone className="h-3 w-3" />
                        {[phone, email].filter(Boolean).join(" · ")}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {group.offers.some((o) => isMissingInfo(o.record)) && <Badge variant="warning">Needs follow-up</Badge>}
                    {expanded ? <ChevronUp className="h-4 w-4 text-slate-400" /> : <ChevronDown className="h-4 w-4 text-slate-400" />}
                  </div>
                </button>

                {expanded && (
                <div className="mt-3 space-y-2 border-t border-slate-100 pt-3">
                  {group.offers.map((row) => (
                    <div key={row.key} className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 p-2.5">
                      <div>
                        {row.record ? (
                          <p className="text-sm text-slate-700">
                            {row.record.companyName}
                            {row.record.designation ? ` · ${row.record.designation}` : ""}
                            {row.record.ctc != null ? ` · ${row.record.ctc} LPA` : ""}
                          </p>
                        ) : (
                          <p className="text-sm text-slate-400">No alumni record yet</p>
                        )}
                        <div className="mt-1 flex flex-wrap items-center gap-3">
                          {row.record?.offerLetterUrl && (
                            <a href={row.record.offerLetterUrl} target="_blank" rel="noreferrer" className="text-xs font-medium text-brand-600 hover:underline">
                              Offer letter
                            </a>
                          )}
                          {row.record?.joiningReportUrl && (
                            <a href={row.record.joiningReportUrl} target="_blank" rel="noreferrer" className="text-xs font-medium text-brand-600 hover:underline">
                              Joining report
                            </a>
                          )}
                          {row.record?.companyIdCardUrl && (
                            <a href={row.record.companyIdCardUrl} target="_blank" rel="noreferrer" className="text-xs font-medium text-brand-600 hover:underline">
                              Company ID card
                            </a>
                          )}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {row.record ? (
                          <Badge variant={STATUS_BADGE[row.record.placementStatus]}>{STATUS_LABEL[row.record.placementStatus]}</Badge>
                        ) : (
                          <Badge variant="neutral">No record</Badge>
                        )}
                        {isMissingInfo(row.record) && <Badge variant="warning">Missing</Badge>}
                        {row.record && (
                          <button onClick={() => setEditingId(row.record!.alumniId)} className="text-xs font-medium text-brand-700 hover:underline">
                            Update
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
                )}

                {expanded && (
                <button
                  onClick={() => setAddingOfferFor(group.offers[0])}
                  className="mt-3 text-xs font-medium text-brand-700 hover:underline"
                >
                  {group.offers.some((o) => o.record) ? "+ Add another offer" : "+ Add alumni record"}
                </button>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
