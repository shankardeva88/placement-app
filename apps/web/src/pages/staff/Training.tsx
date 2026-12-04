import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, BarChart3, BookOpen, CalendarPlus, ChevronDown, ChevronUp, ClipboardCopy, Pencil, Plus, QrCode, Search, Trash2, Upload } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import type { AttendanceStatus, Department, SkillTrack, Student, TrainingAssessment, TrainingBatch, TrainingSession } from "@placement-app/types";
import { useAuth } from "../../auth/AuthContext";
import { useStudentsDirectory } from "../../lib/studentsDirectoryLib";
import {
  useAllTrainingBatches,
  useAllTrainingSessions,
  useAllAttendance,
  createTrainingBatch,
  updateTrainingBatch,
  deleteTrainingBatch,
  createTrainingSession,
  updateTrainingSession,
  deleteTrainingSession,
  createRecurringSessions,
  markAttendance,
  markAllPresent,
  markRemainingAbsent,
  markAttendanceBulk,
  startCheckIn,
  closeCheckIn,
  useSessionAttendance,
  useAllTrainingAssessments,
  createTrainingAssessment,
  updateTrainingAssessment,
  deleteTrainingAssessment,
  useAssessmentScores,
  recordAssessmentScore,
  recordAssessmentScoresBulk,
  clearAssessmentScore,
  useBatchAssessmentAverages,
  departmentsOf,
} from "../../lib/trainingManagementLib";
import { parseDelimited } from "../../lib/csv";
import { TrendLineChart } from "../../components/charts/TrendLineChart";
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

const SKILL_TRACKS: SkillTrack[] = ["aptitude", "coding", "communication", "group_discussion", "domain_technical", "other"];
const DEPARTMENTS: Department[] = ["CSE", "ECE", "EEE", "MECH", "CIVIL", "IT", "AI&ML", "AI&DS", "CS&BS", "OTHER"];

const ATTENDANCE_BADGE: Record<AttendanceStatus, BadgeVariant> = {
  present: "success",
  absent: "danger",
  late: "warning",
};

function CreateBatchForm({ onDone }: { onDone: () => void }) {
  const { appUser, firebaseUser } = useAuth();
  const { showToast } = useToast();
  const students = useStudentsDirectory(appUser);
  const [name, setName] = useState("");
  const [skillTrack, setSkillTrack] = useState<SkillTrack>("aptitude");
  // A plain-string select, not a true multi-select, only ever let a batch
  // cover one department — a CPO/admin running one joint training session
  // across e.g. CSE + ECE had to create two separate batches instead.
  // Checkboxes here; a batch's own `department` (singular, first picked)
  // stays around for every existing reader that only knows about one.
  const [departments, setDepartments] = useState<Department[]>(["CSE"]);
  const [batchYear, setBatchYear] = useState(new Date().getFullYear());
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [rollNoText, setRollNoText] = useState("");
  const [notFound, setNotFound] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggleDepartment(d: Department) {
    setDepartments((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]));
  }

  const eligibleStudents = useMemo(
    () =>
      (students ?? [])
        .filter((s) => !s.isAlumni && departments.includes(s.department) && s.batchYear === batchYear)
        .sort((a, b) => a.rollNo.localeCompare(b.rollNo)),
    [students, departments, batchYear]
  );

  function toggleStudent(uid: string) {
    setSelectedIds((prev) => (prev.includes(uid) ? prev.filter((x) => x !== uid) : [...prev, uid]));
  }

  function selectAllEligible() {
    setSelectedIds(eligibleStudents.map((s) => s.uid));
  }

  function clearAllSelected() {
    setSelectedIds([]);
  }

  // Merges into whatever's already checked, same convention as every other
  // roll-no import in this app — pasting a list doesn't wipe out students
  // already picked by hand. Only matched against eligibleStudents (this
  // batch's own department+year pool), not the whole roster, so a typo'd
  // roll number can't quietly pull in a student from the wrong department.
  function handleFindStudents() {
    const rollNoToUid = new Map(eligibleStudents.map((s) => [s.rollNo.trim().toLowerCase(), s.uid]));
    const requested = rollNoText
      .split(/[\n,\t]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const missing: string[] = [];
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const rollNo of requested) {
        const uid = rollNoToUid.get(rollNo.toLowerCase());
        if (uid) next.add(uid);
        else missing.push(rollNo);
      }
      return Array.from(next);
    });
    setNotFound(missing);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!firebaseUser) return;
    if (departments.length === 0) {
      setError("Pick at least one department.");
      return;
    }
    if (selectedIds.length === 0) {
      setError("Select at least one student.");
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const rollNoOf = new Map((students ?? []).map((s) => [s.uid, s.rollNo]));
      const sortedIds = [...selectedIds].sort((a, b) => (rollNoOf.get(a) ?? "").localeCompare(rollNoOf.get(b) ?? ""));
      await createTrainingBatch({
        name,
        skillTrack,
        departments,
        batchYear,
        studentIds: sortedIds,
        trainerId: firebaseUser.uid,
      });
      showToast("Batch created");
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create batch");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label className={labelClass}>Batch name</label>
          <input type="text" required value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
        </div>
        <div>
          <label className={labelClass}>Skill track</label>
          <select value={skillTrack} onChange={(e) => setSkillTrack(e.target.value as SkillTrack)} className={inputClass}>
            {SKILL_TRACKS.map((t) => (
              <option key={t} value={t}>
                {t.replace("_", " ")}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-2">
          <label className={labelClass}>Department(s) — pick more than one for a joint batch</label>
          <div className="flex flex-wrap gap-3 rounded-lg border border-slate-200 p-2">
            {DEPARTMENTS.map((d) => (
              <label key={d} className="flex items-center gap-1.5 text-sm text-slate-700">
                <input type="checkbox" checked={departments.includes(d)} onChange={() => toggleDepartment(d)} />
                {d}
              </label>
            ))}
          </div>
        </div>
        <div>
          <label className={labelClass}>Batch year</label>
          <input type="number" value={batchYear} onChange={(e) => setBatchYear(Number(e.target.value))} className={inputClass} />
        </div>
      </div>

      <div>
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
          <label className={`${labelClass} mb-0`}>Students ({selectedIds.length} selected)</label>
          {eligibleStudents.length > 0 && (
            <div className="flex gap-3 text-xs">
              <button type="button" onClick={selectAllEligible} className="font-medium text-brand-700 hover:underline">
                Select all {eligibleStudents.length}
              </button>
              {selectedIds.length > 0 && (
                <button type="button" onClick={clearAllSelected} className="font-medium text-slate-500 hover:underline">
                  Clear
                </button>
              )}
            </div>
          )}
        </div>
        <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-200 p-2">
          {students === null && <p className="p-2 text-sm text-slate-400">Loading…</p>}
          {students !== null && eligibleStudents.length === 0 && (
            <p className="p-2 text-sm text-slate-400">No {departments.join("/") || "department"} students in batch {batchYear}.</p>
          )}
          {eligibleStudents.map((s) => (
            <label key={s.studentId} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-slate-50">
              <input type="checkbox" checked={selectedIds.includes(s.uid)} onChange={() => toggleStudent(s.uid)} />
              <span className="font-medium text-slate-700">{s.rollNo}</span> — {s.name}
              {s.pgProgram && <Badge variant="neutral">PG</Badge>}
            </label>
          ))}
        </div>

        {eligibleStudents.length > 0 && (
          <div className="mt-2">
            <label className={labelClass}>Or paste roll numbers to add to the selection — one per line, or comma/tab separated</label>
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
                Not found in {departments.join("/") || "this department"}, batch {batchYear}: {notFound.join(", ")}
              </p>
            )}
          </div>
        )}
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}

      <div className="flex gap-2">
        <Button type="submit" loading={submitting}>
          Create batch
        </Button>
        <Button type="button" variant="secondary" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function EditBatchForm({ batch, onDone }: { batch: TrainingBatch; onDone: () => void }) {
  const { appUser } = useAuth();
  const { showToast } = useToast();
  const students = useStudentsDirectory(appUser);
  const [name, setName] = useState(batch.name);
  const [skillTrack, setSkillTrack] = useState<SkillTrack>(batch.skillTrack);
  const [departments, setDepartments] = useState<Department[]>(departmentsOf(batch));
  const [batchYear, setBatchYear] = useState(batch.batchYear);
  const [selectedIds, setSelectedIds] = useState<string[]>(batch.studentIds);
  const [rollNoText, setRollNoText] = useState("");
  const [notFound, setNotFound] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggleDepartment(d: Department) {
    setDepartments((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]));
  }

  const eligibleStudents = useMemo(
    () =>
      (students ?? [])
        .filter((s) => !s.isAlumni && departments.includes(s.department) && s.batchYear === batchYear)
        .sort((a, b) => a.rollNo.localeCompare(b.rollNo)),
    [students, departments, batchYear]
  );

  function toggleStudent(uid: string) {
    setSelectedIds((prev) => (prev.includes(uid) ? prev.filter((x) => x !== uid) : [...prev, uid]));
  }

  function selectAllEligible() {
    setSelectedIds(eligibleStudents.map((s) => s.uid));
  }

  function clearAllSelected() {
    setSelectedIds([]);
  }

  // Same merge-into-existing-selection convention as CreateBatchForm above.
  function handleFindStudents() {
    const rollNoToUid = new Map(eligibleStudents.map((s) => [s.rollNo.trim().toLowerCase(), s.uid]));
    const requested = rollNoText
      .split(/[\n,\t]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const missing: string[] = [];
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const rollNo of requested) {
        const uid = rollNoToUid.get(rollNo.toLowerCase());
        if (uid) next.add(uid);
        else missing.push(rollNo);
      }
      return Array.from(next);
    });
    setNotFound(missing);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (departments.length === 0) {
      setError("Pick at least one department.");
      return;
    }
    if (selectedIds.length === 0) {
      setError("Select at least one student.");
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const rollNoOf = new Map((students ?? []).map((s) => [s.uid, s.rollNo]));
      const sortedIds = [...selectedIds].sort((a, b) => (rollNoOf.get(a) ?? "").localeCompare(rollNoOf.get(b) ?? ""));
      await updateTrainingBatch(batch.batchId, { name, skillTrack, departments, batchYear, studentIds: sortedIds });
      showToast("Batch updated");
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update batch");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="mt-3 space-y-4 rounded-lg bg-slate-50 p-3">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label className={labelClass}>Batch name</label>
          <input type="text" required value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
        </div>
        <div>
          <label className={labelClass}>Skill track</label>
          <select value={skillTrack} onChange={(e) => setSkillTrack(e.target.value as SkillTrack)} className={inputClass}>
            {SKILL_TRACKS.map((t) => (
              <option key={t} value={t}>
                {t.replace("_", " ")}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-2">
          <label className={labelClass}>Department(s) — pick more than one for a joint batch</label>
          <div className="flex flex-wrap gap-3 rounded-lg border border-slate-200 bg-white p-2">
            {DEPARTMENTS.map((d) => (
              <label key={d} className="flex items-center gap-1.5 text-sm text-slate-700">
                <input type="checkbox" checked={departments.includes(d)} onChange={() => toggleDepartment(d)} />
                {d}
              </label>
            ))}
          </div>
        </div>
        <div>
          <label className={labelClass}>Batch year</label>
          <input type="number" value={batchYear} onChange={(e) => setBatchYear(Number(e.target.value))} className={inputClass} />
        </div>
      </div>

      <div>
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
          <label className={`${labelClass} mb-0`}>Students ({selectedIds.length} selected)</label>
          {eligibleStudents.length > 0 && (
            <div className="flex gap-3 text-xs">
              <button type="button" onClick={selectAllEligible} className="font-medium text-brand-700 hover:underline">
                Select all {eligibleStudents.length}
              </button>
              {selectedIds.length > 0 && (
                <button type="button" onClick={clearAllSelected} className="font-medium text-slate-500 hover:underline">
                  Clear
                </button>
              )}
            </div>
          )}
        </div>
        <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2">
          {students === null && <p className="p-2 text-sm text-slate-400">Loading…</p>}
          {students !== null && eligibleStudents.length === 0 && (
            <p className="p-2 text-sm text-slate-400">No {departments.join("/") || "department"} students in batch {batchYear}.</p>
          )}
          {eligibleStudents.map((s) => (
            <label key={s.studentId} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-slate-50">
              <input type="checkbox" checked={selectedIds.includes(s.uid)} onChange={() => toggleStudent(s.uid)} />
              <span className="font-medium text-slate-700">{s.rollNo}</span> — {s.name}
              {s.pgProgram && <Badge variant="neutral">PG</Badge>}
            </label>
          ))}
        </div>

        {eligibleStudents.length > 0 && (
          <div className="mt-2">
            <label className={labelClass}>Or paste roll numbers to add to the selection — one per line, or comma/tab separated</label>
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
                Not found in {departments.join("/") || "this department"}, batch {batchYear}: {notFound.join(", ")}
              </p>
            )}
          </div>
        )}
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}

      <div className="flex gap-2">
        <Button type="submit" loading={submitting}>
          Save changes
        </Button>
        <Button type="button" variant="secondary" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function DeleteBatchConfirm({
  batchId,
  sessionIds,
  assessmentIds,
  onDone,
  onCancel,
}: {
  batchId: string;
  sessionIds: string[];
  assessmentIds: string[];
  onDone: () => void;
  onCancel: () => void;
}) {
  const { showToast } = useToast();
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleDelete() {
    setDeleting(true);
    setError(null);
    try {
      await deleteTrainingBatch(batchId, sessionIds, assessmentIds);
      showToast("Batch deleted");
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete batch");
      setDeleting(false);
    }
  }

  return (
    <div className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3">
      <p className="text-sm text-red-800">
        Delete this batch? This removes {sessionIds.length} session{sessionIds.length === 1 ? "" : "s"}
        {assessmentIds.length > 0 ? `, ${assessmentIds.length} assessment${assessmentIds.length === 1 ? "" : "s"},` : " and"} all attendance
        and score records — this can&apos;t be undone.
      </p>
      {error && <p className="mt-1 text-sm text-red-600">{error}</p>}
      <div className="mt-2 flex gap-2">
        <Button type="button" variant="danger" onClick={handleDelete} loading={deleting}>
          Delete batch
        </Button>
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

function CreateSessionForm({ batchId, onDone }: { batchId: string; onDone: () => void }) {
  const { showToast } = useToast();
  const [topic, setTopic] = useState("");
  const [date, setDate] = useState("");
  const [startTime, setStartTime] = useState("10:00");
  const [endTime, setEndTime] = useState("12:00");
  const [mode, setMode] = useState<"offline" | "online">("offline");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await createTrainingSession({
        batchId,
        topic,
        date: date ? new Date(date).getTime() : Date.now(),
        startTime,
        endTime,
        mode,
      });
      showToast("Session scheduled");
      onDone();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="mt-3 space-y-3 rounded-lg bg-slate-50 p-3">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <input type="text" placeholder="Topic" required value={topic} onChange={(e) => setTopic(e.target.value)} className={inputClass} />
        <input type="date" required value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} />
        <input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className={inputClass} />
        <input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} className={inputClass} />
        <select value={mode} onChange={(e) => setMode(e.target.value as "offline" | "online")} className={inputClass}>
          <option value="offline">Offline</option>
          <option value="online">Online</option>
        </select>
      </div>
      <div className="flex gap-2">
        <Button type="submit" loading={submitting}>
          Schedule
        </Button>
        <Button type="button" variant="secondary" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function EditSessionForm({ session, onDone }: { session: TrainingSession; onDone: () => void }) {
  const { showToast } = useToast();
  const [topic, setTopic] = useState(session.topic);
  const [date, setDate] = useState(() => {
    const d = new Date(session.date);
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  });
  const [startTime, setStartTime] = useState(session.startTime);
  const [endTime, setEndTime] = useState(session.endTime);
  const [mode, setMode] = useState<"offline" | "online">(session.mode);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await updateTrainingSession(session.sessionId, {
        topic,
        date: date ? new Date(date).getTime() : session.date,
        startTime,
        endTime,
        mode,
      });
      showToast("Session updated");
      onDone();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="mt-2 space-y-3 rounded-lg bg-white p-3 ring-1 ring-slate-200">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <input type="text" placeholder="Topic" required value={topic} onChange={(e) => setTopic(e.target.value)} className={inputClass} />
        <input type="date" required value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} />
        <input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className={inputClass} />
        <input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} className={inputClass} />
        <select value={mode} onChange={(e) => setMode(e.target.value as "offline" | "online")} className={inputClass}>
          <option value="offline">Offline</option>
          <option value="online">Online</option>
        </select>
      </div>
      <div className="flex gap-2">
        <Button type="submit" loading={submitting}>
          Save changes
        </Button>
        <Button type="button" variant="secondary" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function DeleteSessionConfirm({ sessionId, onDone, onCancel }: { sessionId: string; onDone: () => void; onCancel: () => void }) {
  const { showToast } = useToast();
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleDelete() {
    setDeleting(true);
    setError(null);
    try {
      await deleteTrainingSession(sessionId);
      showToast("Session deleted");
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete session");
      setDeleting(false);
    }
  }

  return (
    <div className="mt-2 rounded-lg border border-red-200 bg-red-50 p-3">
      <p className="text-sm text-red-800">Delete this session? This removes all attendance records for it — this can&apos;t be undone.</p>
      {error && <p className="mt-1 text-sm text-red-600">{error}</p>}
      <div className="mt-2 flex gap-2">
        <Button type="button" variant="danger" onClick={handleDelete} loading={deleting}>
          Delete session
        </Button>
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

function CreateAssessmentForm({ batchId, departments, onDone }: { batchId: string; departments: Department[]; onDone: () => void }) {
  const { firebaseUser } = useAuth();
  const { showToast } = useToast();
  const [name, setName] = useState("");
  const [date, setDate] = useState("");
  const [maxScore, setMaxScore] = useState(100);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!firebaseUser) return;
    setSubmitting(true);
    try {
      await createTrainingAssessment({
        batchId,
        departments,
        name,
        date: date ? new Date(date).getTime() : Date.now(),
        maxScore,
        createdBy: firebaseUser.uid,
      });
      showToast("Assessment created");
      onDone();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="mt-3 space-y-3 rounded-lg bg-slate-50 p-3">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <input
          type="text"
          placeholder="Name, e.g. Mock Assessment 6"
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          className={inputClass}
        />
        <input type="date" required value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} />
        <input
          type="number"
          min={1}
          placeholder="Max score"
          required
          value={maxScore}
          onChange={(e) => setMaxScore(Number(e.target.value))}
          className={inputClass}
        />
      </div>
      <div className="flex gap-2">
        <Button type="submit" loading={submitting}>
          Create
        </Button>
        <Button type="button" variant="secondary" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function EditAssessmentForm({ assessment, onDone }: { assessment: TrainingAssessment; onDone: () => void }) {
  const { showToast } = useToast();
  const [name, setName] = useState(assessment.name);
  const [date, setDate] = useState(() => {
    const d = new Date(assessment.date);
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  });
  const [maxScore, setMaxScore] = useState(assessment.maxScore);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await updateTrainingAssessment(assessment.assessmentId, {
        name,
        date: date ? new Date(date).getTime() : assessment.date,
        maxScore,
      });
      showToast("Assessment updated");
      onDone();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="mt-2 space-y-3 rounded-lg bg-white p-3 ring-1 ring-slate-200">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <input type="text" placeholder="Name" required value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
        <input type="date" required value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} />
        <input
          type="number"
          min={1}
          required
          value={maxScore}
          onChange={(e) => setMaxScore(Number(e.target.value))}
          className={inputClass}
        />
      </div>
      <div className="flex gap-2">
        <Button type="submit" loading={submitting}>
          Save changes
        </Button>
        <Button type="button" variant="secondary" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function DeleteAssessmentConfirm({ assessmentId, onDone, onCancel }: { assessmentId: string; onDone: () => void; onCancel: () => void }) {
  const { showToast } = useToast();
  const [deleting, setDeleting] = useState(false);

  async function handleDelete() {
    setDeleting(true);
    try {
      await deleteTrainingAssessment(assessmentId);
      showToast("Assessment deleted");
      onDone();
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="mt-2 rounded-lg border border-red-200 bg-red-50 p-3">
      <p className="text-sm text-red-800">Delete this assessment? This removes every student&apos;s score for it — this can&apos;t be undone.</p>
      <div className="mt-2 flex gap-2">
        <Button type="button" variant="danger" onClick={handleDelete} loading={deleting}>
          Delete assessment
        </Button>
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

interface ImportScoreRow {
  rollNo: string;
  scoreText: string;
  uid?: string;
  score?: number;
  absent?: boolean;
}

const ABSENT_MARKERS = new Set(["a", "absent", "-", "na", "n/a"]);

// Same paste-and-review pattern as ImportAttendanceForm below, generalized
// to a numeric score instead of a present/absent/late status — plus the
// score column also accepts "A"/"Absent"/"-" for a student who didn't
// attempt it at all, same distinction AssessmentScoreRoster's own Absent
// checkbox makes.
function ImportScoresForm({
  rosterIds,
  students,
  maxScore,
  onImport,
}: {
  rosterIds: string[];
  students: Student[];
  maxScore: number;
  onImport: (entries: { studentId: string; score: number; absent?: boolean }[]) => Promise<void>;
}) {
  const { showToast } = useToast();
  const [expanded, setExpanded] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [parsed, setParsed] = useState<ImportScoreRow[] | null>(null);
  const [importing, setImporting] = useState(false);

  const matched = (parsed ?? []).filter((r) => r.uid && (r.score != null || r.absent));
  const unmatched = (parsed ?? []).filter((r) => !r.uid);
  const unrecognized = (parsed ?? []).filter((r) => r.uid && r.score == null && !r.absent);

  function handleParse() {
    const { headers, rows } = parseDelimited(pasteText);
    if (headers.length === 0) {
      showToast("Paste some data first");
      return;
    }
    const rollColIdx = headers.findIndex((h) => /roll/i.test(h));
    const scoreColIdx = headers.findIndex((h) => /score|marks/i.test(h));
    if (rollColIdx === -1 || scoreColIdx === -1) {
      showToast('Need a "Roll No" column and a "Score" column');
      return;
    }
    const rosterSet = new Set(rosterIds);
    const byRollNo = new Map(
      students.filter((s) => rosterSet.has(s.uid)).map((s) => [s.rollNo.trim().toLowerCase(), s])
    );
    const result: ImportScoreRow[] = rows
      .map((row) => {
        const rollNo = (row[rollColIdx] ?? "").trim();
        const scoreText = (row[scoreColIdx] ?? "").trim();
        const student = byRollNo.get(rollNo.toLowerCase());
        if (ABSENT_MARKERS.has(scoreText.toLowerCase())) {
          return { rollNo, scoreText, uid: student?.uid, absent: true };
        }
        const parsedScore = scoreText === "" ? NaN : Number(scoreText);
        return { rollNo, scoreText, uid: student?.uid, score: Number.isFinite(parsedScore) ? parsedScore : undefined };
      })
      .filter((r) => r.rollNo);
    setParsed(result);
  }

  async function handleApply() {
    if (matched.length === 0) return;
    setImporting(true);
    try {
      await onImport(matched.map((r) => ({ studentId: r.uid as string, score: r.score ?? 0, absent: r.absent })));
      showToast(`Imported scores for ${matched.length} student${matched.length === 1 ? "" : "s"}`);
      setPasteText("");
      setParsed(null);
      setExpanded(false);
    } finally {
      setImporting(false);
    }
  }

  if (!expanded) {
    return (
      <Button variant="secondary" onClick={() => setExpanded(true)} className="!px-2 !py-1 text-xs">
        <Upload className="h-3.5 w-3.5" />
        Import
      </Button>
    );
  }

  return (
    <div className="w-full rounded-lg bg-white p-3 ring-1 ring-slate-200">
      <p className="mb-2 text-xs text-slate-500">
        Paste two columns — Roll No and Score (out of {maxScore}) — from Excel/Sheets or a CSV. "A" or "Absent" in
        the score column marks that student absent. Matches by roll number against this batch's roster.
      </p>
      <textarea
        rows={5}
        value={pasteText}
        onChange={(e) => setPasteText(e.target.value)}
        placeholder={"Roll No\tScore"}
        className="w-full rounded-lg border border-slate-300 p-2 font-mono text-xs focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
      />
      <div className="mt-2 flex gap-2">
        <Button variant="secondary" onClick={handleParse} className="!px-2 !py-1 text-xs">
          Parse
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            setExpanded(false);
            setPasteText("");
            setParsed(null);
          }}
          className="!px-2 !py-1 text-xs"
        >
          Cancel
        </Button>
      </div>

      {parsed !== null && (
        <div className="mt-3 space-y-1.5 text-xs">
          <p className="text-slate-600">
            {matched.length} matched
            {unmatched.length > 0 ? `, ${unmatched.length} roll no not found` : ""}
            {unrecognized.length > 0 ? `, ${unrecognized.length} invalid score` : ""}
          </p>
          {unmatched.length > 0 && (
            <p className="flex items-start gap-1.5 text-amber-700">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Not found: {unmatched.map((r) => r.rollNo).join(", ")}
            </p>
          )}
          {unrecognized.length > 0 && (
            <p className="flex items-start gap-1.5 text-amber-700">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Invalid score: {unrecognized.map((r) => `${r.rollNo} (${r.scoreText})`).join(", ")}
            </p>
          )}
          <Button onClick={handleApply} loading={importing} disabled={matched.length === 0} className="!px-2 !py-1 text-xs">
            Apply to {matched.length} student{matched.length === 1 ? "" : "s"}
          </Button>
        </div>
      )}
    </div>
  );
}

// Mirrors AttendanceRoster's shape (roster sorted by roll no, Copy summary,
// Import), but each student gets a numeric score input instead of a
// present/absent/late dropdown.
function AssessmentScoreRoster({ assessment, batch }: { assessment: TrainingAssessment; batch: TrainingBatch }) {
  const { firebaseUser, appUser } = useAuth();
  const { showToast } = useToast();
  const scores = useAssessmentScores(assessment.assessmentId);
  const students = useStudentsDirectory(appUser);
  const nameFor = (uid: string) => {
    const s = students?.find((x) => x.uid === uid);
    return s ? `${s.rollNo} — ${s.name}${s.pgProgram ? " (PG)" : ""}` : uid;
  };
  // This student's OWN department, not the batch's — a joint batch can
  // span more than one, and the score record needs to be tagged with
  // whichever department this particular student actually belongs to for
  // the dept-scoped read rule to find it. Falls back to the batch's
  // primary department only if the student can't be found in the roster.
  const departmentOf = (uid: string) => students?.find((x) => x.uid === uid)?.department ?? batch.department;
  const rosterIds = useMemo(() => {
    const rollNoOf = new Map((students ?? []).map((s) => [s.uid, s.rollNo]));
    return [...batch.studentIds].sort((a, b) => (rollNoOf.get(a) ?? "").localeCompare(rollNoOf.get(b) ?? ""));
  }, [batch.studentIds, students]);

  // Local edit buffer, one entry per student seeded from the live
  // subscription once (not kept in sync afterwards) — otherwise every
  // remote update (e.g. an Import elsewhere) would stomp whatever a staff
  // member is mid-typing into another student's box. Absent students are
  // skipped here — their score is meaningless, and the checkbox below
  // reflects scores[uid].absent directly rather than its own local state.
  const [scoreInputs, setScoreInputs] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!scores) return;
    setScoreInputs((prev) => {
      const next = { ...prev };
      for (const uid of rosterIds) {
        if (!(uid in next) && scores[uid] && !scores[uid].absent) next[uid] = String(scores[uid].score);
      }
      return next;
    });
  }, [scores, rosterIds]);

  async function handleScoreCommit(uid: string) {
    if (!firebaseUser) return;
    const raw = scoreInputs[uid];
    if (raw === undefined || raw.trim() === "") return;
    const value = Number(raw);
    if (!Number.isFinite(value)) return;
    await recordAssessmentScore(assessment.assessmentId, uid, departmentOf(uid), value, firebaseUser.uid);
  }

  // Checking it writes absent:true outright; unchecking clears the record
  // entirely (not a score of 0) so it goes back to "not entered" and the
  // input is free to take a real score next.
  async function handleToggleAbsent(uid: string) {
    if (!firebaseUser) return;
    if (scores?.[uid]?.absent) {
      await clearAssessmentScore(assessment.assessmentId, uid);
    } else {
      await recordAssessmentScore(assessment.assessmentId, uid, departmentOf(uid), 0, firebaseUser.uid, true);
      setScoreInputs((prev) => {
        const next = { ...prev };
        delete next[uid];
        return next;
      });
    }
  }

  async function handleImport(entries: { studentId: string; score: number; absent?: boolean }[]) {
    if (!firebaseUser) return;
    await recordAssessmentScoresBulk(assessment.assessmentId, entries, departmentOf, firebaseUser.uid);
    setScoreInputs((prev) => {
      const next = { ...prev };
      for (const { studentId, score, absent } of entries) {
        if (absent) delete next[studentId];
        else next[studentId] = String(score);
      }
      return next;
    });
  }

  // Absent students are excluded from both the attempted count and the
  // average — skipping the test isn't the same as scoring zero on it.
  const absentList = rosterIds.filter((uid) => scores?.[uid]?.absent);
  const attempted = rosterIds.filter((uid) => scores?.[uid] != null && !scores[uid].absent);
  const notEntered = rosterIds.filter((uid) => scores?.[uid] == null);
  const average =
    attempted.length > 0 ? attempted.reduce((sum, uid) => sum + (scores?.[uid]?.score ?? 0), 0) / attempted.length : null;

  async function handleCopySummary() {
    const lines = [
      `${batch.name} — ${assessment.name}`,
      new Date(assessment.date).toLocaleDateString(),
      "",
      `Total: ${rosterIds.length} | Attempted: ${attempted.length}` +
        (absentList.length > 0 ? ` | Absent: ${absentList.length}` : "") +
        (notEntered.length > 0 ? ` | Not entered: ${notEntered.length}` : "") +
        (average != null ? ` | Average: ${Math.round((average / assessment.maxScore) * 100)}%` : ""),
    ];
    if (absentList.length > 0) {
      lines.push("", "Absent:");
      absentList.forEach((uid, i) => lines.push(`${i + 1}. ${nameFor(uid)}`));
    }
    if (notEntered.length > 0) {
      lines.push("", "Not entered:");
      notEntered.forEach((uid, i) => lines.push(`${i + 1}. ${nameFor(uid)}`));
    }
    await navigator.clipboard.writeText(lines.join("\n"));
    showToast("Summary copied to clipboard");
  }

  return (
    <div className="mt-2 space-y-3 rounded-lg bg-slate-50 p-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Badge variant="success">
          Attempted ({attempted.length}/{rosterIds.length})
        </Badge>
        {absentList.length > 0 && <Badge variant="danger">Absent ({absentList.length})</Badge>}
        {average != null && (
          <Badge variant="brand">Average {Math.round((average / assessment.maxScore) * 100)}%</Badge>
        )}
      </div>

      <div className="flex flex-wrap gap-2 border-t border-slate-200 pt-3">
        <Button variant="secondary" onClick={handleCopySummary} className="!px-2 !py-1 text-xs">
          <ClipboardCopy className="h-3.5 w-3.5" />
          Copy summary
        </Button>
        <ImportScoresForm rosterIds={rosterIds} students={students ?? []} maxScore={assessment.maxScore} onImport={handleImport} />
      </div>

      <div className="space-y-1">
        {rosterIds.map((uid) => {
          const isAbsent = !!scores?.[uid]?.absent;
          return (
            <div key={uid} className="flex items-center justify-between gap-3 py-1 text-sm">
              <span className="text-slate-700">{nameFor(uid)}</span>
              <div className="flex items-center gap-2">
                <label className="flex items-center gap-1 text-xs text-slate-500">
                  <input type="checkbox" checked={isAbsent} onChange={() => handleToggleAbsent(uid)} />
                  Absent
                </label>
                <input
                  type="number"
                  min={0}
                  max={assessment.maxScore}
                  value={isAbsent ? "" : scoreInputs[uid] ?? ""}
                  onChange={(e) => setScoreInputs((prev) => ({ ...prev, [uid]: e.target.value }))}
                  onBlur={() => handleScoreCommit(uid)}
                  disabled={isAbsent}
                  placeholder="—"
                  className="w-20 rounded-md border border-slate-300 px-2 py-1 text-xs focus:border-brand-500 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400"
                />
                <span className="w-10 text-xs text-slate-400">
                  {isAbsent
                    ? ""
                    : scoreInputs[uid] && Number.isFinite(Number(scoreInputs[uid]))
                      ? `${Math.round((Number(scoreInputs[uid]) / assessment.maxScore) * 100)}%`
                      : `/${assessment.maxScore}`}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function RecurringSessionForm({ batchId, onDone }: { batchId: string; onDone: () => void }) {
  const { showToast } = useToast();
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [skipSundays, setSkipSundays] = useState(true);
  const [morningEnabled, setMorningEnabled] = useState(true);
  const [morningTopic, setMorningTopic] = useState("");
  const [morningStart, setMorningStart] = useState("08:00");
  const [morningEnd, setMorningEnd] = useState("09:30");
  const [morningMode, setMorningMode] = useState<"offline" | "online">("offline");
  const [eveningEnabled, setEveningEnabled] = useState(true);
  const [eveningTopic, setEveningTopic] = useState("");
  const [eveningStart, setEveningStart] = useState("17:00");
  const [eveningEnd, setEveningEnd] = useState("18:30");
  const [eveningMode, setEveningMode] = useState<"offline" | "online">("offline");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!startDate || !endDate) {
      setError("Pick a start and end date.");
      return;
    }
    if (!morningEnabled && !eveningEnabled) {
      setError("Enable at least one slot.");
      return;
    }
    if ((morningEnabled && !morningTopic.trim()) || (eveningEnabled && !eveningTopic.trim())) {
      setError("Enter a topic for each enabled slot.");
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const count = await createRecurringSessions({
        batchId,
        startDate: new Date(startDate).getTime(),
        endDate: new Date(endDate).getTime(),
        skipSundays,
        morning: { enabled: morningEnabled, topic: morningTopic, startTime: morningStart, endTime: morningEnd, mode: morningMode },
        evening: { enabled: eveningEnabled, topic: eveningTopic, startTime: eveningStart, endTime: eveningEnd, mode: eveningMode },
      });
      showToast(`${count} session(s) created`);
      onDone();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="mt-3 space-y-3 rounded-lg bg-slate-50 p-3">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div>
          <label className={labelClass}>From</label>
          <input type="date" required value={startDate} onChange={(e) => setStartDate(e.target.value)} className={inputClass} />
        </div>
        <div>
          <label className={labelClass}>To</label>
          <input type="date" required value={endDate} onChange={(e) => setEndDate(e.target.value)} className={inputClass} />
        </div>
      </div>
      <label className="flex items-center gap-2 text-sm text-slate-600">
        <input type="checkbox" checked={skipSundays} onChange={(e) => setSkipSundays(e.target.checked)} />
        Skip Sundays
      </label>

      <div className="rounded-md border border-slate-200 p-2">
        <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
          <input type="checkbox" checked={morningEnabled} onChange={(e) => setMorningEnabled(e.target.checked)} />
          Morning slot
        </label>
        {morningEnabled && (
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="col-span-2 sm:col-span-1">
              <label className="mb-1 block text-xs text-slate-500">Topic</label>
              <input type="text" required placeholder="e.g. Aptitude" value={morningTopic} onChange={(e) => setMorningTopic(e.target.value)} className={inputClass} />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-500">Mode</label>
              <select value={morningMode} onChange={(e) => setMorningMode(e.target.value as "offline" | "online")} className={inputClass}>
                <option value="offline">Offline</option>
                <option value="online">Online</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-500">Start</label>
              <input type="time" value={morningStart} onChange={(e) => setMorningStart(e.target.value)} className={inputClass} />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-500">End</label>
              <input type="time" value={morningEnd} onChange={(e) => setMorningEnd(e.target.value)} className={inputClass} />
            </div>
          </div>
        )}
      </div>

      <div className="rounded-md border border-slate-200 p-2">
        <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
          <input type="checkbox" checked={eveningEnabled} onChange={(e) => setEveningEnabled(e.target.checked)} />
          Evening slot
        </label>
        {eveningEnabled && (
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="col-span-2 sm:col-span-1">
              <label className="mb-1 block text-xs text-slate-500">Topic</label>
              <input type="text" required placeholder="e.g. Group Discussion" value={eveningTopic} onChange={(e) => setEveningTopic(e.target.value)} className={inputClass} />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-500">Mode</label>
              <select value={eveningMode} onChange={(e) => setEveningMode(e.target.value as "offline" | "online")} className={inputClass}>
                <option value="offline">Offline</option>
                <option value="online">Online</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-500">Start</label>
              <input type="time" value={eveningStart} onChange={(e) => setEveningStart(e.target.value)} className={inputClass} />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-500">End</label>
              <input type="time" value={eveningEnd} onChange={(e) => setEveningEnd(e.target.value)} className={inputClass} />
            </div>
          </div>
        )}
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}

      <div className="flex gap-2">
        <Button type="submit" loading={submitting}>
          Generate sessions
        </Button>
        <Button type="button" variant="secondary" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function CheckInPanel({ session }: { session: TrainingSession }) {
  const { showToast } = useToast();
  const [windowMinutes, setWindowMinutes] = useState(10);
  const [starting, setStarting] = useState(false);
  const [now, setNow] = useState(Date.now());

  const isOpen = !!session.checkInOpenUntil && session.checkInOpenUntil > now;

  useEffect(() => {
    if (!isOpen) return;
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [isOpen]);

  async function handleStart() {
    setStarting(true);
    try {
      await startCheckIn(session.sessionId, windowMinutes);
      showToast("Check-in started");
    } finally {
      setStarting(false);
    }
  }

  async function handleClose() {
    await closeCheckIn(session.sessionId);
    showToast("Check-in closed");
  }

  if (!isOpen) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="number"
          min={1}
          max={60}
          value={windowMinutes}
          onChange={(e) => setWindowMinutes(Number(e.target.value))}
          className="w-16 rounded-md border border-slate-300 px-2 py-1 text-xs focus:border-brand-500 focus:outline-none"
        />
        <span className="text-xs text-slate-500">min window</span>
        <Button variant="secondary" onClick={handleStart} loading={starting} className="!px-2 !py-1 text-xs">
          <QrCode className="h-3.5 w-3.5" />
          Start check-in
        </Button>
      </div>
    );
  }

  const secondsLeft = Math.max(0, Math.round(((session.checkInOpenUntil as number) - now) / 1000));
  const checkInUrl = `${window.location.origin}/checkin/${session.sessionId}/${session.qrToken}`;

  return (
    <div className="flex flex-col items-center gap-3 rounded-lg bg-white p-4 ring-1 ring-slate-200 sm:flex-row sm:items-start">
      <QRCodeSVG value={checkInUrl} size={120} />
      <div>
        <p className="text-xs text-slate-500">Scan, or enter this code:</p>
        <p className="text-2xl font-bold tracking-widest text-slate-900">{session.qrToken}</p>
        <p className="mt-1 text-xs text-slate-500">
          Closes in {Math.floor(secondsLeft / 60)}m {secondsLeft % 60}s
        </p>
        <Button variant="secondary" onClick={handleClose} className="mt-2 !px-2 !py-1 text-xs">
          Close now
        </Button>
      </div>
    </div>
  );
}

function normalizeAttendanceStatus(raw: string): AttendanceStatus | null {
  const v = raw.trim().toLowerCase();
  if (["present", "p", "yes", "y", "1", "true"].includes(v)) return "present";
  if (["absent", "a", "no", "n", "0", "false"].includes(v)) return "absent";
  if (["late", "l"].includes(v)) return "late";
  return null;
}

interface ImportAttendanceRow {
  rollNo: string;
  statusText: string;
  uid?: string;
  status?: AttendanceStatus;
}

// Paste-and-review, same pattern as Import mentors in MentorTools.tsx — a
// roll-no/status sheet taken on paper or in a separate spreadsheet during
// the session gets digitized in one shot instead of setting each student's
// dropdown by hand. Matches by roll number against THIS batch's roster
// only, so a sheet with the wrong batch mixed in just shows up as
// "not found" rather than silently marking someone else's students.
function ImportAttendanceForm({
  rosterIds,
  students,
  onImport,
}: {
  rosterIds: string[];
  students: Student[];
  onImport: (entries: { studentId: string; status: AttendanceStatus }[]) => Promise<void>;
}) {
  const { showToast } = useToast();
  const [expanded, setExpanded] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [parsed, setParsed] = useState<ImportAttendanceRow[] | null>(null);
  const [importing, setImporting] = useState(false);

  const matched = (parsed ?? []).filter((r) => r.uid && r.status);
  const unmatched = (parsed ?? []).filter((r) => !r.uid);
  const unrecognized = (parsed ?? []).filter((r) => r.uid && !r.status);

  function handleParse() {
    const { headers, rows } = parseDelimited(pasteText);
    if (headers.length === 0) {
      showToast("Paste some data first");
      return;
    }
    const rollColIdx = headers.findIndex((h) => /roll/i.test(h));
    const statusColIdx = headers.findIndex((h) => /present|status|attend/i.test(h));
    if (rollColIdx === -1 || statusColIdx === -1) {
      showToast('Need a "Roll No" column and a "Present" (or Status) column');
      return;
    }
    const rosterSet = new Set(rosterIds);
    const byRollNo = new Map(
      students.filter((s) => rosterSet.has(s.uid)).map((s) => [s.rollNo.trim().toLowerCase(), s])
    );
    const result: ImportAttendanceRow[] = rows
      .map((row) => {
        const rollNo = (row[rollColIdx] ?? "").trim();
        const statusText = (row[statusColIdx] ?? "").trim();
        const student = byRollNo.get(rollNo.toLowerCase());
        return { rollNo, statusText, uid: student?.uid, status: normalizeAttendanceStatus(statusText) ?? undefined };
      })
      .filter((r) => r.rollNo);
    setParsed(result);
  }

  async function handleApply() {
    if (matched.length === 0) return;
    setImporting(true);
    try {
      await onImport(matched.map((r) => ({ studentId: r.uid as string, status: r.status as AttendanceStatus })));
      showToast(`Imported attendance for ${matched.length} student${matched.length === 1 ? "" : "s"}`);
      setPasteText("");
      setParsed(null);
      setExpanded(false);
    } finally {
      setImporting(false);
    }
  }

  if (!expanded) {
    return (
      <Button variant="secondary" onClick={() => setExpanded(true)} className="!px-2 !py-1 text-xs">
        <Upload className="h-3.5 w-3.5" />
        Import
      </Button>
    );
  }

  return (
    <div className="w-full rounded-lg bg-white p-3 ring-1 ring-slate-200">
      <p className="mb-2 text-xs text-slate-500">
        Paste two columns — Roll No and Present/Absent/Late (P/A/L also work) — from Excel/Sheets or a CSV. Matches
        by roll number against this batch's roster.
      </p>
      <textarea
        rows={5}
        value={pasteText}
        onChange={(e) => setPasteText(e.target.value)}
        placeholder={"Roll No\tPresent"}
        className="w-full rounded-lg border border-slate-300 p-2 font-mono text-xs focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
      />
      <div className="mt-2 flex gap-2">
        <Button variant="secondary" onClick={handleParse} className="!px-2 !py-1 text-xs">
          Parse
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            setExpanded(false);
            setPasteText("");
            setParsed(null);
          }}
          className="!px-2 !py-1 text-xs"
        >
          Cancel
        </Button>
      </div>

      {parsed !== null && (
        <div className="mt-3 space-y-1.5 text-xs">
          <p className="text-slate-600">
            {matched.length} matched
            {unmatched.length > 0 ? `, ${unmatched.length} roll no not found` : ""}
            {unrecognized.length > 0 ? `, ${unrecognized.length} unrecognized status` : ""}
          </p>
          {unmatched.length > 0 && (
            <p className="flex items-start gap-1.5 text-amber-700">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Not found: {unmatched.map((r) => r.rollNo).join(", ")}
            </p>
          )}
          {unrecognized.length > 0 && (
            <p className="flex items-start gap-1.5 text-amber-700">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Unrecognized status: {unrecognized.map((r) => `${r.rollNo} (${r.statusText})`).join(", ")}
            </p>
          )}
          <Button onClick={handleApply} loading={importing} disabled={matched.length === 0} className="!px-2 !py-1 text-xs">
            Apply to {matched.length} student{matched.length === 1 ? "" : "s"}
          </Button>
        </div>
      )}
    </div>
  );
}

function AttendanceRoster({ session, batch }: { session: TrainingSession; batch: TrainingBatch }) {
  const { firebaseUser, appUser } = useAuth();
  const { showToast } = useToast();
  const attendance = useSessionAttendance(session.sessionId, batch.studentIds);
  const students = useStudentsDirectory(appUser);
  const nameFor = (uid: string) => {
    const s = students?.find((x) => x.uid === uid);
    return s ? `${s.rollNo} — ${s.name}${s.pgProgram ? " (PG)" : ""}` : uid;
  };
  // This student's OWN department, not the batch's — see the matching
  // comment on AssessmentScoreRoster above.
  const departmentOf = (uid: string) => students?.find((x) => x.uid === uid)?.department ?? batch.department;
  // Sorted here rather than trusting stored order — a batch saved before
  // students were added, or edited via an older build, can still have
  // studentIds in whatever order they were checked in, not roll-no order.
  const rosterIds = useMemo(() => {
    const rollNoOf = new Map((students ?? []).map((s) => [s.uid, s.rollNo]));
    return [...batch.studentIds].sort((a, b) => (rollNoOf.get(a) ?? "").localeCompare(rollNoOf.get(b) ?? ""));
  }, [batch.studentIds, students]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkStatus, setBulkStatus] = useState<AttendanceStatus>("present");

  const attendanceCounts = useMemo(() => {
    const present = rosterIds.filter((uid) => attendance[uid] === "present").length;
    const late = rosterIds.filter((uid) => attendance[uid] === "late").length;
    const absent = rosterIds.filter((uid) => attendance[uid] === "absent").length;
    const unmarked = rosterIds.length - present - late - absent;
    return { present, late, absent, unmarked };
  }, [rosterIds, attendance]);

  // A coordinator's actual workflow after finishing attendance is "paste
  // this into the faculty group" — a ready-to-share text summary right
  // where they just finished marking, rather than making them go find this
  // same session again on a separate report page.
  async function handleCopySummary() {
    const present = rosterIds.filter((uid) => attendance[uid] === "present");
    const late = rosterIds.filter((uid) => attendance[uid] === "late");
    const absent = rosterIds.filter((uid) => attendance[uid] === "absent");
    const unmarked = rosterIds.filter((uid) => !attendance[uid]);
    const total = rosterIds.length;
    const pct = total > 0 ? Math.round(((present.length + late.length) / total) * 100) : 0;

    const lines = [
      `${batch.name} — ${session.topic}`,
      `${new Date(session.date).toLocaleDateString()} · ${session.startTime}-${session.endTime}`,
      "",
      `Total: ${total} | Present: ${present.length} | Late: ${late.length} | Absent: ${absent.length}` +
        (unmarked.length > 0 ? ` | Not marked: ${unmarked.length}` : "") +
        ` (${pct}% attendance)`,
    ];
    if (absent.length > 0) {
      lines.push("", "Absent:");
      absent.forEach((uid, i) => lines.push(`${i + 1}. ${nameFor(uid)}`));
    }
    if (unmarked.length > 0) {
      lines.push("", "Not marked:");
      unmarked.forEach((uid, i) => lines.push(`${i + 1}. ${nameFor(uid)}`));
    }

    await navigator.clipboard.writeText(lines.join("\n"));
    showToast("Summary copied to clipboard");
  }

  async function setStatus(uid: string, status: AttendanceStatus) {
    if (!firebaseUser) return;
    await markAttendance(session.sessionId, uid, departmentOf(uid), status, firebaseUser.uid);
  }

  async function handleImportAttendance(entries: { studentId: string; status: AttendanceStatus }[]) {
    if (!firebaseUser) return;
    await markAttendanceBulk(session.sessionId, entries, departmentOf, firebaseUser.uid);
  }

  function toggleSelected(uid: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(uid)) next.delete(uid);
      else next.add(uid);
      return next;
    });
  }

  function toggleSelectAll() {
    setSelectedIds((prev) => (prev.size === rosterIds.length ? new Set() : new Set(rosterIds)));
  }

  async function handleMarkAllPresent() {
    if (!firebaseUser) return;
    setBulkBusy(true);
    try {
      await markAllPresent(session.sessionId, rosterIds, departmentOf, firebaseUser.uid);
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleMarkRemainingAbsent() {
    if (!firebaseUser) return;
    setBulkBusy(true);
    try {
      const already = new Set(Object.entries(attendance).filter(([, v]) => v != null).map(([uid]) => uid));
      await markRemainingAbsent(session.sessionId, rosterIds, departmentOf, already, firebaseUser.uid);
    } finally {
      setBulkBusy(false);
    }
  }

  // Marks only the checked-off students — the two buttons above cover "all"
  // and "whoever's left", but picking out a specific handful (e.g. a few
  // latecomers) still meant clicking each one's dropdown individually.
  async function handleApplyToSelected() {
    if (!firebaseUser || selectedIds.size === 0) return;
    setBulkBusy(true);
    try {
      await Promise.all(
        Array.from(selectedIds).map((uid) => markAttendance(session.sessionId, uid, departmentOf(uid), bulkStatus, firebaseUser.uid))
      );
      setSelectedIds(new Set());
    } finally {
      setBulkBusy(false);
    }
  }

  return (
    <div className="mt-2 space-y-3 rounded-lg bg-slate-50 p-3">
      <CheckInPanel session={session} />

      <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3 text-xs">
        <Badge variant="success">Present ({attendanceCounts.present})</Badge>
        <Badge variant="warning">Late ({attendanceCounts.late})</Badge>
        <Badge variant="danger">Absent ({attendanceCounts.absent})</Badge>
        {attendanceCounts.unmarked > 0 && <Badge variant="neutral">Not marked ({attendanceCounts.unmarked})</Badge>}
      </div>

      <div className="flex flex-wrap gap-2 border-t border-slate-200 pt-3">
        <Button variant="secondary" onClick={handleMarkAllPresent} loading={bulkBusy} className="!px-2 !py-1 text-xs">
          Mark all present
        </Button>
        <Button variant="secondary" onClick={handleMarkRemainingAbsent} loading={bulkBusy} className="!px-2 !py-1 text-xs">
          Mark remaining absent
        </Button>
        <Button variant="secondary" onClick={handleCopySummary} className="!px-2 !py-1 text-xs">
          <ClipboardCopy className="h-3.5 w-3.5" />
          Copy summary
        </Button>
        <ImportAttendanceForm rosterIds={rosterIds} students={students ?? []} onImport={handleImportAttendance} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
        <label className="flex items-center gap-2 text-xs font-medium text-slate-600">
          <input
            type="checkbox"
            checked={selectedIds.size > 0 && selectedIds.size === rosterIds.length}
            ref={(el) => {
              if (el) el.indeterminate = selectedIds.size > 0 && selectedIds.size < rosterIds.length;
            }}
            onChange={toggleSelectAll}
          />
          Select all ({selectedIds.size} selected)
        </label>
        {selectedIds.size > 0 && (
          <div className="flex items-center gap-2">
            <select
              value={bulkStatus}
              onChange={(e) => setBulkStatus(e.target.value as AttendanceStatus)}
              className="rounded-md border border-slate-300 px-2 py-1 text-xs focus:border-brand-500 focus:outline-none"
            >
              <option value="present">Present</option>
              <option value="absent">Absent</option>
              <option value="late">Late</option>
            </select>
            <Button variant="secondary" onClick={handleApplyToSelected} loading={bulkBusy} className="!px-2 !py-1 text-xs">
              Apply to selected
            </Button>
          </div>
        )}
      </div>

      <div className="space-y-1">
        {rosterIds.map((uid) => (
          <div key={uid} className="flex items-center justify-between gap-3 py-1 text-sm">
            <label className="flex items-center gap-2 text-slate-700">
              <input type="checkbox" checked={selectedIds.has(uid)} onChange={() => toggleSelected(uid)} />
              {nameFor(uid)}
            </label>
            <div className="flex items-center gap-2">
              {attendance[uid] && <Badge variant={ATTENDANCE_BADGE[attendance[uid] as AttendanceStatus]}>{attendance[uid]}</Badge>}
              <select
                value={attendance[uid] ?? ""}
                onChange={(e) => setStatus(uid, e.target.value as AttendanceStatus)}
                className="rounded-md border border-slate-300 px-2 py-1 text-xs focus:border-brand-500 focus:outline-none"
              >
                <option value="" disabled>
                  Mark
                </option>
                <option value="present">Present</option>
                <option value="absent">Absent</option>
                <option value="late">Late</option>
              </select>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function attendanceDotColor(status: AttendanceStatus | undefined): string {
  if (!status) return "bg-slate-300";
  if (status === "present") return "bg-emerald-500";
  if (status === "late") return "bg-amber-500";
  return "bg-red-500";
}

/** Quick lookup for the actual coordinator workflow of "a student is
 * standing in front of me, what's their attendance like" — the Training
 * Report and batch cards both require knowing which batch to look in
 * first, which this skips entirely by searching across every batch at
 * once from just a roll number or name. */
function StudentStatusLookup() {
  const { appUser } = useAuth();
  const students = useStudentsDirectory(appUser);
  const batches = useAllTrainingBatches();
  const sessions = useAllTrainingSessions();
  const attendance = useAllAttendance(appUser);
  const [query, setQuery] = useState("");
  const [selectedUid, setSelectedUid] = useState("");
  const [batchYearFilter, setBatchYearFilter] = useState<number | "">("");
  const [trainingFilter, setTrainingFilter] = useState("");

  const batchYearOptions = useMemo(
    () => Array.from(new Set((students ?? []).map((s) => s.batchYear))).sort((a, b) => b - a),
    [students]
  );
  const trainingOptions = useMemo(
    () => (batches ?? []).slice().sort((a, b) => a.name.localeCompare(b.name)),
    [batches]
  );

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || !students) return [];
    const trainingIds = trainingFilter ? new Set(batches?.find((b) => b.batchId === trainingFilter)?.studentIds ?? []) : null;
    return students
      .filter((s) => s.rollNo.toLowerCase().includes(q) || s.name.toLowerCase().includes(q))
      .filter((s) => !batchYearFilter || s.batchYear === batchYearFilter)
      .filter((s) => !trainingIds || trainingIds.has(s.uid))
      .sort((a, b) => a.rollNo.localeCompare(b.rollNo))
      .slice(0, 8);
  }, [students, query, batchYearFilter, trainingFilter, batches]);

  // Auto-shows the result once there's exactly one match, so typing a full
  // roll number is a single step — picking from the list only kicks in
  // when the search is ambiguous (matches several students).
  const selectedStudent = useMemo(() => {
    if (selectedUid) return students?.find((s) => s.uid === selectedUid) ?? null;
    if (matches.length === 1) return matches[0];
    return null;
  }, [selectedUid, matches, students]);

  const studentBatches = useMemo(() => {
    if (!selectedStudent || !batches) return [];
    const all = batches.filter((b) => b.studentIds.includes(selectedStudent.uid));
    // A specific Training filter means "show me just that one" — without
    // this, picking a training to narrow the search still mixed every
    // other batch the student happens to also be in back into the result.
    return trainingFilter ? all.filter((b) => b.batchId === trainingFilter) : all;
  }, [selectedStudent, batches, trainingFilter]);

  const loading = students === null || batches === null || sessions === null;

  return (
    <Card className="mb-4">
      <h3 className="mb-1 text-sm font-semibold text-slate-900">Student status</h3>
      <p className="mb-3 text-xs text-slate-500">
        Search a roll number or name to see their attendance at a glance — handy for a quick follow-up when a student
        comes to you directly.
      </p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <div className="relative sm:col-span-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            placeholder="Roll no or name…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedUid("");
            }}
            className={`${inputClass} pl-9`}
          />
        </div>
        <select
          value={batchYearFilter}
          onChange={(e) => {
            setBatchYearFilter(e.target.value ? Number(e.target.value) : "");
            setSelectedUid("");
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
        <select
          value={trainingFilter}
          onChange={(e) => {
            setTrainingFilter(e.target.value);
            setSelectedUid("");
          }}
          className={inputClass}
        >
          <option value="">All trainings</option>
          {trainingOptions.map((b) => (
            <option key={b.batchId} value={b.batchId}>
              {b.name}
            </option>
          ))}
        </select>
      </div>

      {query.trim() !== "" && (
        <>
          {loading ? (
            <p className="mt-2 text-sm text-slate-400">Loading…</p>
          ) : matches.length === 0 ? (
            <p className="mt-2 text-sm text-slate-400">No matching student.</p>
          ) : !selectedStudent && matches.length > 1 ? (
            <ul className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200">
              {matches.map((s) => (
                <li key={s.studentId}>
                  <button
                    type="button"
                    onClick={() => setSelectedUid(s.uid)}
                    className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-sm hover:bg-slate-50"
                  >
                    <span className="font-medium text-slate-800">{s.rollNo}</span>
                    <span className="truncate text-slate-500">{s.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : selectedStudent ? (
            <div className="mt-3 space-y-3">
              <p className="flex items-center gap-1.5 text-sm font-medium text-slate-800">
                {selectedStudent.rollNo} — {selectedStudent.name}
                {selectedStudent.pgProgram && <Badge variant="neutral">PG</Badge>}
              </p>
              {studentBatches.length === 0 ? (
                <p className="text-sm text-slate-400">Not part of any training batch.</p>
              ) : (
                studentBatches.map((batch) => {
                  const batchSessions = (sessions ?? [])
                    .filter((sess) => sess.batchId === batch.batchId && sess.date <= Date.now())
                    .sort((a, b) => a.date - b.date);
                  const attended = batchSessions.filter((sess) => {
                    const status = attendance[sess.sessionId]?.[selectedStudent.uid]?.status;
                    return status === "present" || status === "late";
                  }).length;
                  const pct = batchSessions.length > 0 ? Math.round((attended / batchSessions.length) * 100) : null;
                  return (
                    <div key={batch.batchId} className="rounded-lg bg-slate-50 p-3">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <p className="text-sm font-medium text-slate-700">{batch.name}</p>
                        {pct !== null && (
                          <Badge variant={pct >= 75 ? "success" : pct >= 50 ? "warning" : "danger"}>
                            {attended}/{batchSessions.length} ({pct}%)
                          </Badge>
                        )}
                      </div>
                      {batchSessions.length === 0 ? (
                        <p className="text-xs text-slate-400">No sessions held yet.</p>
                      ) : (
                        <div className="flex flex-wrap items-end gap-x-2 gap-y-2">
                          {batchSessions.map((sess) => {
                            const status = attendance[sess.sessionId]?.[selectedStudent.uid]?.status;
                            return (
                              <div
                                key={sess.sessionId}
                                className="flex flex-col items-center gap-1"
                                title={`${new Date(sess.date).toLocaleDateString(undefined, { day: "numeric", month: "short" })} — ${status ?? "not marked"}`}
                              >
                                <span className="text-[10px] leading-none text-slate-400">
                                  {new Date(sess.date).toLocaleDateString(undefined, { day: "numeric", month: "short" })}
                                </span>
                                <span className={`h-2.5 w-2.5 rounded-full ${attendanceDotColor(status)}`} />
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          ) : null}
        </>
      )}
    </Card>
  );
}

function BatchCard({ batch, canManageSchedule }: { batch: TrainingBatch; canManageSchedule: boolean }) {
  const allSessions = useAllTrainingSessions();
  const sessions = useMemo(
    () => (allSessions ?? []).filter((s) => s.batchId === batch.batchId).sort((a, b) => a.date - b.date),
    [allSessions, batch.batchId]
  );
  const status = useMemo(() => getBatchStatus(batch.batchId, allSessions ?? []), [batch.batchId, allSessions]);
  const allAssessments = useAllTrainingAssessments();
  const assessments = useMemo(
    () => (allAssessments ?? []).filter((a) => a.batchId === batch.batchId).sort((a, b) => b.date - a.date),
    [allAssessments, batch.batchId]
  );
  const assessmentIds = useMemo(() => assessments.map((a) => a.assessmentId), [assessments]);
  const averagesByAssessment = useBatchAssessmentAverages(assessmentIds);
  // Oldest-to-newest for the trend chart (the list above stays newest-first
  // — that's the natural reading order for "what's the latest one"), same
  // convention as the SGPA trend chart on Mentor Tools.
  const assessmentTrendPoints = useMemo(() => {
    return assessments
      .slice()
      .sort((a, b) => a.date - b.date)
      .filter((a) => (averagesByAssessment[a.assessmentId]?.attempted ?? 0) > 0)
      .map((a) => ({
        key: a.assessmentId,
        label: new Date(a.date).toLocaleDateString(undefined, { day: "numeric", month: "short" }),
        value: Math.round((averagesByAssessment[a.assessmentId]!.average / a.maxScore) * 100),
      }));
  }, [assessments, averagesByAssessment]);
  const [addingSession, setAddingSession] = useState(false);
  const [addingRecurring, setAddingRecurring] = useState(false);
  const [addingAssessment, setAddingAssessment] = useState(false);
  const [openSessionId, setOpenSessionId] = useState<string | null>(null);
  const [openAssessmentId, setOpenAssessmentId] = useState<string | null>(null);
  const [editingBatch, setEditingBatch] = useState(false);
  const [deletingBatch, setDeletingBatch] = useState(false);
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [deletingSessionId, setDeletingSessionId] = useState<string | null>(null);
  const [editingAssessmentId, setEditingAssessmentId] = useState<string | null>(null);
  const [deletingAssessmentId, setDeletingAssessmentId] = useState<string | null>(null);
  const [dateFilter, setDateFilter] = useState("");
  // Sessions/attendance collapsed by default — every batch card used to
  // dump its full session list open at once, which is a lot to scroll past
  // just to see which trainings exist; click a batch to see its schedule.
  const [expanded, setExpanded] = useState(false);

  // A multi-day batch (see RecurringSessionForm — morning + evening across a
  // date range) used to dump every session into one flat list, which reads
  // fine for a single day but turns unscannable once there's a week's worth.
  // Group by calendar day instead, with a filter to jump straight to one.
  const dateKey = (ts: number) => new Date(ts).toDateString();
  // Most recent date first in the dropdown — sessions itself stays
  // ascending (the natural reading order once expanded below), so this
  // sorts its own copy rather than relying on insertion order.
  const dateOptions = useMemo(() => {
    const firstSeenAt = new Map<string, number>();
    for (const s of sessions) {
      const key = dateKey(s.date);
      if (!firstSeenAt.has(key)) firstSeenAt.set(key, s.date);
    }
    return Array.from(firstSeenAt.keys()).sort((a, b) => firstSeenAt.get(b)! - firstSeenAt.get(a)!);
  }, [sessions]);
  const visibleSessions = useMemo(
    () => (dateFilter ? sessions.filter((s) => dateKey(s.date) === dateFilter) : sessions),
    [sessions, dateFilter]
  );
  const sessionsByDate = useMemo(() => {
    const groups: { dateKey: string; date: number; sessions: TrainingSession[] }[] = [];
    for (const s of visibleSessions) {
      const key = dateKey(s.date);
      const last = groups[groups.length - 1];
      if (last && last.dateKey === key) last.sessions.push(s);
      else groups.push({ dateKey: key, date: s.date, sessions: [s] });
    }
    return groups;
  }, [visibleSessions]);

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <button type="button" onClick={() => setExpanded((v) => !v)} className="flex flex-1 items-start gap-2 text-left">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-base font-semibold text-slate-900">{batch.name}</h3>
              <Badge variant={BATCH_STATUS_BADGE[status]}>{status}</Badge>
            </div>
            <p className="text-sm capitalize text-slate-500">
              {batch.skillTrack.replace("_", " ")} · {departmentsOf(batch).join(" + ")} · {batch.batchYear} · {batch.studentIds.length} students
              {" · "}
              {sessions.length} session{sessions.length === 1 ? "" : "s"}
            </p>
          </div>
          {expanded ? (
            <ChevronUp className="mt-1 h-4 w-4 shrink-0 text-slate-400" />
          ) : (
            <ChevronDown className="mt-1 h-4 w-4 shrink-0 text-slate-400" />
          )}
        </button>
        {canManageSchedule && (
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => setAddingRecurring((v) => !v)}>
              <CalendarPlus className="h-4 w-4" />
              Daily Sessions
            </Button>
            <Button variant="secondary" onClick={() => setAddingSession((v) => !v)}>
              <Plus className="h-4 w-4" />
              Session
            </Button>
            <Button variant="secondary" onClick={() => setAddingAssessment((v) => !v)}>
              <Plus className="h-4 w-4" />
              Assessment
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setDeletingBatch(false);
                setEditingBatch((v) => !v);
              }}
              className="!px-2"
              title="Edit batch"
            >
              <Pencil className="h-4 w-4" />
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setEditingBatch(false);
                setDeletingBatch((v) => !v);
              }}
              className="!px-2 text-red-600"
              title="Delete batch"
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        )}
      </div>

      {canManageSchedule && editingBatch && <EditBatchForm batch={batch} onDone={() => setEditingBatch(false)} />}
      {canManageSchedule && deletingBatch && (
        <DeleteBatchConfirm
          batchId={batch.batchId}
          sessionIds={sessions.map((s) => s.sessionId)}
          assessmentIds={assessments.map((a) => a.assessmentId)}
          onDone={() => setDeletingBatch(false)}
          onCancel={() => setDeletingBatch(false)}
        />
      )}

      {canManageSchedule && addingRecurring && (
        <RecurringSessionForm batchId={batch.batchId} onDone={() => setAddingRecurring(false)} />
      )}
      {canManageSchedule && addingSession && (
        <CreateSessionForm batchId={batch.batchId} onDone={() => setAddingSession(false)} />
      )}
      {canManageSchedule && addingAssessment && (
        <CreateAssessmentForm batchId={batch.batchId} departments={departmentsOf(batch)} onDone={() => setAddingAssessment(false)} />
      )}

      {expanded && (
        <div className="mt-4">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Assessments{assessments.length > 0 && ` (${assessments.length})`}
          </h4>
          {assessmentTrendPoints.length >= 2 && (
            <div className="mt-2 rounded-lg bg-white p-3 ring-1 ring-slate-200">
              <p className="mb-1 text-xs font-medium uppercase tracking-wide text-slate-500">Average score trend</p>
              <TrendLineChart data={assessmentTrendPoints} height={160} />
            </div>
          )}
          {assessments.length === 0 ? (
            <p className="mt-2 text-sm text-slate-500">No assessments logged yet.</p>
          ) : (
            <ul className="mt-1 divide-y divide-slate-100">
              {assessments.map((assessment) => (
                <li key={assessment.assessmentId} className="py-2.5">
                  <div className="flex w-full items-center justify-between gap-3 text-sm">
                    <button
                      onClick={() => setOpenAssessmentId((prev) => (prev === assessment.assessmentId ? null : assessment.assessmentId))}
                      className="flex flex-1 items-center justify-between gap-3 text-left"
                    >
                      <div>
                        <p className="font-medium text-slate-800">{assessment.name}</p>
                        <p className="text-xs text-slate-500">
                          {new Date(assessment.date).toLocaleDateString()} · out of {assessment.maxScore}
                        </p>
                      </div>
                      <span className="text-xs font-medium text-brand-700">
                        {openAssessmentId === assessment.assessmentId ? "Hide scores" : "Enter scores"}
                      </span>
                    </button>
                    {canManageSchedule && (
                      <div className="flex shrink-0 gap-1">
                        <button
                          type="button"
                          title="Edit assessment"
                          onClick={() => {
                            setDeletingAssessmentId(null);
                            setEditingAssessmentId((prev) => (prev === assessment.assessmentId ? null : assessment.assessmentId));
                          }}
                          className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Delete assessment"
                          onClick={() => {
                            setEditingAssessmentId(null);
                            setDeletingAssessmentId((prev) => (prev === assessment.assessmentId ? null : assessment.assessmentId));
                          }}
                          className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                  {editingAssessmentId === assessment.assessmentId && (
                    <EditAssessmentForm assessment={assessment} onDone={() => setEditingAssessmentId(null)} />
                  )}
                  {deletingAssessmentId === assessment.assessmentId && (
                    <DeleteAssessmentConfirm
                      assessmentId={assessment.assessmentId}
                      onDone={() => setDeletingAssessmentId(null)}
                      onCancel={() => setDeletingAssessmentId(null)}
                    />
                  )}
                  {openAssessmentId === assessment.assessmentId && <AssessmentScoreRoster assessment={assessment} batch={batch} />}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {expanded && (
        <div className="mt-4 border-t border-slate-200 pt-4">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Sessions{sessions.length > 0 && ` (${sessions.length})`}
          </h4>
          {sessions.length === 0 ? (
            <p className="mt-2 text-sm text-slate-500">No sessions scheduled yet.</p>
          ) : (
            <>
              {dateOptions.length > 1 && (
                <select
                  value={dateFilter}
                  onChange={(e) => setDateFilter(e.target.value)}
                  className="mt-3 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                >
                  <option value="">All dates ({sessions.length} sessions)</option>
                  {dateOptions.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              )}

              {sessionsByDate.map((group) => (
                <div key={group.dateKey} className="mt-4">
                  <h5 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    {new Date(group.date).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" })}
                  </h5>
                  <ul className="mt-1 divide-y divide-slate-100">
                    {group.sessions.map((session) => (
                      <li key={session.sessionId} className="py-2.5">
                        <div className="flex w-full items-center justify-between gap-3 text-sm">
                          <button
                            onClick={() => setOpenSessionId((prev) => (prev === session.sessionId ? null : session.sessionId))}
                            className="flex flex-1 items-center justify-between gap-3 text-left"
                          >
                            <div>
                              <p className="font-medium text-slate-800">{session.topic}</p>
                              <p className="text-xs text-slate-500">
                                {session.startTime}–{session.endTime} · {session.mode}
                              </p>
                            </div>
                            <span className="text-xs font-medium text-brand-700">
                              {openSessionId === session.sessionId ? "Hide roster" : "Mark attendance"}
                            </span>
                          </button>
                          {canManageSchedule && (
                            <div className="flex shrink-0 gap-1">
                              <button
                                type="button"
                                title="Edit session"
                                onClick={() => {
                                  setDeletingSessionId(null);
                                  setEditingSessionId((prev) => (prev === session.sessionId ? null : session.sessionId));
                                }}
                                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                title="Delete session"
                                onClick={() => {
                                  setEditingSessionId(null);
                                  setDeletingSessionId((prev) => (prev === session.sessionId ? null : session.sessionId));
                                }}
                                className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                        {editingSessionId === session.sessionId && (
                          <EditSessionForm session={session} onDone={() => setEditingSessionId(null)} />
                        )}
                        {deletingSessionId === session.sessionId && (
                          <DeleteSessionConfirm
                            sessionId={session.sessionId}
                            onDone={() => setDeletingSessionId(null)}
                            onCancel={() => setDeletingSessionId(null)}
                          />
                        )}
                        {openSessionId === session.sessionId && <AttendanceRoster session={session} batch={batch} />}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </>
          )}
        </div>
      )}
    </Card>
  );
}

const SCHEDULE_MANAGER_ROLES = ["coordinator", "hod", "dean", "principal", "cpo", "admin"];

type BatchStatus = "ongoing" | "completed";

const BATCH_STATUS_BADGE: Record<BatchStatus, BadgeVariant> = {
  ongoing: "warning",
  completed: "success",
};

/** Derived, not stored — a batch has no status field of its own. A batch
 * with no sessions yet counts as "ongoing" (about to start, not finished);
 * otherwise it's "completed" once every session's date has passed, judged
 * against the start of today so a session scheduled for later today still
 * counts as ongoing. */
function getBatchStatus(batchId: string, sessions: TrainingSession[]): BatchStatus {
  const batchSessions = sessions.filter((s) => s.batchId === batchId);
  if (batchSessions.length === 0) return "ongoing";
  const latest = Math.max(...batchSessions.map((s) => s.date));
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  return latest < todayStart.getTime() ? "completed" : "ongoing";
}

export default function StaffTraining() {
  const { appUser } = useAuth();
  const canManageSchedule = !!appUser && SCHEDULE_MANAGER_ROLES.includes(appUser.role);
  const batches = useAllTrainingBatches();
  const sessions = useAllTrainingSessions();
  const [creating, setCreating] = useState(false);
  const [batchYearFilter, setBatchYearFilter] = useState<number | "">("");
  const [skillTrackFilter, setSkillTrackFilter] = useState<SkillTrack | "">("");
  const [statusFilter, setStatusFilter] = useState<BatchStatus | "">("");
  const [deptFilter, setDeptFilter] = useState<Department | "">("");

  const batchYearOptions = useMemo(
    () => Array.from(new Set((batches ?? []).map((b) => b.batchYear))).sort((a, b) => a - b),
    [batches]
  );
  const skillTrackOptions = useMemo(
    () => Array.from(new Set((batches ?? []).map((b) => b.skillTrack))).sort((a, b) => a.localeCompare(b)),
    [batches]
  );
  // Training batches are globally readable (see useAllTrainingBatches'
  // doc comment), so a dept-scoped coordinator/HOD sees every department
  // mixed together here, same as before this filter existed — but now
  // that more than one department actually has batches, narrowing to one
  // is worth having for everyone, not gated to institution roles the way
  // Offers/Internships' version is (those two are already dept-scoped at
  // the data layer, so their dropdown only shows up for admin/cpo/dean).
  const deptOptions = useMemo(
    () => Array.from(new Set((batches ?? []).map((b) => b.department))).sort((a, b) => a.localeCompare(b)),
    [batches]
  );
  const statusByBatchId = useMemo(() => {
    if (!batches || !sessions) return null;
    return Object.fromEntries(batches.map((b) => [b.batchId, getBatchStatus(b.batchId, sessions)]));
  }, [batches, sessions]);
  const filteredBatches = useMemo(() => {
    if (!batches || !statusByBatchId) return null;
    return batches
      .filter((b) => !batchYearFilter || b.batchYear === batchYearFilter)
      .filter((b) => !skillTrackFilter || b.skillTrack === skillTrackFilter)
      .filter((b) => !statusFilter || statusByBatchId[b.batchId] === statusFilter)
      .filter((b) => !deptFilter || b.department === deptFilter)
      // Ongoing first, then completed — a coordinator cares about what's
      // currently running before what's already wrapped up.
      .sort((a, b) => {
        const rank = (id: string) => (statusByBatchId[id] === "ongoing" ? 0 : 1);
        return rank(a.batchId) - rank(b.batchId);
      });
  }, [batches, statusByBatchId, batchYearFilter, skillTrackFilter, statusFilter, deptFilter]);

  return (
    <div>
      <PageHeader
        title="Training"
        subtitle={
          batches && filteredBatches && filteredBatches.length !== batches.length
            ? `${filteredBatches.length} of ${batches.length} batch(es)`
            : "Batches, sessions, and attendance."
        }
        icon={BookOpen}
        gradient="from-amber-500 to-orange-600"
        action={
          <div className="flex gap-2">
            <Link to="/staff/attendance-report">
              <Button variant="secondary">
                <BarChart3 className="h-4 w-4" />
                Attendance Report
              </Button>
            </Link>
            {canManageSchedule && !creating && (
              <Button onClick={() => setCreating(true)}>
                <Plus className="h-4 w-4" />
                New Batch
              </Button>
            )}
          </div>
        }
      />

      <StudentStatusLookup />

      {canManageSchedule && creating && (
        <Card className="mb-6">
          <h3 className="mb-4 text-base font-semibold text-slate-900">New training batch</h3>
          <CreateBatchForm onDone={() => setCreating(false)} />
        </Card>
      )}

      {batches !== null && batches.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-2">
          {batchYearOptions.length > 0 && (
            <select
              value={batchYearFilter}
              onChange={(e) => setBatchYearFilter(e.target.value ? Number(e.target.value) : "")}
              className={`${inputClass} sm:w-44`}
            >
              <option value="">All batches</option>
              {batchYearOptions.map((y) => (
                <option key={y} value={y}>
                  Batch {y}
                </option>
              ))}
            </select>
          )}
          {skillTrackOptions.length > 0 && (
            <select
              value={skillTrackFilter}
              onChange={(e) => setSkillTrackFilter(e.target.value as SkillTrack | "")}
              className={`${inputClass} sm:w-44`}
            >
              <option value="">All trainings</option>
              {skillTrackOptions.map((t) => (
                <option key={t} value={t} className="capitalize">
                  {t.replace("_", " ")}
                </option>
              ))}
            </select>
          )}
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as BatchStatus | "")}
            className={`${inputClass} sm:w-44`}
          >
            <option value="">All statuses</option>
            <option value="ongoing">Ongoing</option>
            <option value="completed">Completed</option>
          </select>
          {deptOptions.length > 1 && (
            <select
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value as Department | "")}
              className={`${inputClass} sm:w-44`}
            >
              <option value="">All departments</option>
              {deptOptions.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          )}
        </div>
      )}

      {batches === null && <Skeleton className="h-40" />}
      {batches !== null && batches.length === 0 && !creating && (
        <EmptyState icon={BookOpen} title="No training batches yet" />
      )}
      {batches !== null && batches.length > 0 && filteredBatches !== null && filteredBatches.length === 0 && (
        <EmptyState icon={BookOpen} title="No training batches match your filters" />
      )}

      <div className="space-y-4">
        {filteredBatches?.map((b) => (
          <BatchCard key={b.batchId} batch={b} canManageSchedule={canManageSchedule} />
        ))}
      </div>
    </div>
  );
}
