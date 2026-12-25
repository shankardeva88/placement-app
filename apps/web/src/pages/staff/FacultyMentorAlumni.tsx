import { useMemo, useState } from "react";
import { Phone, Search, Users2 } from "lucide-react";
import type { AlumniRecord, Student } from "@placement-app/types";
import { useAuth } from "../../auth/AuthContext";
import { useStudentsDirectory } from "../../lib/studentsDirectoryLib";
import { useMyMentees } from "../../lib/menteeFollowUpLib";
import { useAllAlumni, updateAlumniRecord } from "../../lib/alumniLib";
import type { AlumniInput } from "../../lib/alumniLib";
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

/** A "placed" alumnus with no offer letter or joining report on file yet is
 * exactly the gap this page exists to close — the alumnus has no login to
 * fill that in themselves, so until their mentor calls them and records it,
 * the record just stays incomplete. */
function isMissingInfo(record: AlumniRecord | null): boolean {
  if (!record) return true;
  return record.placementStatus === "placed" && (!record.offerLetterUrl || !record.joiningReportUrl);
}

/** Mentor-scoped view of their own mentees who've since graduated
 * (Student.isAlumni) — unlike the other read-only mentor pages (Drives/
 * Internships/Training/Offers), this one IS write-capable (see
 * database.rules.json's alumni write rule): alumni can't log back in to
 * update their own record, so when one lands an offer or finishes joining
 * after graduating, nobody updates it unless their mentor calls them and
 * fills it in by hand. Create/Delete/Bulk-import/Graduate-a-batch stay
 * coordinator-tier, same split as Alumni.tsx's own GRADUATE_ROLES — only
 * "update an existing record" is exposed here. Matched to AlumniRecord by
 * rollNo (AlumniRecord has no studentId — see its doc comment in
 * packages/types), same join Alumni.tsx itself uses for its duplicate-rollNo
 * handling. */
export default function FacultyMentorAlumni() {
  const { appUser, firebaseUser } = useAuth();
  const mentees = useMyMentees(appUser, firebaseUser?.uid);
  const students = useStudentsDirectory(appUser);
  const alumni = useAllAlumni();
  const { showToast } = useToast();

  const [search, setSearch] = useState("");
  const [batchFilter, setBatchFilter] = useState<number | "">("");
  const [missingOnly, setMissingOnly] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const studentsByUid = useMemo(() => Object.fromEntries((students ?? []).map((s) => [s.uid, s])), [students]);

  const alumniMenteeStudents = useMemo(() => {
    if (!mentees) return [];
    return mentees.map((m) => studentsByUid[m.studentId]).filter((s): s is Student => !!s && !!s.isAlumni);
  }, [mentees, studentsByUid]);

  // Most-recently-updated record per roll number — same dedup rule Alumni.tsx
  // uses, for the same reason (multi-offer data entry sometimes produces more
  // than one row per person).
  const alumniByRollNo = useMemo(() => {
    const map = new Map<string, AlumniRecord>();
    for (const a of alumni ?? []) {
      const existing = map.get(a.rollNo);
      if (!existing || a.updatedAt > existing.updatedAt) map.set(a.rollNo, a);
    }
    return map;
  }, [alumni]);

  const rows = useMemo(
    () =>
      alumniMenteeStudents
        .map((student) => ({ student, record: alumniByRollNo.get(student.rollNo) ?? null }))
        .sort((a, b) => a.student.rollNo.localeCompare(b.student.rollNo)),
    [alumniMenteeStudents, alumniByRollNo]
  );

  const batchYears = useMemo(
    () => Array.from(new Set(alumniMenteeStudents.map((s) => s.batchYear))).sort((a, b) => b - a),
    [alumniMenteeStudents]
  );

  const missingCount = useMemo(() => rows.filter((r) => isMissingInfo(r.record)).length, [rows]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return rows
      .filter((r) => !batchFilter || r.student.batchYear === batchFilter)
      .filter((r) => !missingOnly || isMissingInfo(r.record))
      .filter((r) => !term || r.student.rollNo.toLowerCase().includes(term) || r.student.name.toLowerCase().includes(term));
  }, [rows, search, batchFilter, missingOnly]);

  const loading = mentees === null || students === null || alumni === null;

  async function handleSaveEdit(input: AlumniInput) {
    if (!editingId) return;
    await updateAlumniRecord(editingId, input);
    showToast("Alumnus updated");
    setEditingId(null);
  }

  const editingRecord = editingId ? alumni?.find((a) => a.alumniId === editingId) : undefined;

  return (
    <div>
      <PageHeader
        title="Alumni"
        subtitle={
          loading
            ? undefined
            : `${filtered.length} of ${rows.length} graduated mentee(s)${missingCount > 0 ? ` — ${missingCount} missing offer letter / joining report` : ""}`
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

      {!loading && rows.length === 0 && <EmptyState icon={Users2} title="None of your mentees have graduated yet" />}

      {!loading && rows.length > 0 && filtered.length === 0 && <EmptyState icon={Search} title="No mentees match these filters" />}

      {!loading && filtered.length > 0 && (
        <div className="space-y-3">
          {filtered.map(({ student, record }) => (
            <Card key={student.uid}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-medium text-slate-900">
                    {student.rollNo} — {student.name}
                  </p>
                  <p className="text-sm text-slate-500">
                    {student.department} · Batch {student.batchYear}
                  </p>
                  {record && (record.companyName || record.designation || record.ctc != null) && (
                    <p className="text-sm text-slate-500">
                      {record.companyName}
                      {record.designation ? ` · ${record.designation}` : ""}
                      {record.ctc != null ? ` · ${record.ctc} LPA` : ""}
                    </p>
                  )}
                  {(student.studentPhone || student.personalEmail || student.email) && (
                    <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-400">
                      <Phone className="h-3 w-3" />
                      {[student.studentPhone, student.personalEmail || student.email].filter(Boolean).join(" · ")}
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  {record ? (
                    <Badge variant={STATUS_BADGE[record.placementStatus]}>{STATUS_LABEL[record.placementStatus]}</Badge>
                  ) : (
                    <Badge variant="neutral">No alumni record</Badge>
                  )}
                  {isMissingInfo(record) && <Badge variant="warning">Missing details</Badge>}
                </div>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-3">
                {record?.offerLetterUrl && (
                  <a href={record.offerLetterUrl} target="_blank" rel="noreferrer" className="text-xs font-medium text-brand-600 hover:underline">
                    View offer letter
                  </a>
                )}
                {record?.joiningReportUrl && (
                  <a href={record.joiningReportUrl} target="_blank" rel="noreferrer" className="text-xs font-medium text-brand-600 hover:underline">
                    View joining report
                  </a>
                )}
                {record ? (
                  <button onClick={() => setEditingId(record.alumniId)} className="text-xs font-medium text-brand-700 hover:underline">
                    Update details
                  </button>
                ) : (
                  <span className="text-xs text-slate-400">No alumni record yet — ask your coordinator to add one.</span>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
