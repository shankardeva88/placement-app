import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { AlertTriangle, Check, ChevronDown, ChevronUp, FileText, Pencil, Plus, Search, Trash2, Upload } from "lucide-react";
import { ref, onValue, get } from "firebase/database";
import { db } from "../../firebase/config";
import { DB_NODES } from "@placement-app/types";
import type { Department, Drive, JoiningReport, Offer, OfferStatus, Student } from "@placement-app/types";
import { useAuth } from "../../auth/AuthContext";
import { useStudentsDirectory } from "../../lib/studentsDirectoryLib";
import { useAllApplications } from "../../lib/applicantsLib";
import {
  useAllOffers,
  useAllJoiningReports,
  recordOffer,
  setJoiningReportStatus,
  updateOfferDetails,
  deleteOffer,
} from "../../lib/offersManagementLib";
import type { UpdateOfferInput } from "../../lib/offersManagementLib";
import { driveRoleSummary } from "../../lib/driveRolesLib";
import { useToast } from "../../components/ui/Toast";
import { Card } from "../../components/ui/Card";
import { Badge } from "../../components/ui/Badge";
import type { BadgeVariant } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { EmptyState } from "../../components/ui/EmptyState";
import { Skeleton } from "../../components/ui/Skeleton";
import { PageHeader } from "../../components/ui/PageHeader";

const inputClass =
  "w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500";
const labelClass = "mb-1 block text-sm font-medium text-slate-700";

const OFFER_STATUS_OPTIONS: OfferStatus[] = ["received", "verified", "accepted", "declined"];
const OFFER_STATUS_BADGE: Record<OfferStatus, BadgeVariant> = {
  received: "brand",
  verified: "brand",
  accepted: "success",
  declined: "danger",
};

function StudentSearchPicker({
  students,
  value,
  onChange,
}: {
  students: Student[];
  value: string;
  onChange: (uid: string) => void;
}) {
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return students;
    return students.filter((s) => s.rollNo.toLowerCase().includes(q) || s.name.toLowerCase().includes(q));
  }, [students, query]);

  const selected = students.find((s) => s.uid === value);

  return (
    <div>
      <input
        type="text"
        placeholder="Search by roll no or name"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
        className={inputClass}
      />
      <div className="mt-2 max-h-48 overflow-y-auto rounded-lg border border-slate-200">
        {filtered.length === 0 && <p className="p-2 text-sm text-slate-400">No students match.</p>}
        {filtered.map((s) => (
          <button
            type="button"
            key={s.studentId}
            onClick={() => onChange(s.uid)}
            className={`flex w-full items-center justify-between px-3 py-1.5 text-left text-sm hover:bg-slate-50 ${
              value === s.uid ? "bg-brand-50 font-medium text-brand-700" : "text-slate-700"
            }`}
          >
            <span className="flex items-center gap-1.5">
              <span className="font-medium">{s.rollNo}</span> — {s.name}
              {s.pgProgram && <Badge variant="neutral">PG</Badge>}
            </span>
            {value === s.uid && <Check className="h-3.5 w-3.5 text-brand-600" />}
          </button>
        ))}
      </div>
      {selected && (
        <p className="mt-1 text-xs text-slate-500">
          Selected: {selected.rollNo} — {selected.name}
          {selected.pgProgram ? ` (${selected.pgProgram})` : ""}
        </p>
      )}
    </div>
  );
}

function RecordOfferForm({ onDone }: { onDone: () => void }) {
  const { appUser } = useAuth();
  const { showToast } = useToast();
  const students = useStudentsDirectory(appUser);
  const applications = useAllApplications(appUser);
  const offers = useAllOffers(appUser);
  const [drives, setDrives] = useState<Drive[]>([]);
  const [batchFilter, setBatchFilter] = useState<number | "">("");
  const [studentUid, setStudentUid] = useState("");
  const [driveId, setDriveId] = useState("");
  const [ctc, setCtc] = useState(0);
  const [designation, setDesignation] = useState("");
  const [offerLetterUrl, setOfferLetterUrl] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    return onValue(ref(db, DB_NODES.drives), (snap) => {
      const val = snap.val() as Record<string, Drive> | null;
      setDrives(val ? Object.values(val) : []);
    });
  }, []);

  const batchYearOptions = useMemo(
    () => Array.from(new Set((students ?? []).map((s) => s.batchYear))).sort((a, b) => a - b),
    [students]
  );

  // Narrows the drive list to whichever ones could actually involve this
  // batch — a hand-picked drive counts if any of its picked students are in
  // that batch; an ordinary criteria-based drive counts if it's open to
  // every batch (empty batchYears, same "no restriction" convention as
  // isDriveVisibleToStudent) or explicitly includes this one.
  const drivesForBatch = useMemo(() => {
    if (!batchFilter) return drives;
    return drives.filter((d) => {
      if (d.selectedStudentIds && d.selectedStudentIds.length > 0) {
        return d.selectedStudentIds.some((uid) => students?.find((s) => s.uid === uid)?.batchYear === batchFilter);
      }
      const years = d.eligibility?.batchYears ?? [];
      return years.length === 0 || years.includes(batchFilter);
    });
  }, [drives, batchFilter, students]);

  // The actual point of this reshuffle: an offer only ever makes sense for
  // a student the drive's own process marked "selected" — searching the
  // whole roster to record an offer was easy to mis-click a student who
  // never even reached that stage. Scoped to the chosen batch too, once set.
  const selectedApplicants = useMemo(() => {
    if (!driveId || !applications || !students) return [];
    const selectedIds = new Set(
      applications.filter((a) => a.driveId === driveId && a.status === "selected").map((a) => a.studentId)
    );
    return students
      .filter((s) => selectedIds.has(s.uid) && (!batchFilter || s.batchYear === batchFilter))
      .sort((a, b) => a.rollNo.localeCompare(b.rollNo));
  }, [driveId, applications, students, batchFilter]);

  // A student picked here may already have an offer on record for this
  // drive (offerId is deterministic — studentUid_driveId) — prefill the
  // form from it instead of showing blanks the coordinator would overwrite.
  const existingOffer = useMemo(() => {
    if (!studentUid || !driveId || !offers) return null;
    return offers.find((o) => o.studentId === studentUid && o.driveId === driveId) ?? null;
  }, [studentUid, driveId, offers]);

  useEffect(() => {
    if (existingOffer) {
      setCtc(existingOffer.ctc);
      setDesignation(existingOffer.designation);
      setOfferLetterUrl(existingOffer.offerLetterUrl ?? "");
    } else {
      setCtc(0);
      setDesignation("");
      setOfferLetterUrl("");
    }
  }, [existingOffer]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!studentUid || !driveId) {
      setError("Pick a student and a drive.");
      return;
    }
    const selectedStudent = students?.find((s) => s.uid === studentUid);
    if (!selectedStudent) {
      setError("Selected student not found.");
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await recordOffer({ studentUid, department: selectedStudent.department, driveId, ctc, designation, offerLetterUrl });
      showToast("Offer recorded");
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not record offer");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label className={labelClass}>Batch (optional, narrows Drive below)</label>
          <select
            value={batchFilter}
            onChange={(e) => {
              const y = e.target.value ? Number(e.target.value) : "";
              setBatchFilter(y);
              setDriveId("");
              setStudentUid("");
            }}
            className={inputClass}
          >
            <option value="">All batches</option>
            {batchYearOptions.map((y) => (
              <option key={y} value={y}>
                Batch {y}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelClass}>Drive</label>
          <select
            required
            value={driveId}
            onChange={(e) => {
              setDriveId(e.target.value);
              setStudentUid("");
            }}
            className={inputClass}
          >
            <option value="">Select a drive</option>
            {drivesForBatch.map((d) => (
              <option key={d.driveId} value={d.driveId}>
                {d.companyName} — {driveRoleSummary(d)}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div>
        <label className={labelClass}>Student — selected for this drive</label>
        {!driveId ? (
          <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-400">Pick a drive above first.</p>
        ) : students === null || applications === null ? (
          <p className="text-sm text-slate-400">Loading…</p>
        ) : selectedApplicants.length === 0 ? (
          <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-400">
            No student is marked "selected" for this drive{batchFilter ? ` in batch ${batchFilter}` : ""} yet — update
            their application status on the drive's Applicants page first.
          </p>
        ) : (
          <StudentSearchPicker students={selectedApplicants} value={studentUid} onChange={setStudentUid} />
        )}
        {existingOffer && (
          <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-700">
            This student already has an offer recorded for this drive — the fields below are prefilled from it.
            Submitting will update that offer.
          </p>
        )}
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label className={labelClass}>Designation</label>
          <input type="text" required value={designation} onChange={(e) => setDesignation(e.target.value)} className={inputClass} />
        </div>
        <div>
          <label className={labelClass}>CTC (LPA)</label>
          <input type="number" step="0.01" min={0} required value={ctc} onChange={(e) => setCtc(Number(e.target.value))} className={inputClass} />
        </div>
      </div>
      <div>
        <label className={labelClass}>Offer letter link (optional)</label>
        <input type="url" value={offerLetterUrl} onChange={(e) => setOfferLetterUrl(e.target.value)} className={inputClass} />
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}

      <div className="flex gap-2">
        <Button type="submit" loading={submitting}>
          Record offer
        </Button>
        <Button type="button" variant="secondary" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

// Same shared-fields-once idea as the bulk internship recorder — a drive's
// "selected" list is often 50-60 students all getting the same role/package,
// not 60 separate single-offer entries. Pick the drive once, fill
// designation/CTC once, and apply to every roll number pasted below —
// matched against that drive's own "selected" applicants only (same
// safeguard RecordOfferForm already has above), so a mistyped roll can't
// grant an offer to someone who was never actually selected for this drive.
// Offer letter link is left optional here too — the whole point is a
// coordinator can record the offer immediately and let each student
// upload their own letter link later from their side.
function BulkRecordOfferForm({ onDone }: { onDone: () => void }) {
  const { appUser } = useAuth();
  const { showToast } = useToast();
  const students = useStudentsDirectory(appUser);
  const applications = useAllApplications(appUser);
  const [drives, setDrives] = useState<Drive[]>([]);
  const [batchFilter, setBatchFilter] = useState<number | "">("");
  const [driveId, setDriveId] = useState("");
  const [ctc, setCtc] = useState(0);
  const [designation, setDesignation] = useState("");
  const [offerLetterUrl, setOfferLetterUrl] = useState("");
  const [rollNoText, setRollNoText] = useState("");
  const [notFound, setNotFound] = useState<string[]>([]);
  const [selectedUids, setSelectedUids] = useState<Set<string>>(new Set());
  const [submitting, setSubmitting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressTotal, setProgressTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    return onValue(ref(db, DB_NODES.drives), (snap) => {
      const val = snap.val() as Record<string, Drive> | null;
      setDrives(val ? Object.values(val) : []);
    });
  }, []);

  const batchYearOptions = useMemo(
    () => Array.from(new Set((students ?? []).map((s) => s.batchYear))).sort((a, b) => a - b),
    [students]
  );

  const drivesForBatch = useMemo(() => {
    if (!batchFilter) return drives;
    return drives.filter((d) => {
      if (d.selectedStudentIds && d.selectedStudentIds.length > 0) {
        return d.selectedStudentIds.some((uid) => students?.find((s) => s.uid === uid)?.batchYear === batchFilter);
      }
      const years = d.eligibility?.batchYears ?? [];
      return years.length === 0 || years.includes(batchFilter);
    });
  }, [drives, batchFilter, students]);

  const selectedApplicants = useMemo(() => {
    if (!driveId || !applications || !students) return [];
    const selectedIds = new Set(
      applications.filter((a) => a.driveId === driveId && a.status === "selected").map((a) => a.studentId)
    );
    return students
      .filter((s) => selectedIds.has(s.uid) && (!batchFilter || s.batchYear === batchFilter))
      .sort((a, b) => a.rollNo.localeCompare(b.rollNo));
  }, [driveId, applications, students, batchFilter]);

  const allSelected = selectedApplicants.length > 0 && selectedApplicants.every((s) => selectedUids.has(s.uid));

  function toggleSelectAll() {
    setSelectedUids(allSelected ? new Set() : new Set(selectedApplicants.map((s) => s.uid)));
  }

  function toggleOne(uid: string) {
    setSelectedUids((prev) => {
      const next = new Set(prev);
      if (next.has(uid)) next.delete(uid);
      else next.add(uid);
      return next;
    });
  }

  // Pasted roll numbers merge into whatever's already checked, rather than
  // replacing it — same convention as the other roll-no imports in this app
  // (e.g. the Drive Applicants picker), so pasting a second batch (or using
  // this alongside the checkbox list) doesn't wipe out a prior selection.
  function handleFindStudents() {
    const rollNoToStudent = new Map(selectedApplicants.map((s) => [s.rollNo.trim().toLowerCase(), s]));
    const requested = rollNoText
      .split(/[\n,\t]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const missing: string[] = [];
    setSelectedUids((prev) => {
      const next = new Set(prev);
      for (const rollNo of requested) {
        const s = rollNoToStudent.get(rollNo.toLowerCase());
        if (s) next.add(s.uid);
        else missing.push(rollNo);
      }
      return next;
    });
    setNotFound(missing);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const batch = selectedApplicants.filter((s) => selectedUids.has(s.uid));
    if (!driveId || batch.length === 0) {
      setError("Pick a drive and select at least one student first.");
      return;
    }
    setError(null);
    setSubmitting(true);
    setProgress(0);
    setProgressTotal(batch.length);
    try {
      const CONCURRENCY = 20;
      let failed = 0;
      for (let i = 0; i < batch.length; i += CONCURRENCY) {
        const chunk = batch.slice(i, i + CONCURRENCY);
        const results = await Promise.allSettled(
          chunk.map((student) =>
            recordOffer({ studentUid: student.uid, department: student.department, driveId, ctc, designation, offerLetterUrl })
          )
        );
        failed += results.filter((r) => r.status === "rejected").length;
        setProgress((p) => p + chunk.length);
      }
      const recorded = batch.length - failed;
      showToast(failed > 0 ? `${recorded} recorded, ${failed} failed` : `${recorded} offer(s) recorded`);
      if (failed === 0) onDone();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label className={labelClass}>Batch (optional, narrows Drive below)</label>
          <select
            value={batchFilter}
            onChange={(e) => {
              const y = e.target.value ? Number(e.target.value) : "";
              setBatchFilter(y);
              setDriveId("");
              setSelectedUids(new Set());
              setNotFound([]);
            }}
            className={inputClass}
          >
            <option value="">All batches</option>
            {batchYearOptions.map((y) => (
              <option key={y} value={y}>
                Batch {y}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelClass}>Drive</label>
          <select
            required
            value={driveId}
            onChange={(e) => {
              setDriveId(e.target.value);
              setSelectedUids(new Set());
              setNotFound([]);
            }}
            className={inputClass}
          >
            <option value="">Select a drive</option>
            {drivesForBatch.map((d) => (
              <option key={d.driveId} value={d.driveId}>
                {d.companyName} — {driveRoleSummary(d)}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label className={labelClass}>Designation</label>
          <input type="text" required value={designation} onChange={(e) => setDesignation(e.target.value)} className={inputClass} />
        </div>
        <div>
          <label className={labelClass}>CTC (LPA)</label>
          <input type="number" step="0.01" min={0} required value={ctc} onChange={(e) => setCtc(Number(e.target.value))} className={inputClass} />
        </div>
      </div>
      <div>
        <label className={labelClass}>Offer letter link (optional — leave blank if students will upload their own later)</label>
        <input type="url" value={offerLetterUrl} onChange={(e) => setOfferLetterUrl(e.target.value)} className={inputClass} />
      </div>

      <div>
        <label className={labelClass}>Students selected for this drive</label>
        {!driveId ? (
          <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-400">Pick a drive above first.</p>
        ) : applications === null || students === null ? (
          <p className="text-sm text-slate-400">Loading…</p>
        ) : selectedApplicants.length === 0 ? (
          <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-400">
            No student is marked "selected" for this drive{batchFilter ? ` in batch ${batchFilter}` : ""} yet — update
            their application status on the drive's Applicants page first.
          </p>
        ) : (
          <>
            {/* The whole list is usually what you want — all 60 got the same
                role/package — so Select all is right next to the list, not
                buried; the roll-no paste below stays for picking a subset or
                double-checking against a company's own shortlist. */}
            <div className="mb-2 flex items-center justify-between">
              <button
                type="button"
                onClick={toggleSelectAll}
                className="text-xs font-medium text-brand-600 hover:text-brand-700"
              >
                {allSelected ? "Clear all" : `Select all ${selectedApplicants.length}`}
              </button>
              <span className="text-xs text-slate-500">{selectedUids.size} of {selectedApplicants.length} selected</span>
            </div>
            <div className="max-h-56 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-2">
              {selectedApplicants.map((s) => (
                <label key={s.uid} className="flex items-center gap-2 rounded px-1.5 py-1 text-sm hover:bg-slate-50">
                  <input type="checkbox" checked={selectedUids.has(s.uid)} onChange={() => toggleOne(s.uid)} />
                  <span className="font-medium text-slate-800">{s.rollNo}</span>
                  <span className="text-slate-500">{s.name}</span>
                  {s.pgProgram && <Badge variant="neutral">PG</Badge>}
                </label>
              ))}
            </div>

            <label className={`${labelClass} mt-3`}>Or paste roll numbers to add to the selection — one per line, or comma/tab separated</label>
            <textarea
              rows={3}
              value={rollNoText}
              onChange={(e) => setRollNoText(e.target.value)}
              placeholder={"24PA1A0501\n24PA1A0502\n24PA1A0503"}
              className="w-full rounded-lg border border-slate-300 p-2 font-mono text-xs focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
            />
            <Button type="button" variant="secondary" onClick={handleFindStudents} className="mt-2 !px-3 !py-1.5 text-xs">
              Add to selection
            </Button>
            {notFound.length > 0 && (
              <p className="mt-2 flex items-start gap-1.5 text-xs text-amber-700">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                Not found or not marked "selected" for this drive: {notFound.join(", ")}
              </p>
            )}
          </>
        )}
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}
      {progress > 0 && progress < progressTotal && (
        <p className="text-xs text-slate-500">
          {progress} of {progressTotal} done…
        </p>
      )}

      <div className="flex gap-2">
        <Button type="submit" loading={submitting} disabled={selectedUids.size === 0}>
          Record offer for {selectedUids.size} student(s)
        </Button>
        <Button type="button" variant="secondary" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

// Inline, not a reused RecordOfferForm — that form's student/drive pickers
// are identity fields baked into the deterministic offerId (studentUid_
// driveId) and can't change on an existing offer anyway; this only ever
// touches the three fields that legitimately can be corrected after the
// fact (a typo'd CTC, a fixed designation, a re-shared offer letter link).
function EditOfferForm({
  offer,
  onSave,
  onCancel,
}: {
  offer: Offer;
  onSave: (input: UpdateOfferInput) => Promise<void>;
  onCancel: () => void;
}) {
  const [designation, setDesignation] = useState(offer.designation);
  const [ctc, setCtc] = useState(offer.ctc);
  const [offerLetterUrl, setOfferLetterUrl] = useState(offer.offerLetterUrl ?? "");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await onSave({ designation, ctc, offerLetterUrl });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="mt-2 grid grid-cols-1 gap-3 rounded-lg bg-slate-50 p-3 sm:grid-cols-3">
      <div>
        <label className={labelClass}>Designation</label>
        <input type="text" required value={designation} onChange={(e) => setDesignation(e.target.value)} className={inputClass} />
      </div>
      <div>
        <label className={labelClass}>CTC (LPA)</label>
        <input
          type="number"
          step="0.01"
          min={0}
          required
          value={ctc}
          onChange={(e) => setCtc(Number(e.target.value))}
          className={inputClass}
        />
      </div>
      <div>
        <label className={labelClass}>Offer letter link</label>
        <input type="url" value={offerLetterUrl} onChange={(e) => setOfferLetterUrl(e.target.value)} className={inputClass} />
      </div>
      <div className="flex gap-2 sm:col-span-3">
        <Button type="submit" loading={submitting} className="!px-3 !py-1.5 text-xs">
          Save
        </Button>
        <Button type="button" variant="secondary" onClick={onCancel} className="!px-3 !py-1.5 text-xs">
          Cancel
        </Button>
      </div>
    </form>
  );
}

// A bulk-recorded drive (same role/package for everyone) means a mistake
// in the shared fields — e.g. a wrong designation typed once — hits every
// one of those offers at the same time, and fixing them back one by one
// through EditOfferForm would be exactly the repetitive task Bulk Record
// exists to avoid in the first place. Same shared-fields + checklist idea
// as BulkRecordOfferForm, but for updateOfferDetails on offers that
// already exist, scoped to one company's group.
function BulkEditOffersForm({
  offers,
  students,
  onDone,
}: {
  offers: Offer[];
  students: Record<string, Student | null>;
  onDone: () => void;
}) {
  const { showToast } = useToast();
  const [designation, setDesignation] = useState(offers[0]?.designation ?? "");
  const [ctc, setCtc] = useState(offers[0]?.ctc ?? 0);
  const [offerLetterUrl, setOfferLetterUrl] = useState(offers[0]?.offerLetterUrl ?? "");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set(offers.map((o) => o.offerId)));
  const [submitting, setSubmitting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressTotal, setProgressTotal] = useState(0);

  const allSelected = offers.length > 0 && offers.every((o) => selectedIds.has(o.offerId));

  function toggleSelectAll() {
    setSelectedIds(allSelected ? new Set() : new Set(offers.map((o) => o.offerId)));
  }

  function toggleOne(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const targets = offers.filter((o) => selectedIds.has(o.offerId));
    if (targets.length === 0) return;
    setSubmitting(true);
    setProgress(0);
    setProgressTotal(targets.length);
    try {
      const CONCURRENCY = 20;
      let failed = 0;
      for (let i = 0; i < targets.length; i += CONCURRENCY) {
        const chunk = targets.slice(i, i + CONCURRENCY);
        const results = await Promise.allSettled(chunk.map((o) => updateOfferDetails(o.offerId, { designation, ctc, offerLetterUrl })));
        failed += results.filter((r) => r.status === "rejected").length;
        setProgress((p) => p + chunk.length);
      }
      const updated = targets.length - failed;
      showToast(failed > 0 ? `${updated} updated, ${failed} failed` : `${updated} offer(s) updated`);
      if (failed === 0) onDone();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3 rounded-lg bg-slate-50 p-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div>
          <label className={labelClass}>Designation</label>
          <input type="text" required value={designation} onChange={(e) => setDesignation(e.target.value)} className={inputClass} />
        </div>
        <div>
          <label className={labelClass}>CTC (LPA)</label>
          <input
            type="number"
            step="0.01"
            min={0}
            required
            value={ctc}
            onChange={(e) => setCtc(Number(e.target.value))}
            className={inputClass}
          />
        </div>
        <div>
          <label className={labelClass}>Offer letter link</label>
          <input type="url" value={offerLetterUrl} onChange={(e) => setOfferLetterUrl(e.target.value)} className={inputClass} />
        </div>
      </div>

      <div>
        <div className="mb-1 flex items-center justify-between">
          <button type="button" onClick={toggleSelectAll} className="text-xs font-medium text-brand-600 hover:text-brand-700">
            {allSelected ? "Clear all" : `Select all ${offers.length}`}
          </button>
          <span className="text-xs text-slate-500">
            {selectedIds.size} of {offers.length} selected
          </span>
        </div>
        <div className="max-h-40 space-y-1 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2">
          {offers.map((o) => {
            const student = students[o.studentId];
            return (
              <label key={o.offerId} className="flex items-center gap-2 rounded px-1.5 py-1 text-sm hover:bg-slate-100">
                <input type="checkbox" checked={selectedIds.has(o.offerId)} onChange={() => toggleOne(o.offerId)} />
                <span className="font-medium text-slate-800">{student?.rollNo ?? o.studentId}</span>
                <span className="text-slate-500">{student?.name ?? ""}</span>
                {student?.pgProgram && <Badge variant="neutral">PG</Badge>}
              </label>
            );
          })}
        </div>
      </div>

      {progress > 0 && progress < progressTotal && (
        <p className="text-xs text-slate-500">
          {progress} of {progressTotal} done…
        </p>
      )}

      <div className="flex gap-2">
        <Button type="submit" loading={submitting} disabled={selectedIds.size === 0} className="!px-3 !py-1.5 text-xs">
          Update {selectedIds.size} offer(s)
        </Button>
        <Button type="button" variant="secondary" onClick={onDone} className="!px-3 !py-1.5 text-xs">
          Cancel
        </Button>
      </div>
    </form>
  );
}

// Company-first, click-to-expand — a flat list of every offer got unwieldy
// once a company had 5+ students on it; this groups by drive so the default
// view is "which companies", and the student-by-student detail (including
// joining proof) only renders once a coordinator actually opens one.
function CompanyOffersGroup({
  companyName,
  roleSummary,
  offers,
  students,
  joiningReports,
  expanded,
  onToggle,
  onVerifyJoining,
  onUpdateOffer,
  onDeleteOffer,
}: {
  companyName: string;
  roleSummary: string;
  offers: Offer[];
  students: Record<string, Student | null>;
  joiningReports: Record<string, JoiningReport>;
  expanded: boolean;
  onToggle: () => void;
  onVerifyJoining: (offerId: string) => void;
  onUpdateOffer: (offerId: string, input: UpdateOfferInput) => Promise<void>;
  onDeleteOffer: (offer: Offer) => void;
}) {
  const [editingOfferId, setEditingOfferId] = useState<string | null>(null);
  const [bulkEditing, setBulkEditing] = useState(false);
  const acceptedCount = offers.filter((o) => o.status === "accepted").length;

  return (
    <Card>
      <button type="button" onClick={onToggle} className="flex w-full items-start justify-between gap-4 text-left">
        <div>
          <h3 className="text-base font-semibold text-slate-900">{companyName}</h3>
          <p className="text-sm text-slate-500">{roleSummary}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Badge variant="brand">
            {offers.length} student{offers.length === 1 ? "" : "s"}
          </Badge>
          {acceptedCount > 0 && <Badge variant="success">{acceptedCount} accepted</Badge>}
          {expanded ? <ChevronUp className="h-4 w-4 text-slate-400" /> : <ChevronDown className="h-4 w-4 text-slate-400" />}
        </div>
      </button>

      {expanded && (
        <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
          {offers.length > 1 && (
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-slate-500">
                Everyone here usually got the same role/package — fix a shared mistake for all of them at once instead
                of one by one.
              </p>
              {!bulkEditing && (
                <button
                  type="button"
                  onClick={() => setBulkEditing(true)}
                  className="flex shrink-0 items-center gap-1 text-xs font-medium text-brand-700 hover:underline"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Bulk Edit
                </button>
              )}
            </div>
          )}
          {bulkEditing && <BulkEditOffersForm offers={offers} students={students} onDone={() => setBulkEditing(false)} />}
          {offers.map((o) => {
            const student = students[o.studentId];
            const report = joiningReports[o.offerId];
            const isEditing = editingOfferId === o.offerId;
            return (
              <div key={o.offerId} className="rounded-lg border border-slate-200 p-3">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="flex items-center gap-1.5 font-medium text-slate-900">
                      {student ? `${student.rollNo} — ${student.name}` : o.studentId}
                      {student?.pgProgram && <Badge variant="neutral">PG</Badge>}
                    </p>
                    {!isEditing && (
                      <p className="text-sm text-slate-500">
                        {o.designation} · {o.ctc} LPA
                      </p>
                    )}
                  </div>
                  <Badge variant={OFFER_STATUS_BADGE[o.status]}>{o.status}</Badge>
                </div>

                {isEditing ? (
                  <EditOfferForm
                    offer={o}
                    onCancel={() => setEditingOfferId(null)}
                    onSave={async (input) => {
                      await onUpdateOffer(o.offerId, input);
                      setEditingOfferId(null);
                    }}
                  />
                ) : (
                  <>
                    {o.offerLetterUrl && (
                      <a
                        href={o.offerLetterUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-2 inline-block text-sm font-medium text-brand-600 hover:underline"
                      >
                        View offer letter
                      </a>
                    )}
                    {report && (
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 text-sm">
                        <div className="flex flex-wrap items-center gap-2 text-slate-600">
                          <span>Joining: {new Date(report.joiningDate).toLocaleDateString()}</span>
                          <Badge variant={report.status === "verified" ? "success" : "warning"}>{report.status}</Badge>
                          <a
                            href={report.proofUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="font-medium text-brand-600 hover:underline"
                          >
                            View joining letter / ID card
                          </a>
                        </div>
                        {report.status === "submitted" && (
                          <Button variant="secondary" onClick={() => onVerifyJoining(o.offerId)}>
                            Verify joining
                          </Button>
                        )}
                      </div>
                    )}
                    <div className="mt-2 flex items-center gap-3">
                      <button
                        onClick={() => setEditingOfferId(o.offerId)}
                        className="flex items-center gap-1 text-xs font-medium text-brand-700 hover:underline"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit
                      </button>
                      <button
                        onClick={() => onDeleteOffer(o)}
                        className="flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete
                      </button>
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}


export default function StaffOffers() {
  const { appUser } = useAuth();
  const offers = useAllOffers(appUser);
  const joiningReports = useAllJoiningReports(appUser);
  const { showToast } = useToast();
  const [creating, setCreating] = useState<"none" | "single" | "bulk">("none");
  const [drives, setDrives] = useState<Record<string, Drive>>({});
  const [students, setStudents] = useState<Record<string, Student | null>>({});

  const [search, setSearch] = useState("");
  const [driveFilter, setDriveFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<OfferStatus | "">("");
  const [batchFilter, setBatchFilter] = useState<number | "">("");
  const [deptFilter, setDeptFilter] = useState<Department | "">("");
  const [viewMode, setViewMode] = useState<"company" | "student">("company");
  // Only one company group open at a time — each group used to track its
  // own expanded state, so opening a new one left every previously-opened
  // group still expanded on screen instead of collapsing it.
  const [expandedDriveId, setExpandedDriveId] = useState<string | null>(null);
  const [editingOfferId, setEditingOfferId] = useState<string | null>(null);

  useEffect(() => {
    return onValue(ref(db, DB_NODES.drives), (snap) => {
      setDrives((snap.val() as Record<string, Drive> | null) ?? {});
    });
  }, []);

  useEffect(() => {
    if (!offers) return;
    const uniqueUids = Array.from(new Set(offers.map((o) => o.studentId))).filter((uid) => !(uid in students));
    uniqueUids.forEach((uid) => {
      get(ref(db, `${DB_NODES.students}/${uid}`))
        .then((snap) => setStudents((prev) => ({ ...prev, [uid]: snap.exists() ? (snap.val() as Student) : null })))
        .catch(() => setStudents((prev) => ({ ...prev, [uid]: null })));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offers]);

  // Which drives actually have an offer recorded — narrower and more
  // useful than every drive ever created.
  const driveOptions = useMemo(() => {
    if (!offers) return [];
    const ids = Array.from(new Set(offers.map((o) => o.driveId)));
    return ids
      .map((id) => ({ id, name: drives[id]?.companyName ?? id }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [offers, drives]);

  // Batch years actually present among students an offer was recorded for
  // — built from loaded data, same as driveOptions above, rather than a
  // hardcoded year list.
  const batchYearOptions = useMemo(() => {
    const years = new Set<number>();
    for (const s of Object.values(students)) if (s) years.add(s.batchYear);
    return Array.from(years).sort((a, b) => a - b);
  }, [students]);

  // Same idea, for department — stays empty (and the dropdown below hides
  // itself) for a dept-scoped coordinator/HOD, since useAllOffers already
  // only ever hands them their own department's offers. Only an
  // institution-wide login (admin/dean/cpo/principal) actually sees more
  // than one value here.
  const deptOptions = useMemo(() => {
    const depts = new Set<Department>();
    for (const s of Object.values(students)) if (s) depts.add(s.department);
    return Array.from(depts).sort((a, b) => a.localeCompare(b));
  }, [students]);

  const filteredOffers = useMemo(() => {
    if (!offers) return null;
    const term = search.trim().toLowerCase();
    return offers
      .filter((o) => !driveFilter || o.driveId === driveFilter)
      .filter((o) => !statusFilter || o.status === statusFilter)
      .filter((o) => !batchFilter || students[o.studentId]?.batchYear === batchFilter)
      .filter((o) => !deptFilter || students[o.studentId]?.department === deptFilter)
      .filter((o) => {
        if (!term) return true;
        const student = students[o.studentId];
        return !!student && (student.rollNo.toLowerCase().includes(term) || student.name.toLowerCase().includes(term));
      })
      .sort((a, b) => (students[a.studentId]?.rollNo ?? "").localeCompare(students[b.studentId]?.rollNo ?? ""));
  }, [offers, driveFilter, statusFilter, batchFilter, deptFilter, search, students]);

  const groupedByDrive = useMemo(() => {
    if (!filteredOffers) return null;
    const map = new Map<string, Offer[]>();
    for (const o of filteredOffers) {
      if (!map.has(o.driveId)) map.set(o.driveId, []);
      map.get(o.driveId)!.push(o);
    }
    return Array.from(map.entries())
      .map(([driveId, offersForDrive]) => ({
        driveId,
        offers: offersForDrive.sort((a, b) => (students[a.studentId]?.rollNo ?? "").localeCompare(students[b.studentId]?.rollNo ?? "")),
      }))
      .sort((a, b) => (drives[a.driveId]?.companyName ?? a.driveId).localeCompare(drives[b.driveId]?.companyName ?? b.driveId));
  }, [filteredOffers, drives, students]);

  // Searches the unfiltered list, not filteredOffers — editing shouldn't
  // stop working just because a filter change happened to exclude this
  // offer while the edit card was still open.
  const editingOffer = editingOfferId ? offers?.find((o) => o.offerId === editingOfferId) ?? null : null;

  async function handleVerifyJoining(offerId: string) {
    await setJoiningReportStatus(offerId, "verified");
    showToast("Joining report verified");
  }

  async function handleUpdateOffer(offerId: string, input: UpdateOfferInput) {
    try {
      await updateOfferDetails(offerId, input);
      showToast("Offer updated");
      setEditingOfferId(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not update offer");
    }
  }

  async function handleDeleteOffer(offer: Offer) {
    const hasReport = !!joiningReports[offer.offerId];
    const student = students[offer.studentId];
    const label = student ? `${student.rollNo} — ${student.name}` : offer.studentId;
    const message = hasReport
      ? `Delete ${label}'s offer? This also deletes their joining report — this can't be undone.`
      : `Delete ${label}'s offer? This can't be undone.`;
    if (!window.confirm(message)) return;
    try {
      await deleteOffer(offer.offerId, offer.department, hasReport);
      showToast("Offer deleted");
      if (editingOfferId === offer.offerId) setEditingOfferId(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not delete offer");
    }
  }

  return (
    <div>
      <PageHeader
        title="Offers"
        subtitle={
          offers
            ? `${
                filteredOffers && filteredOffers.length !== offers.length
                  ? `${filteredOffers.length} of ${offers.length} offer(s)`
                  : `${offers.length} offer(s) recorded`
              } — record offers and verify joining reports.`
            : "Record offers and verify joining reports."
        }
        icon={FileText}
        gradient="from-emerald-500 to-teal-600"
        action={
          creating === "none" && (
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setCreating("bulk")}>
                <Upload className="h-4 w-4" />
                Bulk Record
              </Button>
              <Button onClick={() => setCreating("single")}>
                <Plus className="h-4 w-4" />
                Record Offer
              </Button>
            </div>
          )
        }
      />

      {creating === "single" && (
        <Card className="mb-6">
          <h3 className="mb-4 text-base font-semibold text-slate-900">Record offer</h3>
          <RecordOfferForm onDone={() => setCreating("none")} />
        </Card>
      )}

      {creating === "bulk" && (
        <Card className="mb-6">
          <h3 className="mb-1 text-base font-semibold text-slate-900">Bulk record offer</h3>
          <p className="mb-4 text-sm text-slate-500">
            Same designation/CTC/offer letter applied to every student whose roll number you paste in — for when a
            drive selected a whole batch of students for the same role and package.
          </p>
          <BulkRecordOfferForm onDone={() => setCreating("none")} />
        </Card>
      )}

      {editingOffer && (
        <Card className="mb-6">
          <h3 className="mb-1 text-base font-semibold text-slate-900">
            Edit offer — {students[editingOffer.studentId]?.rollNo ?? editingOffer.studentId} —{" "}
            {students[editingOffer.studentId]?.name ?? ""}
          </h3>
          <p className="mb-4 text-sm text-slate-500">{drives[editingOffer.driveId]?.companyName ?? editingOffer.driveId}</p>
          <EditOfferForm offer={editingOffer} onCancel={() => setEditingOfferId(null)} onSave={(input) => handleUpdateOffer(editingOffer.offerId, input)} />
        </Card>
      )}

      {offers !== null && offers.length > 0 && (
        <div className="mb-4 flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              placeholder="Search by roll number or name"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className={`${inputClass} pl-9`}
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
          {deptOptions.length > 1 && (
            <select
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value as Department | "")}
              className={`${inputClass} sm:w-40`}
            >
              <option value="">All departments</option>
              {deptOptions.map((d) => (
                <option key={d} value={d}>
                  {d}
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

      {offers === null && <Skeleton className="h-24" />}
      {offers !== null && offers.length === 0 && <EmptyState icon={FileText} title="No offers recorded yet" />}
      {filteredOffers !== null && offers !== null && offers.length > 0 && filteredOffers.length === 0 && (
        <EmptyState icon={Search} title="No offers match your filters" />
      )}

      {viewMode === "company" ? (
        <div className="space-y-4">
          {groupedByDrive?.map((g) => (
            <CompanyOffersGroup
              key={g.driveId}
              companyName={drives[g.driveId]?.companyName ?? g.driveId}
              roleSummary={drives[g.driveId] ? driveRoleSummary(drives[g.driveId]) : ""}
              offers={g.offers}
              students={students}
              joiningReports={joiningReports}
              expanded={expandedDriveId === g.driveId}
              onToggle={() => setExpandedDriveId((id) => (id === g.driveId ? null : g.driveId))}
              onVerifyJoining={handleVerifyJoining}
              onUpdateOffer={handleUpdateOffer}
              onDeleteOffer={handleDeleteOffer}
            />
          ))}
        </div>
      ) : filteredOffers && filteredOffers.length > 0 ? (
        // Editing opens the card above (same pattern as Alumni's Full list)
        // rather than turning a row into a multi-field form — keeps the
        // table itself plain data, one line per offer.
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                  <th className="py-2 pr-4">Roll No</th>
                  <th className="py-2 pr-4">Name</th>
                  <th className="py-2 pr-4">Dept</th>
                  <th className="py-2 pr-4">Batch</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2 pr-4">Role</th>
                  <th className="py-2 pr-4">Company / Details</th>
                  <th className="py-2 pr-4"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredOffers?.map((o) => {
                  const student = students[o.studentId];
                  const report = joiningReports[o.offerId];
                  return (
                    <tr key={o.offerId}>
                      <td className="py-2 pr-4 font-medium text-slate-800">{student?.rollNo ?? o.studentId}</td>
                      <td className="py-2 pr-4 text-slate-600">{student?.name ?? "—"}</td>
                      <td className="py-2 pr-4 text-slate-600">{(student && (student.pgProgram ?? student.department)) ?? "—"}</td>
                      <td className="py-2 pr-4 text-slate-600">{student?.batchYear ?? "—"}</td>
                      <td className="py-2 pr-4">
                        <Badge variant={OFFER_STATUS_BADGE[o.status]}>{o.status}</Badge>
                      </td>
                      <td className="py-2 pr-4 text-slate-600">{o.designation}</td>
                      <td className="py-2 pr-4 text-slate-600">
                        <div>
                          {drives[o.driveId]?.companyName ?? o.driveId} · {o.ctc} LPA
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs">
                          {o.offerLetterUrl && (
                            <a href={o.offerLetterUrl} target="_blank" rel="noreferrer" className="font-medium text-brand-600 hover:underline">
                              Offer letter
                            </a>
                          )}
                          {report && (
                            <>
                              <Badge variant={report.status === "verified" ? "success" : "warning"}>Joining: {report.status}</Badge>
                              <a href={report.proofUrl} target="_blank" rel="noreferrer" className="font-medium text-brand-600 hover:underline">
                                Proof
                              </a>
                              {report.status === "submitted" && (
                                <button
                                  onClick={() => handleVerifyJoining(o.offerId)}
                                  className="font-medium text-brand-700 hover:underline"
                                >
                                  Verify
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                      <td className="py-2 pr-4">
                        <div className="flex items-center gap-2">
                          <button onClick={() => setEditingOfferId(o.offerId)} className="text-xs font-medium text-brand-700 hover:underline">
                            Edit
                          </button>
                          <button onClick={() => handleDeleteOffer(o)} className="text-slate-400 hover:text-red-600" aria-label="Delete">
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}
    </div>
  );
}
