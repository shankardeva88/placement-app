import { useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import { ChevronDown, ChevronUp, Download, GraduationCap, Plus, Search, Trash2, Upload, UserCheck, Users2 } from "lucide-react";
import type { AlumniPlacementStatus, AlumniRecord, Department, Offer, Student } from "@placement-app/types";
import { useAuth } from "../../auth/AuthContext";
import {
  useAllAlumni,
  createAlumniRecord,
  updateAlumniRecord,
  deleteAlumniRecord,
  bulkImportAlumni,
  parseAlumniCsv,
  ALUMNI_CSV_HEADERS,
  bulkAssignMentors,
  parseMentorAssignmentCsv,
  MENTOR_ASSIGNMENT_CSV_HEADERS,
} from "../../lib/alumniLib";
import type { AlumniInput, ParsedAlumniRow, ParsedMentorAssignmentRow } from "../../lib/alumniLib";
import { useStudentsDirectory } from "../../lib/studentsDirectoryLib";
import { useAllOffers } from "../../lib/offersManagementLib";
import { useDrivesById, buildGraduateBatchCandidates, graduateBatch, PLACEMENT_STATUS_MAP } from "../../lib/graduateBatchLib";
import { useMentorDirectory } from "../../lib/drivePrepLib";
import type { AppUser } from "@placement-app/types";
import { downloadCsv } from "../../lib/csv";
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

// Edit opens a form near the top of the page, but "Edit" itself is clicked
// from inside a company group or the full list further down — without
// this, the form renders off-screen above the scroll position and it looks
// like nothing happened until you scroll up to find it by hand.
function scrollIntoViewOnMount(node: HTMLDivElement | null) {
  if (node) node.scrollIntoView({ behavior: "smooth", block: "start" });
}
const labelClass = "mb-1 block text-sm font-medium text-slate-700";

// Same definition as FacultyMentorAlumni.tsx's isMissingInfo — a placed
// alumnus with no offer letter or no joining report on file yet is the one
// a coordinator still needs to follow up on; unplaced/entrepreneur/higher
// studies records have no such proof to chase, so they're never "missing".
function isMissingInfo(record: AlumniRecord): boolean {
  return record.placementStatus === "placed" && (!record.offerLetterUrl || !record.joiningReportUrl);
}

const DEPARTMENTS: Department[] = ["CSE", "ECE", "EEE", "MECH", "CIVIL", "IT", "AI&ML", "AI&DS", "CS&BS", "OTHER"];
const STATUSES: AlumniPlacementStatus[] = ["placed", "unplaced", "entrepreneur", "higher_studies"];

// Exported for FacultyMentorAlumni.tsx, which reuses this badge/label map and
// the form below rather than duplicating them.
export const STATUS_BADGE: Record<AlumniPlacementStatus, BadgeVariant> = {
  placed: "success",
  unplaced: "neutral",
  entrepreneur: "brand",
  higher_studies: "warning",
};

export const STATUS_LABEL: Record<AlumniPlacementStatus, string> = {
  placed: "Placed",
  unplaced: "Unplaced",
  entrepreneur: "Entrepreneur",
  higher_studies: "Higher Studies",
};

const emptyForm: AlumniInput = {
  rollNo: "",
  name: "",
  department: "CSE",
  batchYear: new Date().getFullYear() - 1,
  placementStatus: "placed",
};

// Exported so FacultyMentorAlumni.tsx's "update details" action (the one
// write a mentor gets on this node — see database.rules.json) reuses the
// exact same fields/validation instead of a second copy drifting out of
// sync.
export function AlumniForm({
  initial,
  seed,
  mentors,
  onSubmit,
  onCancel,
}: {
  initial?: AlumniRecord;
  // Prefills a brand-new (initial is undefined) form without marking it as
  // editing an existing record — e.g. FacultyMentorAlumni.tsx's "add
  // another offer" for a person who already has one AlumniRecord: same
  // roll/name/department/batch, blank company/offer fields for the new one.
  seed?: Partial<AlumniInput>;
  // Only mentors in the record's own department make sense to assign — see
  // the filter below. Optional: omitted entirely on pages that don't have a
  // mentor directory loaded.
  mentors?: AppUser[] | null;
  onSubmit: (input: AlumniInput) => Promise<void>;
  onCancel: () => void;
}) {
  const [form, setForm] = useState<AlumniInput>(
    initial
      ? {
          rollNo: initial.rollNo,
          name: initial.name,
          department: initial.department,
          batchYear: initial.batchYear,
          cgpa: initial.cgpa,
          placementStatus: initial.placementStatus,
          companyName: initial.companyName,
          designation: initial.designation,
          ctc: initial.ctc,
          offerLetterUrl: initial.offerLetterUrl,
          joiningReportUrl: initial.joiningReportUrl,
          companyIdCardUrl: initial.companyIdCardUrl,
          higherStudiesDetails: initial.higherStudiesDetails,
          contactPhone: initial.contactPhone,
          contactEmail: initial.contactEmail,
          notes: initial.notes,
          assignedMentorId: initial.assignedMentorId,
        }
      : { ...emptyForm, ...seed }
  );
  const [submitting, setSubmitting] = useState(false);

  const mentorOptions = useMemo(
    () => (mentors ?? []).filter((m) => "department" in m && m.department === form.department),
    [mentors, form.department]
  );

  function set<K extends keyof AlumniInput>(key: K, value: AlumniInput[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await onSubmit(form);
    } finally {
      setSubmitting(false);
    }
  }

  const isPlaced = form.placementStatus === "placed";
  const isHigherStudies = form.placementStatus === "higher_studies";

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
        <div>
          <label className={labelClass}>Roll No</label>
          <input type="text" required value={form.rollNo} onChange={(e) => set("rollNo", e.target.value)} className={inputClass} />
        </div>
        <div>
          <label className={labelClass}>Name</label>
          <input type="text" required value={form.name} onChange={(e) => set("name", e.target.value)} className={inputClass} />
        </div>
        <div>
          <label className={labelClass}>Department</label>
          <select value={form.department} onChange={(e) => set("department", e.target.value as Department)} className={inputClass}>
            {DEPARTMENTS.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelClass}>Batch year</label>
          <input type="number" required value={form.batchYear} onChange={(e) => set("batchYear", Number(e.target.value))} className={inputClass} />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label className={labelClass}>CGPA (optional)</label>
          <input
            type="number"
            step="0.01"
            value={form.cgpa ?? ""}
            onChange={(e) => set("cgpa", e.target.value ? Number(e.target.value) : undefined)}
            className={inputClass}
          />
        </div>
        <div>
          <label className={labelClass}>Placement status</label>
          <select value={form.placementStatus} onChange={(e) => set("placementStatus", e.target.value as AlumniPlacementStatus)} className={inputClass}>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </div>
      </div>

      {isPlaced && (
        <div className="grid grid-cols-1 gap-4 rounded-lg bg-slate-50 p-3 sm:grid-cols-3">
          <div>
            <label className={labelClass}>Company</label>
            <input type="text" value={form.companyName ?? ""} onChange={(e) => set("companyName", e.target.value)} className={inputClass} />
          </div>
          <div>
            <label className={labelClass}>Designation</label>
            <input type="text" value={form.designation ?? ""} onChange={(e) => set("designation", e.target.value)} className={inputClass} />
          </div>
          <div>
            <label className={labelClass}>CTC (LPA)</label>
            <input
              type="number"
              step="0.01"
              value={form.ctc ?? ""}
              onChange={(e) => set("ctc", e.target.value ? Number(e.target.value) : undefined)}
              className={inputClass}
            />
          </div>
          <div className="sm:col-span-3 sm:grid sm:grid-cols-3 sm:gap-4">
            <div>
              <label className={labelClass}>Offer letter link</label>
              <input
                type="url"
                placeholder="https://drive.google.com/..."
                value={form.offerLetterUrl ?? ""}
                onChange={(e) => set("offerLetterUrl", e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Joining report link</label>
              <input
                type="url"
                placeholder="https://drive.google.com/..."
                value={form.joiningReportUrl ?? ""}
                onChange={(e) => set("joiningReportUrl", e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Company ID card link</label>
              <input
                type="url"
                placeholder="https://drive.google.com/..."
                value={form.companyIdCardUrl ?? ""}
                onChange={(e) => set("companyIdCardUrl", e.target.value)}
                className={inputClass}
              />
            </div>
          </div>
          <div className="sm:col-span-3 flex items-center justify-between gap-3 rounded-lg border border-dashed border-slate-300 bg-white px-3 py-2">
            <p className="text-xs text-slate-500">
              Every mentor uploads the files they collect from mentees (offer letters, joining proof, ID cards) into
              this one shared folder — open it to grab the file, then paste its share link above.
            </p>
            <a
              href="https://drive.google.com/drive/folders/1MP8fSsyO3XZATX6idshlhHhJHo1Mrnfh?usp=drive_link"
              target="_blank"
              rel="noreferrer"
              className="shrink-0 text-xs font-medium text-brand-700 hover:underline"
            >
              Open shared mentee files folder
            </a>
          </div>
        </div>
      )}

      {isHigherStudies && (
        <div className="rounded-lg bg-slate-50 p-3">
          <label className={labelClass}>Higher studies details</label>
          <input
            type="text"
            placeholder="e.g. MS Computer Science, Arizona State University"
            value={form.higherStudiesDetails ?? ""}
            onChange={(e) => set("higherStudiesDetails", e.target.value)}
            className={inputClass}
          />
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label className={labelClass}>Contact phone (optional)</label>
          <input type="tel" value={form.contactPhone ?? ""} onChange={(e) => set("contactPhone", e.target.value)} className={inputClass} />
        </div>
        <div>
          <label className={labelClass}>Contact email (optional)</label>
          <input type="email" value={form.contactEmail ?? ""} onChange={(e) => set("contactEmail", e.target.value)} className={inputClass} />
        </div>
      </div>

      <div>
        <label className={labelClass}>Notes (optional)</label>
        <input type="text" value={form.notes ?? ""} onChange={(e) => set("notes", e.target.value)} className={inputClass} />
      </div>

      {mentors !== undefined && (
        <div>
          <label className={labelClass}>Assigned mentor (optional)</label>
          <select
            value={form.assignedMentorId ?? ""}
            onChange={(e) => set("assignedMentorId", e.target.value || undefined)}
            className={inputClass}
          >
            <option value="">Not assigned</option>
            {mentorOptions.map((m) => (
              <option key={m.uid} value={m.uid}>
                {m.name}
              </option>
            ))}
          </select>
          <p className="mt-1 text-xs text-slate-500">
            Lets that mentor see and update this record from their own login — mainly for alumni with no live Student
            record to link a mentor through (e.g. a batch bulk-imported straight into Alumni).
          </p>
        </div>
      )}

      <div className="flex gap-2">
        <Button type="submit" loading={submitting}>
          {initial ? "Save changes" : "Add alumnus"}
        </Button>
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function BulkImport({ onDone }: { onDone: () => void }) {
  const { firebaseUser } = useAuth();
  const { showToast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [parsed, setParsed] = useState<ParsedAlumniRow[] | null>(null);
  const [importing, setImporting] = useState(false);

  function handleDownloadTemplate() {
    downloadCsv(
      "alumni-import-template.csv",
      ALUMNI_CSV_HEADERS,
      [["20A91A0501", "Jane Doe", "CSE", "2022", "8.2", "placed", "Acme Corp", "SDE-1", "6.5", "", "", "", "9999999999", "jane@example.com", ""]]
    );
  }

  function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setParsed(parseAlumniCsv(String(reader.result)));
    reader.readAsText(file);
  }

  async function handleImport() {
    if (!parsed || !firebaseUser) return;
    const validInputs = parsed.filter((r) => r.input).map((r) => r.input as NonNullable<ParsedAlumniRow["input"]>);
    if (validInputs.length === 0) return;
    setImporting(true);
    try {
      const count = await bulkImportAlumni(validInputs, firebaseUser.uid);
      showToast(`Imported ${count} alumni record(s)`);
      setParsed(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      onDone();
    } finally {
      setImporting(false);
    }
  }

  const validCount = parsed?.filter((r) => r.input).length ?? 0;
  const errorRows = parsed?.filter((r) => r.errors.length > 0) ?? [];

  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-500">
        For adding a whole past batch at once. Download the template, fill it in a spreadsheet, then upload it here.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={handleDownloadTemplate}>
          <Download className="h-4 w-4" />
          Download template
        </Button>
        <Button variant="secondary" onClick={() => fileInputRef.current?.click()}>
          <Upload className="h-4 w-4" />
          Upload CSV
        </Button>
        <input ref={fileInputRef} type="file" accept=".csv" onChange={handleFile} className="hidden" />
      </div>

      {parsed && (
        <div className="rounded-lg bg-slate-50 p-3 text-sm">
          <p className="font-medium text-slate-700">
            {validCount} row(s) ready to import{errorRows.length > 0 ? `, ${errorRows.length} row(s) with errors (skipped)` : ""}
          </p>
          {errorRows.length > 0 && (
            <ul className="mt-2 max-h-32 list-inside list-disc overflow-y-auto text-xs text-red-600">
              {errorRows.map((r) => (
                <li key={r.row}>
                  Row {r.row}: {r.errors.join("; ")}
                </li>
              ))}
            </ul>
          )}
          {validCount > 0 && (
            <Button className="mt-3" onClick={handleImport} loading={importing}>
              Import {validCount} record(s)
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

interface ResolvedAssignment {
  row: number;
  rollNo: string;
  mentorName: string;
  alumniId: string;
  assignedMentorId: string;
}

interface AssignmentError {
  row: number;
  message: string;
}

/** For a spreadsheet of "RollNo, MentorName" — the shape a coordinator is
 * likely to already have (mentor rosters tracked by name, not uid) — rather
 * than clicking Edit on every alumnus one at a time. RollNo resolves to the
 * same most-recently-updated record per roll number Alumni.tsx already uses
 * elsewhere (dedupedByRollNo/alumniByRollNo); MentorName is matched
 * case-insensitively against that record's own department's mentors only,
 * so two different-department mentors who happen to share a name can't be
 * confused for each other. */
function BulkAssignMentors({ alumni, mentors, onDone }: { alumni: AlumniRecord[]; mentors: AppUser[] | null; onDone: () => void }) {
  const { showToast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [parsed, setParsed] = useState<ParsedMentorAssignmentRow[] | null>(null);
  const [assigning, setAssigning] = useState(false);

  const canonicalByRollNo = useMemo(() => {
    const map = new Map<string, AlumniRecord>();
    for (const a of alumni) {
      const existing = map.get(a.rollNo.trim().toUpperCase());
      if (!existing || a.updatedAt > existing.updatedAt) map.set(a.rollNo.trim().toUpperCase(), a);
    }
    return map;
  }, [alumni]);

  const { resolved, errors } = useMemo(() => {
    const resolved: ResolvedAssignment[] = [];
    const errors: AssignmentError[] = [];
    for (const row of parsed ?? []) {
      if (row.errors.length > 0) {
        errors.push({ row: row.row, message: row.errors.join("; ") });
        continue;
      }
      const record = canonicalByRollNo.get(row.rollNo.trim().toUpperCase());
      if (!record) {
        errors.push({ row: row.row, message: `Roll No "${row.rollNo}" not found in Alumni` });
        continue;
      }
      const candidates = (mentors ?? []).filter(
        (m) => "department" in m && m.department === record.department && m.name.trim().toLowerCase() === row.mentorName.trim().toLowerCase()
      );
      if (candidates.length === 0) {
        errors.push({ row: row.row, message: `Mentor "${row.mentorName}" not found in ${record.department}` });
        continue;
      }
      if (candidates.length > 1) {
        errors.push({ row: row.row, message: `Mentor name "${row.mentorName}" matches more than one mentor in ${record.department}` });
        continue;
      }
      resolved.push({ row: row.row, rollNo: row.rollNo, mentorName: row.mentorName, alumniId: record.alumniId, assignedMentorId: candidates[0].uid });
    }
    return { resolved, errors };
  }, [parsed, canonicalByRollNo, mentors]);

  function handleDownloadTemplate() {
    downloadCsv("alumni-mentor-assignment-template.csv", MENTOR_ASSIGNMENT_CSV_HEADERS, [["20A91A0501", "Dr. Jane Doe"]]);
  }

  function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setParsed(parseMentorAssignmentCsv(String(reader.result)));
    reader.readAsText(file);
  }

  async function handleAssign() {
    if (resolved.length === 0) return;
    setAssigning(true);
    try {
      const count = await bulkAssignMentors(resolved.map((r) => ({ alumniId: r.alumniId, assignedMentorId: r.assignedMentorId })));
      showToast(`Assigned mentor for ${count} alumnus/alumni`);
      setParsed(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      onDone();
    } finally {
      setAssigning(false);
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-500">
        For alumni with no live Student record (a batch bulk-imported straight into Alumni) — there's no mentor to
        find through mentorMapping, so assign one here from a spreadsheet of roll numbers and mentor names. Matches
        each row's mentor name against that alumnus's department.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={handleDownloadTemplate}>
          <Download className="h-4 w-4" />
          Download template
        </Button>
        <Button variant="secondary" onClick={() => fileInputRef.current?.click()}>
          <Upload className="h-4 w-4" />
          Upload CSV
        </Button>
        <input ref={fileInputRef} type="file" accept=".csv" onChange={handleFile} className="hidden" />
      </div>

      {parsed && (
        <div className="rounded-lg bg-slate-50 p-3 text-sm">
          <p className="font-medium text-slate-700">
            {resolved.length} row(s) ready to assign{errors.length > 0 ? `, ${errors.length} row(s) with errors (skipped)` : ""}
          </p>
          {errors.length > 0 && (
            <ul className="mt-2 max-h-32 list-inside list-disc overflow-y-auto text-xs text-red-600">
              {errors.map((e) => (
                <li key={e.row}>
                  Row {e.row}: {e.message}
                </li>
              ))}
            </ul>
          )}
          {resolved.length > 0 && (
            <Button className="mt-3" onClick={handleAssign} loading={assigning}>
              Assign {resolved.length} mentor(s)
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

// Matches the `alumni` node's write rule exactly (coordinator/hod/dean/cpo/
// admin — not principal, not faculty_mentor) so this section never offers an
// action the backend would then deny.
const GRADUATE_ROLES = ["coordinator", "hod", "dean", "cpo", "admin"];
const DEPT_LOCKED_ROLES = new Set(["coordinator", "hod"]);

function GraduateBatchSection({ onDone }: { onDone: () => void }) {
  const { appUser, firebaseUser } = useAuth();
  const { showToast } = useToast();
  const students = useStudentsDirectory(appUser);
  const offers = useAllOffers(appUser);
  const drivesById = useDrivesById();

  const isDeptLocked = !!appUser && DEPT_LOCKED_ROLES.has(appUser.role);
  const ownDepartment = appUser && "department" in appUser ? appUser.department : undefined;

  const [department, setDepartment] = useState<Department | "">(isDeptLocked ? (ownDepartment as Department) : "");
  const [batchYear, setBatchYear] = useState<number | "">("");
  const [confirming, setConfirming] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const activeYears = useMemo(() => {
    if (!students || !department) return [];
    return Array.from(
      new Set(students.filter((s) => s.department === department && !s.isAlumni).map((s) => s.batchYear))
    ).sort((a, b) => a - b);
  }, [students, department]);

  const candidates = useMemo(() => {
    if (!students || !department || !batchYear) return [];
    return buildGraduateBatchCandidates(students, department, batchYear, offers ?? [], drivesById ?? {});
  }, [students, department, batchYear, offers, drivesById]);

  async function handleConfirm() {
    if (!firebaseUser || candidates.length === 0) return;
    setSubmitting(true);
    try {
      const count = await graduateBatch(candidates, firebaseUser.uid);
      showToast(`Moved ${count} student(s) to Alumni`);
      setBatchYear("");
      setConfirming(false);
      onDone();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-500">
        Archive a completed batch: each student gets an Alumni record (prefilled from their profile and, if placed,
        their accepted offer), and they stop showing up in active student lists, mentor assignment, and training
        rosters. Their history (attendance, mentoring, evaluations) stays intact — this only sets them aside as
        graduated, it doesn't delete anything.
      </p>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label className={labelClass}>Department</label>
          {isDeptLocked ? (
            <p className="rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-700">{ownDepartment}</p>
          ) : (
            <select
              value={department}
              onChange={(e) => {
                setDepartment(e.target.value as Department | "");
                setBatchYear("");
              }}
              className={inputClass}
            >
              <option value="">Select department</option>
              {DEPARTMENTS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          )}
        </div>
        <div>
          <label className={labelClass}>Batch year (graduating)</label>
          <select
            value={batchYear}
            onChange={(e) => setBatchYear(e.target.value ? Number(e.target.value) : "")}
            className={inputClass}
            disabled={!department}
          >
            <option value="">Select batch year</option>
            {activeYears.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>
      </div>

      {department && batchYear && (
        <div className="rounded-lg border border-slate-200">
          {candidates.length === 0 ? (
            <p className="p-3 text-sm text-slate-500">
              No active (non-alumni) students found for {department} · {batchYear}.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                    <th className="py-2 pl-3 pr-4">Roll No</th>
                    <th className="py-2 pr-4">Name</th>
                    <th className="py-2 pr-4">CGPA</th>
                    <th className="py-2 pr-4">Outcome</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {candidates.map((c) => (
                    <tr key={c.student.uid}>
                      <td className="py-2 pl-3 pr-4 font-medium text-slate-800">{c.student.rollNo}</td>
                      <td className="py-2 pr-4 text-slate-600">{c.student.name}</td>
                      <td className="py-2 pr-4 text-slate-600">{c.student.cgpa}</td>
                      <td className="py-2 pr-4 text-slate-600">
                        {c.offer ? `${c.drive?.companyName ?? "Placed"} · ${c.offer.ctc} LPA` : STATUS_LABEL[PLACEMENT_STATUS_MAP[c.student.placementStatus]]}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {candidates.length > 0 && !confirming && (
        <Button variant="danger" onClick={() => setConfirming(true)}>
          <GraduationCap className="h-4 w-4" />
          Graduate {candidates.length} student(s)
        </Button>
      )}

      {confirming && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3">
          <p className="text-sm text-red-800">
            Move all {candidates.length} students in {department} · {batchYear} to Alumni? They'll stop appearing in
            active student lists, mentor assignment, and training rosters. This can't be undone from here.
          </p>
          <div className="mt-2 flex gap-2">
            <Button variant="danger" onClick={handleConfirm} loading={submitting}>
              Confirm — graduate batch
            </Button>
            <Button variant="secondary" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}

      <Button variant="secondary" onClick={onDone}>
        Close
      </Button>
    </div>
  );
}

function AlumniGroup({
  title,
  records,
  mentorNameById,
  mentorIdByRollNo,
  expanded,
  onToggle,
  onEdit,
  onDelete,
  onAddOffer,
}: {
  title: string;
  records: AlumniRecord[];
  mentorNameById: Record<string, string>;
  mentorIdByRollNo: Map<string, string>;
  expanded: boolean;
  onToggle: () => void;
  onEdit: (alumniId: string) => void;
  onDelete: (alumniId: string) => void;
  onAddOffer: (record: AlumniRecord) => void;
}) {
  const placedCount = records.filter((a) => a.placementStatus === "placed").length;
  const missingCount = records.filter(isMissingInfo).length;

  return (
    <Card>
      <button type="button" onClick={onToggle} className="flex w-full items-start justify-between gap-4 text-left">
        <h3 className="text-base font-semibold text-slate-900">{title}</h3>
        <div className="flex shrink-0 items-center gap-2">
          <Badge variant="brand">
            {records.length} alumnus{records.length === 1 ? "" : "es"}
          </Badge>
          {placedCount > 0 && placedCount !== records.length && <Badge variant="success">{placedCount} placed</Badge>}
          {missingCount > 0 && <Badge variant="warning">{missingCount} need follow-up</Badge>}
          {expanded ? <ChevronUp className="h-4 w-4 text-slate-400" /> : <ChevronDown className="h-4 w-4 text-slate-400" />}
        </div>
      </button>

      {expanded && (
        <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
          {records.map((a) => (
            <div key={a.alumniId} className="rounded-lg border border-slate-200 p-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-medium text-slate-900">
                    {a.rollNo} — {a.name}
                  </p>
                  <p className="text-sm text-slate-500">
                    {a.department} · Batch {a.batchYear}
                    {a.cgpa != null && ` · CGPA ${a.cgpa}`}
                  </p>
                  {a.placementStatus === "placed" && (a.designation || a.ctc != null) && (
                    <p className="text-sm text-slate-500">
                      {a.designation}
                      {a.designation && a.ctc != null ? " · " : ""}
                      {a.ctc != null ? `${a.ctc} LPA` : ""}
                    </p>
                  )}
                  {a.placementStatus === "higher_studies" && a.higherStudiesDetails && (
                    <p className="text-sm text-slate-500">{a.higherStudiesDetails}</p>
                  )}
                  {(a.placementStatus === "unplaced" || a.placementStatus === "entrepreneur") && a.notes && (
                    <p className="text-sm text-slate-500">{a.notes}</p>
                  )}
                  {(a.contactPhone || a.contactEmail) && (
                    <p className="mt-0.5 text-xs text-slate-400">{[a.contactPhone, a.contactEmail].filter(Boolean).join(" · ")}</p>
                  )}
                  {mentorIdByRollNo.get(a.rollNo) && (
                    <p className="mt-0.5 text-xs text-slate-400">Mentor: {mentorNameById[mentorIdByRollNo.get(a.rollNo)!] ?? "—"}</p>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Badge variant={STATUS_BADGE[a.placementStatus]}>{STATUS_LABEL[a.placementStatus]}</Badge>
                  {isMissingInfo(a) && <Badge variant="warning">Missing</Badge>}
                </div>
              </div>
              <div className="mt-2 flex items-center gap-3">
                {a.offerLetterUrl && (
                  <a
                    href={a.offerLetterUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs font-medium text-brand-600 hover:underline"
                  >
                    View offer letter
                  </a>
                )}
                {a.joiningReportUrl && (
                  <a
                    href={a.joiningReportUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs font-medium text-brand-600 hover:underline"
                  >
                    View joining report
                  </a>
                )}
                {a.companyIdCardUrl && (
                  <a
                    href={a.companyIdCardUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs font-medium text-brand-600 hover:underline"
                  >
                    View company ID card
                  </a>
                )}
                <button onClick={() => onEdit(a.alumniId)} className="text-xs font-medium text-brand-700 hover:underline">
                  Edit
                </button>
                <button onClick={() => onAddOffer(a)} className="text-xs font-medium text-brand-700 hover:underline">
                  Add another offer
                </button>
                <button
                  onClick={() => onDelete(a.alumniId)}
                  className="flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-red-600"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

export default function Alumni() {
  const { firebaseUser, appUser } = useAuth();
  const { showToast } = useToast();
  const alumni = useAllAlumni();
  const mentors = useMentorDirectory(appUser);
  const mentorNameById = useMemo(() => Object.fromEntries((mentors ?? []).map((m) => [m.uid, m.name])), [mentors]);
  const students = useStudentsDirectory(appUser);
  const offers = useAllOffers(appUser);
  const drivesById = useDrivesById();
  const [mode, setMode] = useState<"none" | "add" | "import" | "graduate" | "assign-mentors">("none");
  const [editingId, setEditingId] = useState<string | null>(null);
  // Reuses whichever record the "Add another offer" button was clicked
  // on just for its rollNo/name/department/batchYear — same approach as
  // FacultyMentorAlumni.tsx's addingOfferFor, just seeded from a full
  // AlumniRecord here instead of a synthetic row.
  const [addingOfferFor, setAddingOfferFor] = useState<AlumniRecord | null>(null);
  const canGraduate = !!appUser && GRADUATE_ROLES.includes(appUser.role);

  const [search, setSearch] = useState("");
  const [deptFilter, setDeptFilter] = useState<Department | "">("");
  const [yearFilter, setYearFilter] = useState<number | "">("");
  const [statusFilter, setStatusFilter] = useState<AlumniPlacementStatus | "">("");
  const [companyFilter, setCompanyFilter] = useState("");
  const [duplicatesOnly, setDuplicatesOnly] = useState(false);
  const [followUpOnly, setFollowUpOnly] = useState(false);
  const [viewMode, setViewMode] = useState<"grouped" | "list" | "mentor">("grouped");
  const [unassignedOnly, setUnassignedOnly] = useState(false);
  // Only one company group open at a time — each group used to track its
  // own expanded state, so opening a new one left every previously-opened
  // group still expanded on screen instead of collapsing it.
  const [expandedGroupKey, setExpandedGroupKey] = useState<string | null>(null);

  const filtered = useMemo(() => {
    if (!alumni) return null;
    const term = search.trim().toLowerCase();
    return alumni
      .filter((a) => !deptFilter || a.department === deptFilter)
      .filter((a) => !yearFilter || a.batchYear === yearFilter)
      .filter((a) => !statusFilter || a.placementStatus === statusFilter)
      .filter((a) => !companyFilter || a.companyName === companyFilter)
      .filter((a) => !term || a.rollNo.toLowerCase().includes(term) || a.name.toLowerCase().includes(term))
      .sort((a, b) => b.batchYear - a.batchYear || a.rollNo.localeCompare(b.rollNo));
  }, [alumni, deptFilter, yearFilter, statusFilter, companyFilter, search]);

  const years = useMemo(
    () => Array.from(new Set((alumni ?? []).map((a) => a.batchYear))).sort((a, b) => b - a),
    [alumni]
  );

  // Same idea as Offers' driveOptions — only companies that actually have an
  // alumnus recorded against them, not a hardcoded list, since companyName
  // here is free text rather than a driveId lookup.
  const companyOptions = useMemo(
    () => Array.from(new Set((alumni ?? []).map((a) => a.companyName).filter((c): c is string => !!c))).sort((a, b) => a.localeCompare(b)),
    [alumni]
  );

  // AlumniRecord has no uid — rollNo is the only real identity a person has
  // here. Manual entry / bulk import for someone with multiple offers has
  // sometimes produced one row per offer/company instead of one row per
  // person, which silently inflated "placed" (and total) since the stats
  // below used to just count rows. Deduped to one record per rollNo — the
  // most recently updated one, on the assumption that's the accurate/final
  // outcome — so the summary always reflects unique people regardless of
  // how many rows exist underneath. duplicateRollNos (below) surfaces the
  // underlying data problem itself, not just papering over it in the stats.
  const dedupedByRollNo = useMemo(() => {
    if (!filtered) return null;
    const byRollNo = new Map<string, AlumniRecord>();
    for (const a of filtered) {
      const existing = byRollNo.get(a.rollNo);
      if (!existing || a.updatedAt > existing.updatedAt) byRollNo.set(a.rollNo, a);
    }
    return Array.from(byRollNo.values());
  }, [filtered]);

  const duplicateRollNos = useMemo(() => {
    if (!filtered) return [];
    const counts = new Map<string, number>();
    for (const a of filtered) counts.set(a.rollNo, (counts.get(a.rollNo) ?? 0) + 1);
    return Array.from(counts.entries())
      .filter(([, count]) => count > 1)
      .sort((a, b) => b[1] - a[1]);
  }, [filtered]);
  const duplicateRollNoSet = useMemo(() => new Set(duplicateRollNos.map(([rollNo]) => rollNo)), [duplicateRollNos]);

  const stats = useMemo(() => {
    if (!dedupedByRollNo) return null;
    return {
      total: dedupedByRollNo.length,
      placed: dedupedByRollNo.filter((a) => a.placementStatus === "placed").length,
      unplaced: dedupedByRollNo.filter((a) => a.placementStatus === "unplaced").length,
      entrepreneur: dedupedByRollNo.filter((a) => a.placementStatus === "entrepreneur").length,
      higherStudies: dedupedByRollNo.filter((a) => a.placementStatus === "higher_studies").length,
    };
  }, [dedupedByRollNo]);

  // Deliberately NOT deduped like `stats` above — "placed" there is unique
  // people, but this is meant to answer "how many offers total, across
  // every company" (the sum of every company group's size below), so
  // someone with offers at two different companies rightly counts twice
  // here even though they're one person in `stats.placed`.
  const totalOffers = useMemo(() => {
    if (!filtered) return null;
    return filtered.filter((a) => a.placementStatus === "placed" && a.companyName?.trim()).length;
  }, [filtered]);

  // How many placed alumni still have no offer letter and/or no joining
  // report on file — the thing a coordinator actually needs to chase down,
  // as opposed to `stats`/`totalOffers` above which are just headcounts.
  // Always computed off every filtered record regardless of the
  // followUpOnly toggle below, so the count in the subtitle stays the true
  // total even while the toggle is narrowing what's on screen.
  const followUpStats = useMemo(() => {
    if (!filtered) return null;
    const missing = filtered.filter(isMissingInfo);
    return { offers: missing.length, people: new Set(missing.map((a) => a.rollNo)).size };
  }, [filtered]);

  // Company-wise, click-to-expand — same pattern as the staff Offers page:
  // a flat table got hard to scan once a batch had 100+ alumni spread across
  // many companies, and "how many did company X place" meant scrolling and
  // counting. Placed alumni group under their actual company name; the
  // three outcomes with no company (unplaced/entrepreneur/higher studies),
  // plus placed-but-no-company-recorded, get their own fixed buckets so
  // nobody silently disappears from the list.
  const NO_COMPANY_BUCKET = "Placed (company not recorded)";
  const STATUS_BUCKET_ORDER = ["Unplaced", "Entrepreneur", "Higher Studies", NO_COMPANY_BUCKET];

  function groupKeyFor(a: AlumniRecord): string {
    if (a.placementStatus === "placed") return a.companyName?.trim() || NO_COMPANY_BUCKET;
    return STATUS_LABEL[a.placementStatus];
  }

  const grouped = useMemo(() => {
    if (!filtered) return null;
    const source = (duplicatesOnly ? filtered.filter((a) => duplicateRollNoSet.has(a.rollNo)) : filtered).filter(
      (a) => !followUpOnly || isMissingInfo(a)
    );
    const map = new Map<string, AlumniRecord[]>();
    for (const a of source) {
      const key = groupKeyFor(a);
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(a);
    }
    return Array.from(map.entries())
      .map(([key, records]) => ({ key, records: records.sort((r1, r2) => r1.rollNo.localeCompare(r2.rollNo)) }))
      .sort((a, b) => {
        const aIsBucket = STATUS_BUCKET_ORDER.includes(a.key);
        const bIsBucket = STATUS_BUCKET_ORDER.includes(b.key);
        if (aIsBucket !== bIsBucket) return aIsBucket ? 1 : -1; // real companies before the fixed buckets
        if (aIsBucket && bIsBucket) return STATUS_BUCKET_ORDER.indexOf(a.key) - STATUS_BUCKET_ORDER.indexOf(b.key);
        return a.key.localeCompare(b.key);
      });
  }, [filtered, duplicatesOnly, duplicateRollNoSet, followUpOnly]);

  // All records per rollNo (unfiltered by the search/dept/etc filters above,
  // since "Add another offer" needs to know about every existing offer for
  // this person regardless of what's currently on screen) — used below to
  // exclude companies that already have a record when suggesting offers.
  const alumniRecordsByRollNo = useMemo(() => {
    const map = new Map<string, AlumniRecord[]>();
    for (const a of alumni ?? []) {
      if (!map.has(a.rollNo)) map.set(a.rollNo, []);
      map.get(a.rollNo)!.push(a);
    }
    return map;
  }, [alumni]);

  // A mentor is usually assigned on just one of a multi-offer person's
  // records (whichever one the coordinator picked up first), but it should
  // read as "this person has a mentor" everywhere, not just on that one
  // record/company — otherwise the same mentee shows a mentor under one
  // company and "—" under another in the Company-wise view below.
  const mentorIdByRollNo = useMemo(() => {
    const map = new Map<string, string>();
    for (const [rollNo, records] of alumniRecordsByRollNo) {
      const found = records.find((r) => r.assignedMentorId)?.assignedMentorId;
      if (found) map.set(rollNo, found);
    }
    return map;
  }, [alumniRecordsByRollNo]);

  const studentsByRollNo = useMemo(() => {
    const map = new Map<string, Student>();
    for (const s of students ?? []) map.set(s.rollNo, s);
    return map;
  }, [students]);

  const offersByStudentUid = useMemo(() => {
    const map = new Map<string, Offer[]>();
    for (const o of offers ?? []) {
      if (!map.has(o.studentId)) map.set(o.studentId, []);
      map.get(o.studentId)!.push(o);
    }
    return map;
  }, [offers]);

  // Same idea as FacultyMentorAlumni.tsx's candidateOffersFor — an offer the
  // student already has on file (from before they graduated) is almost
  // always the "second offer" being added here, so suggest it instead of
  // making the coordinator retype company/designation/CTC/offer letter by
  // hand. Excludes companies that already have an Alumni record for this
  // roll number.
  const candidateOffersFor = useMemo(() => {
    if (!addingOfferFor) return [];
    const student = studentsByRollNo.get(addingOfferFor.rollNo);
    if (!student) return [];
    const existingCompanies = new Set(
      (alumniRecordsByRollNo.get(addingOfferFor.rollNo) ?? []).map((a) => (a.companyName ?? "").trim().toLowerCase()).filter(Boolean)
    );
    return (offersByStudentUid.get(student.uid) ?? []).filter((o) => {
      const companyName = drivesById?.[o.driveId]?.companyName ?? "";
      return !existingCompanies.has(companyName.trim().toLowerCase());
    });
  }, [addingOfferFor, studentsByRollNo, alumniRecordsByRollNo, offersByStudentUid, drivesById]);

  async function handleAdd(input: AlumniInput) {
    if (!firebaseUser) return;
    await createAlumniRecord(input, firebaseUser.uid);
    showToast("Alumnus added");
    setMode("none");
  }

  async function handleEdit(input: AlumniInput) {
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
        department: addingOfferFor.department,
        batchYear: addingOfferFor.batchYear,
        placementStatus: "placed",
        companyName: drivesById?.[offer.driveId]?.companyName,
        designation: offer.designation,
        ctc: offer.ctc,
        offerLetterUrl: offer.offerLetterUrl,
        assignedMentorId: addingOfferFor.assignedMentorId,
      },
      firebaseUser.uid
    );
    showToast("Offer added");
    setAddingOfferFor(null);
  }

  async function handleDelete(alumniId: string) {
    await deleteAlumniRecord(alumniId);
    showToast("Record removed");
  }

  function handleDownload() {
    if (!filtered) return;
    downloadCsv(
      "alumni-report.csv",
      ALUMNI_CSV_HEADERS,
      filtered.map((a) => [
        a.rollNo,
        a.name,
        a.department,
        a.batchYear,
        a.cgpa ?? "",
        a.placementStatus,
        a.companyName ?? "",
        a.designation ?? "",
        a.ctc ?? "",
        a.offerLetterUrl ?? "",
        a.joiningReportUrl ?? "",
        a.companyIdCardUrl ?? "",
        a.higherStudiesDetails ?? "",
        a.contactPhone ?? "",
        a.contactEmail ?? "",
        a.notes ?? "",
      ])
    );
  }

  // One row per person instead of one row per record — the flip side of the
  // duplicate-rollNo situation the callout above flags: someone entered as
  // multiple rows (one per offer) because they genuinely had multiple offers
  // is exactly what this consolidates, rather than treating every duplicate
  // as just a data problem to clean up. Name/department/batch come from
  // whichever of their rows was updated most recently, same "most recent
  // wins" rule as the stats/dedupedByRollNo above; the offer count and
  // company list only ever count "placed" rows with a company on them.
  // Shared by the CSV download and the on-screen "Full list" view below —
  // same shape as the Full list section on the Alumni Report.
  const fullListRows = useMemo(() => {
    if (!filtered) return null;
    const source = duplicatesOnly ? filtered.filter((a) => duplicateRollNoSet.has(a.rollNo)) : filtered;
    const byRollNo = new Map<string, AlumniRecord[]>();
    for (const a of source) {
      if (!byRollNo.has(a.rollNo)) byRollNo.set(a.rollNo, []);
      byRollNo.get(a.rollNo)!.push(a);
    }
    return Array.from(byRollNo.entries())
      .map(([rollNo, records]) => {
        const canonical = records.reduce((best, r) => (r.updatedAt > best.updatedAt ? r : best), records[0]);
        const offers = records.filter((r) => r.placementStatus === "placed" && r.companyName);
        // A person can have several records (one per offer) and only some
        // of them have a mentor assigned — any one of them having it means
        // the person has a mentor, so don't only look at the canonical row.
        const assignedMentorId = records.find((r) => r.assignedMentorId)?.assignedMentorId;
        const contactPhone = records.find((r) => r.contactPhone)?.contactPhone;
        const contactEmail = records.find((r) => r.contactEmail)?.contactEmail;
        const needsFollowUp = records.some(isMissingInfo);
        return {
          rollNo,
          alumniId: canonical.alumniId,
          name: canonical.name,
          department: canonical.department,
          batchYear: canonical.batchYear,
          placementStatus: canonical.placementStatus,
          higherStudiesDetails: canonical.higherStudiesDetails,
          notes: canonical.notes,
          offerCount: offers.length,
          companiesLabel: offers.map((o) => `${o.companyName}${o.ctc != null ? ` (${o.ctc} LPA)` : ""}`).join("; "),
          assignedMentorId,
          contactPhone,
          contactEmail,
          needsFollowUp,
        };
      })
      .filter((r) => !followUpOnly || r.needsFollowUp)
      .sort((a, b) => b.batchYear - a.batchYear || a.rollNo.localeCompare(b.rollNo));
  }, [filtered, duplicatesOnly, duplicateRollNoSet, followUpOnly]);

  function handleDownloadOffersSummary() {
    if (!fullListRows) return;
    const rows = fullListRows.slice().sort((a, b) => b.offerCount - a.offerCount || a.rollNo.localeCompare(b.rollNo));
    downloadCsv(
      "alumni-offers-summary.csv",
      ["Roll No", "Name", "No. of Offers", "Companies (Package)"],
      rows.map((r) => [r.rollNo, r.name, r.offerCount, r.companiesLabel])
    );
  }

  // One row per person, same source as fullListRows above, just filtered to
  // "who's assigned to which mentor" instead of placement/offer details —
  // for a coordinator checking mentor coverage rather than placement status.
  const mentorListRows = useMemo(() => {
    if (!fullListRows) return null;
    return unassignedOnly ? fullListRows.filter((r) => !r.assignedMentorId) : fullListRows;
  }, [fullListRows, unassignedOnly]);

  function handleDownloadMentorList() {
    if (!mentorListRows) return;
    downloadCsv(
      "alumni-mentor-list.csv",
      ["Roll No", "Name", "Department", "Batch", "Mentor", "Phone", "Email"],
      mentorListRows.map((r) => [
        r.rollNo,
        r.name,
        r.department,
        r.batchYear,
        r.assignedMentorId ? mentorNameById[r.assignedMentorId] ?? "" : "",
        r.contactPhone ?? "",
        r.contactEmail ?? "",
      ])
    );
  }

  const editingRecord = editingId ? alumni?.find((a) => a.alumniId === editingId) : undefined;

  return (
    <div>
      <PageHeader
        title="Alumni"
        subtitle={
          stats
            ? `${stats.total} alumni · ${stats.placed} unique placed · ${stats.entrepreneur} entrepreneur · ${stats.higherStudies} higher studies · ${totalOffers ?? 0} total offers${
                followUpStats && followUpStats.offers > 0
                  ? ` — ${followUpStats.offers} offer${followUpStats.offers === 1 ? "" : "s"} missing letter/report (${followUpStats.people} ${followUpStats.people === 1 ? "person" : "people"})`
                  : ""
              }`
            : undefined
        }
        icon={Users2}
        gradient="from-slate-500 to-slate-700"
        action={
          mode === "none" && (
            <div className="flex flex-wrap gap-2">
              {canGraduate && (
                <Button variant="secondary" onClick={() => setMode("graduate")}>
                  <GraduationCap className="h-4 w-4" />
                  Graduate a Batch
                </Button>
              )}
              <Button variant="secondary" onClick={() => setMode("import")}>
                <Upload className="h-4 w-4" />
                Bulk Import
              </Button>
              <Button variant="secondary" onClick={() => setMode("assign-mentors")}>
                <UserCheck className="h-4 w-4" />
                Assign Mentors
              </Button>
              <Button onClick={() => setMode("add")}>
                <Plus className="h-4 w-4" />
                Add Alumnus
              </Button>
            </div>
          )
        }
      />

      {mode === "graduate" && canGraduate && (
        <Card className="mb-6">
          <h3 className="mb-4 text-base font-semibold text-slate-900">Graduate a batch</h3>
          <GraduateBatchSection onDone={() => setMode("none")} />
        </Card>
      )}

      {mode === "add" && (
        <Card className="mb-6">
          <h3 className="mb-4 text-base font-semibold text-slate-900">Add alumnus</h3>
          <AlumniForm mentors={mentors} onSubmit={handleAdd} onCancel={() => setMode("none")} />
        </Card>
      )}

      {mode === "import" && (
        <Card className="mb-6">
          <h3 className="mb-4 text-base font-semibold text-slate-900">Bulk import a batch</h3>
          <BulkImport onDone={() => setMode("none")} />
          <Button variant="secondary" className="mt-3" onClick={() => setMode("none")}>
            Done
          </Button>
        </Card>
      )}

      {mode === "assign-mentors" && (
        <Card className="mb-6">
          <h3 className="mb-4 text-base font-semibold text-slate-900">Assign mentors in bulk</h3>
          <BulkAssignMentors alumni={alumni ?? []} mentors={mentors} onDone={() => setMode("none")} />
          <Button variant="secondary" className="mt-3" onClick={() => setMode("none")}>
            Done
          </Button>
        </Card>
      )}

      {editingRecord && (
        <div ref={scrollIntoViewOnMount}>
          <Card className="mb-6">
            <h3 className="mb-4 text-base font-semibold text-slate-900">Edit alumnus</h3>
            <AlumniForm initial={editingRecord} mentors={mentors} onSubmit={handleEdit} onCancel={() => setEditingId(null)} />
          </Card>
        </div>
      )}

      {addingOfferFor && (
        <div ref={scrollIntoViewOnMount}>
          <Card className="mb-6">
            <h3 className="mb-4 text-base font-semibold text-slate-900">Add another offer for {addingOfferFor.name}</h3>
            <p className="mb-4 text-sm text-slate-500">
              For a second (or third) offer at a different company — this adds a new record, it doesn't replace the
              existing one(s).
            </p>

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
                department: addingOfferFor.department,
                batchYear: addingOfferFor.batchYear,
                assignedMentorId: addingOfferFor.assignedMentorId,
              }}
              mentors={mentors}
              onSubmit={handleAddOffer}
              onCancel={() => setAddingOfferFor(null)}
            />
          </Card>
        </div>
      )}

      <Card className="mb-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 lg:grid-cols-6">
          <div className="lg:col-span-2">
            <label className={labelClass}>Search</label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Roll number or name"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className={`${inputClass} pl-9`}
              />
            </div>
          </div>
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
          <div>
            <label className={labelClass}>Department</label>
            <select value={deptFilter} onChange={(e) => setDeptFilter(e.target.value as Department | "")} className={inputClass}>
              <option value="">All departments</option>
              {DEPARTMENTS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelClass}>Batch year</label>
            <select value={yearFilter} onChange={(e) => setYearFilter(e.target.value ? Number(e.target.value) : "")} className={inputClass}>
              <option value="">All years</option>
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelClass}>Placement status</label>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as AlumniPlacementStatus | "")} className={inputClass}>
              <option value="">All statuses</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABEL[s]}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-wrap items-end gap-2 lg:col-span-6">
            {filtered && filtered.length > 0 && (
              <>
                <Button variant="secondary" onClick={handleDownload} className="w-full sm:w-auto">
                  <Download className="h-4 w-4" />
                  Download CSV
                </Button>
                <Button variant="secondary" onClick={handleDownloadOffersSummary} className="w-full sm:w-auto">
                  <Download className="h-4 w-4" />
                  Download Offers Summary
                </Button>
                <Button
                  variant={viewMode === "grouped" ? "primary" : "secondary"}
                  onClick={() => setViewMode("grouped")}
                  className="w-full sm:w-auto"
                >
                  Company-wise
                </Button>
                <Button
                  variant={viewMode === "list" ? "primary" : "secondary"}
                  onClick={() => setViewMode("list")}
                  className="w-full sm:w-auto"
                >
                  Full list
                </Button>
                <Button
                  variant={viewMode === "mentor" ? "primary" : "secondary"}
                  onClick={() => setViewMode("mentor")}
                  className="w-full sm:w-auto"
                >
                  Mentor list
                </Button>
              </>
            )}
          </div>
        </div>
      </Card>

      {filtered === null && <Skeleton className="h-40" />}
      {filtered !== null && filtered.length === 0 && alumni?.length === 0 && (
        <EmptyState icon={Users2} title="No alumni records yet" subtitle="Add one, or bulk import a whole batch." />
      )}
      {filtered !== null && filtered.length === 0 && alumni && alumni.length > 0 && (
        <EmptyState icon={Search} title="No alumni match your search/filters" />
      )}

      {/* Was a single paragraph dumping every duplicated roll number inline
          — unreadable once there were dozens of them. Now just the count,
          plus a toggle that filters the company groups below (reusing that
          same UI, not a separate list) down to just the affected people. */}
      {duplicateRollNos.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          <span>
            {duplicateRollNos.length} roll number{duplicateRollNos.length === 1 ? " has" : "s have"} more than one
            alumni record — the counts above already count each once, using its most recently updated record.
          </span>
          <Button variant="secondary" onClick={() => setDuplicatesOnly((v) => !v)} className="!px-2.5 !py-1 text-xs">
            {duplicatesOnly ? "Show all alumni" : "Show duplicates only"}
          </Button>
        </div>
      )}

      {followUpStats && followUpStats.offers > 0 && (viewMode === "grouped" || viewMode === "list") && (
        <div className="mb-3 flex flex-wrap items-center gap-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          <span>
            {followUpStats.offers} offer{followUpStats.offers === 1 ? "" : "s"} still missing an offer letter and/or
            joining report ({followUpStats.people} {followUpStats.people === 1 ? "person" : "people"}).
          </span>
          <Button variant="secondary" onClick={() => setFollowUpOnly((v) => !v)} className="!px-2.5 !py-1 text-xs">
            {followUpOnly ? "Show all alumni" : "Show follow-up needed only"}
          </Button>
        </div>
      )}

      {viewMode === "grouped" ? (
        <div className="space-y-4">
          {grouped?.map((g) => (
            <AlumniGroup
              key={g.key}
              title={g.key}
              records={g.records}
              mentorNameById={mentorNameById}
              mentorIdByRollNo={mentorIdByRollNo}
              expanded={expandedGroupKey === g.key}
              onToggle={() => setExpandedGroupKey((k) => (k === g.key ? null : g.key))}
              onEdit={setEditingId}
              onDelete={handleDelete}
              onAddOffer={setAddingOfferFor}
            />
          ))}
        </div>
      ) : viewMode === "mentor" ? (
        <Card>
          <div className="mb-3 flex items-center justify-between gap-3">
            <Button variant="secondary" onClick={() => setUnassignedOnly((v) => !v)} className="!px-2.5 !py-1 text-xs">
              {unassignedOnly ? "Show all alumni" : "Show unassigned only"}
            </Button>
            {mentorListRows && mentorListRows.length > 0 && (
              <Button variant="secondary" onClick={handleDownloadMentorList} className="!px-2.5 !py-1 text-xs">
                <Download className="h-3.5 w-3.5" />
                Download
              </Button>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                  <th className="py-2 pr-4">Roll No</th>
                  <th className="py-2 pr-4">Name</th>
                  <th className="py-2 pr-4">Batch</th>
                  <th className="py-2 pr-4">Mentor</th>
                  <th className="py-2 pr-4">Phone</th>
                  <th className="py-2 pr-4">Email</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {mentorListRows?.map((a) => (
                  <tr key={a.rollNo}>
                    <td className="py-2 pr-4 font-medium text-slate-800">{a.rollNo}</td>
                    <td className="py-2 pr-4 text-slate-600">{a.name}</td>
                    <td className="py-2 pr-4 text-slate-600">{a.batchYear}</td>
                    <td className="py-2 pr-4 text-slate-600">
                      {a.assignedMentorId ? mentorNameById[a.assignedMentorId] ?? "—" : <span className="text-amber-600">Unassigned</span>}
                    </td>
                    <td className="py-2 pr-4 text-slate-600">{a.contactPhone ?? "—"}</td>
                    <td className="py-2 pr-4 text-slate-600">{a.contactEmail ?? "—"}</td>
                  </tr>
                ))}
                {mentorListRows?.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-sm text-slate-400">
                      No alumni match your search/filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      ) : (
        // One row per person, all their offers combined — same shape as the
        // Full list on the Alumni Report, just with Edit/Delete since this
        // is the management page. Editing/deleting still act on whichever
        // of that person's records was most recently updated (the same one
        // shown here), same as clicking through a company group would.
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                  <th className="py-2 pr-4">Roll No</th>
                  <th className="py-2 pr-4">Name</th>
                  <th className="py-2 pr-4">Dept</th>
                  <th className="py-2 pr-4">Batch</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2 pr-4">Company / Details</th>
                  <th className="py-2 pr-4">Mentor</th>
                  <th className="py-2 pr-4"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {fullListRows?.map((a) => {
                  return (
                    <tr key={a.rollNo}>
                      <td className="py-2 pr-4 font-medium text-slate-800">{a.rollNo}</td>
                      <td className="py-2 pr-4 text-slate-600">{a.name}</td>
                      <td className="py-2 pr-4 text-slate-600">{a.department}</td>
                      <td className="py-2 pr-4 text-slate-600">{a.batchYear}</td>
                      <td className="py-2 pr-4">
                        <div className="flex items-center gap-1.5">
                          <Badge variant={STATUS_BADGE[a.placementStatus]}>{STATUS_LABEL[a.placementStatus]}</Badge>
                          {a.needsFollowUp && <Badge variant="warning">Missing</Badge>}
                        </div>
                      </td>
                      <td className="py-2 pr-4 text-slate-600">
                        {a.placementStatus === "placed" &&
                          (a.companiesLabel
                            ? `${a.offerCount > 1 ? `${a.offerCount} offers: ` : ""}${a.companiesLabel}`
                            : "—")}
                        {a.placementStatus === "higher_studies" && (a.higherStudiesDetails || "—")}
                        {(a.placementStatus === "unplaced" || a.placementStatus === "entrepreneur") && (a.notes || "—")}
                      </td>
                      <td className="py-2 pr-4 text-slate-600">
                        {a.assignedMentorId ? mentorNameById[a.assignedMentorId] ?? "—" : "—"}
                      </td>
                      <td className="py-2 pr-4">
                        <div className="flex items-center gap-2">
                          <button onClick={() => setEditingId(a.alumniId)} className="text-xs font-medium text-brand-700 hover:underline">
                            Edit
                          </button>
                          <button
                            onClick={() => {
                              const record = alumni?.find((r) => r.alumniId === a.alumniId);
                              if (record) setAddingOfferFor(record);
                            }}
                            className="text-xs font-medium text-brand-700 hover:underline"
                          >
                            Add another offer
                          </button>
                          <button onClick={() => handleDelete(a.alumniId)} className="text-slate-400 hover:text-red-600" aria-label="Delete">
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {fullListRows?.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-6 text-center text-sm text-slate-400">
                      No alumni match your search/filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
