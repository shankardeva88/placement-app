import { useEffect, useMemo, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, BadgeCheck, ChevronDown, ChevronUp, ExternalLink, Pencil, Power, Trash2, User } from "lucide-react";
import { ref, onValue } from "firebase/database";
import { db } from "../../firebase/config";
import { DB_NODES } from "@placement-app/types";
import type { ApplicationStatus, Department, Drive, EntranceExamType, Gender, MentorMapping, MockEvaluation, PgProgram, Student } from "@placement-app/types";
import { PG_PROGRAMS_BY_DEPARTMENT } from "@placement-app/types";
import { useAuth } from "../../auth/AuthContext";
import { setStudentVerified, updateStudentProfile, setStudentActive, removeStudent } from "../../lib/studentsDirectoryLib";
import type { StudentProfileUpdate } from "../../lib/studentsDirectoryLib";
import { useAllApplications, effectivePlacementStatus } from "../../lib/applicantsLib";
import { useAllOffers } from "../../lib/offersManagementLib";
import { useIndexedList } from "../../lib/mentorProgressLib";
import { useModulesByIds } from "../../lib/mockEvaluationLib";
import { useAllTrainingBatches, useAllTrainingSessions, useAllAttendance } from "../../lib/trainingManagementLib";
import { useDeptScopedCollection } from "../../lib/useDeptScopedCollection";
import { useMentorDirectory } from "../../lib/drivePrepLib";
import { useToast } from "../../components/ui/Toast";
import { Card } from "../../components/ui/Card";
import { Badge } from "../../components/ui/Badge";
import type { BadgeVariant } from "../../components/ui/Badge";
import { RoundProgress } from "../../components/RoundProgress";
import { MockEvaluationModuleCard } from "../../components/MockEvaluationModuleCard";
import { Button } from "../../components/ui/Button";
import { Skeleton } from "../../components/ui/Skeleton";
import { PageHeader } from "../../components/ui/PageHeader";
import { Avatar } from "../../components/ui/Avatar";

// Same formatting as the "Recently updated" note on Students.tsx.
function formatRelativeTime(ts: number): string {
  const diffMs = Date.now() - ts;
  const minutes = Math.floor(diffMs / (60 * 1000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(ts).toLocaleDateString();
}

// undefined (never answered) stays undefined so Field's own "—" fallback
// applies, instead of this printing "No" for a question nobody's answered.
function yesNo(value: boolean | undefined): string | undefined {
  if (value == null) return undefined;
  return value ? "Yes" : "No";
}

// Same colouring as the Training page's own Student Status lookup and the
// student/mentor attendance strips.
function attendanceDotColor(status: "present" | "absent" | "late" | undefined): string {
  if (!status) return "bg-slate-300";
  if (status === "present") return "bg-emerald-500";
  if (status === "late") return "bg-amber-500";
  return "bg-red-500";
}

const CAN_MANAGE_ROLES = ["coordinator", "hod", "dean", "principal", "cpo", "admin"];
const DEPARTMENTS: Department[] = ["CSE", "ECE", "EEE", "MECH", "CIVIL", "IT", "AI&ML", "AI&DS", "CS&BS", "OTHER"];
const GENDERS: Gender[] = ["male", "female", "other", "prefer_not_to_say"];
const ENTRANCE_TYPES: EntranceExamType[] = ["EAMCET", "ECET"];

const APPLICATION_STATUS_BADGE: Record<ApplicationStatus, BadgeVariant> = {
  applied: "brand",
  shortlisted: "brand",
  in_round: "warning",
  selected: "success",
  rejected: "danger",
  withdrawn: "neutral",
};

const inputClass =
  "w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500";
const labelClass = "mb-1 block text-xs font-medium text-slate-600";

function formatDay(ts: number): string {
  return new Date(ts).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

function EditStudentForm({ student, uid, onDone }: { student: Student; uid: string; onDone: () => void }) {
  const { showToast } = useToast();
  const [form, setForm] = useState({
    rollNo: student.rollNo,
    name: student.name,
    department: student.department,
    pgProgram: student.pgProgram ?? ("" as PgProgram | ""),
    batchYear: student.batchYear,
    cgpa: student.cgpa,
    activeBacklogs: student.activeBacklogs,
    currentSemester: student.currentSemester,
    gender: student.gender ?? "prefer_not_to_say",
    studentPhone: student.studentPhone ?? "",
    personalEmail: student.personalEmail ?? "",
    dateOfBirth: student.dateOfBirth ? new Date(student.dateOfBirth).toISOString().slice(0, 10) : "",
    tenthPercentage: student.tenthPercentage ?? "",
    tenthYearOfPassing: student.tenthYearOfPassing ?? "",
    twelfthPercentage: student.twelfthPercentage ?? "",
    twelfthYearOfPassing: student.twelfthYearOfPassing ?? "",
    entranceType: student.entranceType ?? "",
    entranceRank: student.entranceRank ?? "",
    resumeUrl: student.resumeUrl ?? "",
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      // null, not undefined, for a blank optional field — Firebase's update()
      // throws synchronously on an `undefined` property value (silently
      // failing the WHOLE save, every field including ones that did have a
      // value, not just the blank one) whereas `null` is its valid way to
      // clear a field. See the StudentProfileUpdate doc comment.
      const updates: StudentProfileUpdate = {
        rollNo: form.rollNo,
        name: form.name,
        department: form.department,
        pgProgram: form.pgProgram || null,
        batchYear: form.batchYear,
        cgpa: form.cgpa,
        activeBacklogs: form.activeBacklogs,
        currentSemester: form.currentSemester,
        gender: form.gender,
        studentPhone: form.studentPhone || null,
        personalEmail: form.personalEmail || null,
        dateOfBirth: form.dateOfBirth ? new Date(form.dateOfBirth).getTime() : null,
        tenthPercentage: form.tenthPercentage === "" ? null : Number(form.tenthPercentage),
        tenthYearOfPassing: form.tenthYearOfPassing === "" ? null : Number(form.tenthYearOfPassing),
        twelfthPercentage: form.twelfthPercentage === "" ? null : Number(form.twelfthPercentage),
        twelfthYearOfPassing: form.twelfthYearOfPassing === "" ? null : Number(form.twelfthYearOfPassing),
        entranceType: (form.entranceType || null) as EntranceExamType | null,
        entranceRank: form.entranceRank.trim() || null,
        resumeUrl: form.resumeUrl || null,
      };
      await updateStudentProfile(uid, updates);
      showToast("Profile updated");
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Card className="mb-4">
      <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">Edit roster info</h3>
      <form onSubmit={handleSubmit} className="space-y-3">
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <div>
            <label className={labelClass}>Roll number</label>
            <input required value={form.rollNo} onChange={(e) => set("rollNo", e.target.value)} className={inputClass} />
          </div>
          <div>
            <label className={labelClass}>Name</label>
            <input required value={form.name} onChange={(e) => set("name", e.target.value)} className={inputClass} />
          </div>
          <div>
            <label className={labelClass}>Department</label>
            <select
              value={form.department}
              onChange={(e) => {
                set("department", e.target.value as Department);
                set("pgProgram", "");
              }}
              className={inputClass}
            >
              {DEPARTMENTS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>
          {(PG_PROGRAMS_BY_DEPARTMENT[form.department] ?? []).length > 0 && (
            <div>
              <label className={labelClass}>Program</label>
              <select value={form.pgProgram} onChange={(e) => set("pgProgram", e.target.value as PgProgram | "")} className={inputClass}>
                <option value="">UG — B.Tech {form.department}</option>
                {(PG_PROGRAMS_BY_DEPARTMENT[form.department] ?? []).map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className={labelClass}>Batch year</label>
            <input type="number" value={form.batchYear} onChange={(e) => set("batchYear", Number(e.target.value))} className={inputClass} />
          </div>
          <div>
            <label className={labelClass}>CGPA</label>
            <input type="number" step="0.01" min={0} max={10} value={form.cgpa} onChange={(e) => set("cgpa", Number(e.target.value))} className={inputClass} />
          </div>
          <div>
            <label className={labelClass}>Active backlogs</label>
            <input type="number" min={0} value={form.activeBacklogs} onChange={(e) => set("activeBacklogs", Number(e.target.value))} className={inputClass} />
          </div>
          <div>
            <label className={labelClass}>Current semester</label>
            <input
              type="number"
              min={1}
              max={12}
              value={form.currentSemester}
              onChange={(e) => set("currentSemester", Number(e.target.value))}
              className={inputClass}
            />
          </div>
          <div>
            <label className={labelClass}>Gender</label>
            <select value={form.gender} onChange={(e) => set("gender", e.target.value as Gender)} className={inputClass}>
              {GENDERS.map((g) => (
                <option key={g} value={g}>
                  {g.replace("_", " ")}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelClass}>Date of birth</label>
            <input type="date" value={form.dateOfBirth} onChange={(e) => set("dateOfBirth", e.target.value)} className={inputClass} />
          </div>
          <div>
            <label className={labelClass}>Phone</label>
            <input value={form.studentPhone} onChange={(e) => set("studentPhone", e.target.value)} className={inputClass} />
          </div>
          <div>
            <label className={labelClass}>Personal email</label>
            <input type="email" value={form.personalEmail} onChange={(e) => set("personalEmail", e.target.value)} className={inputClass} />
          </div>
          <div>
            <label className={labelClass}>10th %</label>
            <input type="number" step="0.01" value={form.tenthPercentage} onChange={(e) => set("tenthPercentage", e.target.value)} className={inputClass} />
          </div>
          <div>
            <label className={labelClass}>10th year</label>
            <input type="number" value={form.tenthYearOfPassing} onChange={(e) => set("tenthYearOfPassing", e.target.value)} className={inputClass} />
          </div>
          <div>
            <label className={labelClass}>12th %</label>
            <input type="number" step="0.01" value={form.twelfthPercentage} onChange={(e) => set("twelfthPercentage", e.target.value)} className={inputClass} />
          </div>
          <div>
            <label className={labelClass}>12th year</label>
            <input type="number" value={form.twelfthYearOfPassing} onChange={(e) => set("twelfthYearOfPassing", e.target.value)} className={inputClass} />
          </div>
          <div>
            <label className={labelClass}>Entrance type</label>
            <select value={form.entranceType} onChange={(e) => set("entranceType", e.target.value as EntranceExamType | "")} className={inputClass}>
              <option value="">Select</option>
              {ENTRANCE_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelClass}>Entrance rank</label>
            <input
              type="text"
              placeholder="e.g. 12345, SPOT, or BCAT"
              value={form.entranceRank}
              onChange={(e) => set("entranceRank", e.target.value)}
              className={inputClass}
            />
          </div>
          <div className="sm:col-span-2">
            <label className={labelClass}>Resume link</label>
            <input type="url" value={form.resumeUrl} onChange={(e) => set("resumeUrl", e.target.value)} className={inputClass} />
          </div>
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
    </Card>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-slate-500">{label}</dt>
      <dd className="font-medium text-slate-900">{children || "—"}</dd>
    </div>
  );
}

function SectionCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card className="mb-4">
      <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">{title}</h3>
      <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">{children}</dl>
    </Card>
  );
}

// Training Attendance and Applications can both run long (every batch's
// full session history, every drive a student has ever applied to) on a
// page that's already a long scroll of sections — collapsed by default so
// a coordinator isn't forced past a wall of day-strips/round-progress just
// to reach Offers/Mock Interview Performance below.
function CollapsibleCard({
  title,
  badge,
  defaultExpanded = false,
  children,
}: {
  title: string;
  badge?: ReactNode;
  defaultExpanded?: boolean;
  children: ReactNode;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  return (
    <Card className="mb-4">
      <button type="button" onClick={() => setExpanded((v) => !v)} className="flex w-full items-center justify-between gap-4 text-left">
        <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-500">{title}</h3>
        <div className="flex shrink-0 items-center gap-2">
          {badge}
          {expanded ? <ChevronUp className="h-4 w-4 text-slate-400" /> : <ChevronDown className="h-4 w-4 text-slate-400" />}
        </div>
      </button>
      {expanded && <div className="mt-3">{children}</div>}
    </Card>
  );
}

export default function StudentDetail() {
  const { uid } = useParams<{ uid: string }>();
  const navigate = useNavigate();
  const { appUser } = useAuth();
  const { showToast } = useToast();
  const canManage = !!appUser && CAN_MANAGE_ROLES.includes(appUser.role);
  const [student, setStudent] = useState<Student | null | undefined>(undefined);
  const [isActive, setIsActive] = useState<boolean | null>(null);
  const allApplications = useAllApplications(appUser);
  const allOffers = useAllOffers(appUser);
  const applications = allApplications?.filter((a) => a.studentId === uid) ?? [];
  const offers = allOffers?.filter((o) => o.studentId === uid) ?? [];
  // Same effective-status basis as every other placement display in the
  // app (see effectivePlacementStatus's doc comment) — "selected" already
  // means placed, regardless of whether the offer's been accepted yet.
  const selectedDriveCount = new Set(applications.filter((a) => a.status === "selected").map((a) => a.driveId)).size;
  const allTrainingBatches = useAllTrainingBatches();
  const allTrainingSessions = useAllTrainingSessions();
  const trainingAttendance = useAllAttendance(appUser);
  const studentTrainingBatches = useMemo(
    () => (allTrainingBatches ?? []).filter((b) => uid && b.studentIds.includes(uid)),
    [allTrainingBatches, uid]
  );
  const mockEvaluations = useIndexedList<MockEvaluation>(uid, DB_NODES.mockEvaluations);
  const mockModuleIds = useMemo(
    () => Array.from(new Set((mockEvaluations ?? []).map((e) => e.moduleId))),
    [mockEvaluations]
  );
  const mockModules = useModulesByIds(mockModuleIds);
  // So "who's this student's mentor" is answered right here instead of
  // needing a trip to Mentor Tools' roster table and searching it by name.
  const mentorMappings = useDeptScopedCollection<MentorMapping>(appUser, DB_NODES.mentorMapping, DB_NODES.mentorMappingDeptIndex);
  const mentors = useMentorDirectory(appUser);
  const mentorsByUid = useMemo(() => Object.fromEntries((mentors ?? []).map((m) => [m.uid, m])), [mentors]);
  const mentorMapping = useMemo(() => (mentorMappings ?? []).find((m) => m.studentId === uid), [mentorMappings, uid]);
  const mentorName = mentorMapping ? mentorsByUid[mentorMapping.facultyId]?.name : undefined;
  const mockEvalsByModule = useMemo(() => {
    const map: Record<string, MockEvaluation[]> = {};
    for (const e of mockEvaluations ?? []) {
      map[e.moduleId] ??= [];
      map[e.moduleId].push(e);
    }
    return map;
  }, [mockEvaluations]);
  const [drives, setDrives] = useState<Record<string, Drive>>({});
  const [verifying, setVerifying] = useState(false);
  const [togglingActive, setTogglingActive] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!uid) return;
    return onValue(ref(db, `${DB_NODES.students}/${uid}`), (snap) => {
      setStudent(snap.exists() ? (snap.val() as Student) : null);
    });
  }, [uid]);

  useEffect(() => {
    if (!uid) return;
    return onValue(ref(db, `${DB_NODES.users}/${uid}/isActive`), (snap) => {
      setIsActive(snap.exists() ? (snap.val() as boolean) : true);
    });
  }, [uid]);

  useEffect(() => {
    return onValue(ref(db, DB_NODES.drives), (snap) => {
      setDrives((snap.val() as Record<string, Drive> | null) ?? {});
    });
  }, []);

  async function handleToggleVerified() {
    if (!student || !uid) return;
    setVerifying(true);
    try {
      await setStudentVerified(uid, !student.verifiedByFaculty);
      showToast(student.verifiedByFaculty ? "Verification removed" : "Profile verified");
    } finally {
      setVerifying(false);
    }
  }

  async function handleToggleActive() {
    if (!uid || isActive === null) return;
    setTogglingActive(true);
    try {
      await setStudentActive(uid, !isActive);
      showToast(isActive ? "Student deactivated" : "Student reactivated");
    } finally {
      setTogglingActive(false);
    }
  }

  async function handleDelete() {
    if (!uid) return;
    setDeleting(true);
    try {
      await removeStudent(uid);
      showToast("Student deleted");
      navigate("/staff/students");
    } finally {
      setDeleting(false);
      setConfirmingDelete(false);
    }
  }

  const semesterEntries = student?.semesterWiseSgpa
    ? Object.entries(student.semesterWiseSgpa).sort(([a], [b]) => a.localeCompare(b))
    : [];

  // faculty_mentor never had the full department directory (/staff/students
  // isn't even on their nav — see StaffShell.tsx) — they got here from
  // Mentee Info's "View Full Profile", so that's where "back" should return
  // them, not the whole-batch roster only coordinator/hod actually have.
  const isMentor = appUser?.role === "faculty_mentor";
  const backTo = isMentor ? "/staff/mentee-info" : "/staff/students";
  const backLabel = isMentor ? "Back to mentee info" : "Back to students";

  return (
    <div>
      <Link to={backTo} className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-700">
        <ArrowLeft className="h-4 w-4" />
        {backLabel}
      </Link>

      {student === undefined && <Skeleton className="h-40" />}
      {student === null && <p className="text-sm text-slate-500">Student not found, or you don't have access to this record.</p>}

      {student && (
        <>
          <div className="mb-4">
            <Avatar photoUrl={student.photoUrl} name={student.name} size="lg" />
          </div>
          <PageHeader
            title={`${student.rollNo} — ${student.name}`}
            subtitle={
              <span className="flex items-center gap-2">
                {`${student.pgProgram ?? student.department} · Batch ${student.batchYear} · Semester ${student.currentSemester}`}
                {student.pgProgram && <Badge variant="neutral">PG</Badge>}
                {isActive === false && <Badge variant="danger">Inactive</Badge>}
                {!student.verifiedByFaculty && student.verificationRequestedAt && (
                  <Badge variant="warning">Requested verification {formatRelativeTime(student.verificationRequestedAt)}</Badge>
                )}
              </span>
            }
            icon={User}
            gradient="from-emerald-500 to-teal-600"
            action={
              <div className="flex flex-wrap gap-2">
                {canManage && (
                  <Button variant="secondary" onClick={() => setEditing((v) => !v)}>
                    <Pencil className="h-4 w-4" />
                    {editing ? "Cancel edit" : "Edit"}
                  </Button>
                )}
                <Button variant={student.verifiedByFaculty ? "secondary" : "primary"} loading={verifying} onClick={handleToggleVerified}>
                  <BadgeCheck className="h-4 w-4" />
                  {student.verifiedByFaculty ? "Unverify profile" : "Verify profile"}
                </Button>
                {canManage && (
                  <Button variant={isActive === false ? "primary" : "danger"} loading={togglingActive} onClick={handleToggleActive}>
                    <Power className="h-4 w-4" />
                    {isActive === false ? "Reactivate" : "Deactivate"}
                  </Button>
                )}
                {canManage && (
                  <Button variant="danger" onClick={() => setConfirmingDelete(true)}>
                    <Trash2 className="h-4 w-4" />
                    Delete
                  </Button>
                )}
              </div>
            }
          />

          {confirmingDelete && (
            <Card className="mb-4 border-red-200 bg-red-50">
              <p className="mb-3 text-sm text-red-700">
                Permanently delete <span className="font-medium">{student.name}</span>'s account and all roster data? This
                can't be undone — the login, profile, and department listing are all removed. If this student just needs
                to lose access temporarily, use Deactivate instead.
              </p>
              <div className="flex items-center gap-2">
                <Button variant="danger" onClick={handleDelete} loading={deleting}>
                  <Trash2 className="h-4 w-4" />
                  Yes, delete permanently
                </Button>
                <Button variant="secondary" onClick={() => setConfirmingDelete(false)}>
                  Cancel
                </Button>
              </div>
            </Card>
          )}

          {editing && <EditStudentForm student={student} uid={student.uid} onDone={() => setEditing(false)} />}

          <SectionCard title="Academics">
            <Field label="Mentor">{mentorName ?? (mentorMapping ? mentorMapping.facultyId : "Not assigned")}</Field>
            <Field label="CGPA">{student.cgpa}</Field>
            <Field label="Active backlogs">{student.activeBacklogs}</Field>
            <Field label="Backlog history">{student.backlogHistory}</Field>
            <Field label="Academic gap">{student.academicGap == null ? undefined : student.academicGap ? "Yes" : "No"}</Field>
            <Field label="Placement status">
              <span className="capitalize">{effectivePlacementStatus(student, selectedDriveCount).replace("_", " ")}</span>
            </Field>
            <Field label="Verified">{student.verifiedByFaculty ? "Yes" : "No"}</Field>
            <Field label="Alumni">{student.isAlumni ? "Yes" : "No"}</Field>
            <Field label="Entrance type">{student.entranceType}</Field>
            <Field label="Entrance rank">{student.entranceRank}</Field>
          </SectionCard>

          {(student.jobPreferences || student.languageSkills) && (
            <SectionCard title="Placement preferences">
              <Field label="Willing to relocate">{yesNo(student.jobPreferences?.willingToRelocate)}</Field>
              <Field label="Preferred locations">{student.jobPreferences?.preferredLocations}</Field>
              <Field label="Willing anywhere in India">{yesNo(student.jobPreferences?.willingAnywhereInIndia)}</Field>
              <Field label="Willing night/rotational shifts">{yesNo(student.jobPreferences?.willingNightShifts)}</Field>
              <Field label="Willing to sign a bond">{yesNo(student.jobPreferences?.willingToSignBond)}</Field>
              <Field label="Max bond period">{student.jobPreferences?.maxBondPeriod}</Field>
              <Field label="Willing non-dev role">{yesNo(student.jobPreferences?.willingNonDevRole)}</Field>
              <Field label="Willing short-notice interviews">{yesNo(student.jobPreferences?.willingShortNoticeInterviews)}</Field>
              <Field label="Japanese certification">{yesNo(student.languageSkills?.japaneseCertified)}</Field>
              <Field label="Japanese proficiency">{student.languageSkills?.japaneseProficiencyLevel}</Field>
              <Field label="Other foreign languages">{student.languageSkills?.otherForeignLanguages}</Field>
            </SectionCard>
          )}

          {semesterEntries.length > 0 && (
            <SectionCard title="Semester-wise SGPA">
              {semesterEntries.map(([sem, sgpa]) => (
                <Field key={sem} label={sem.replace("sem", "Semester ")}>
                  {sgpa}
                </Field>
              ))}
            </SectionCard>
          )}

          <SectionCard title="10th / 12th / Diploma">
            <Field label="10th">
              {student.tenthPercentage != null ? `${student.tenthPercentage}%` : "—"}
              {student.tenthSchool ? ` · ${student.tenthSchool}` : ""}
              {student.tenthBoard ? ` (${student.tenthBoard})` : ""}
              {student.tenthYearOfPassing ? `, ${student.tenthYearOfPassing}` : ""}
            </Field>
            <Field label="12th">
              {student.twelfthPercentage != null ? `${student.twelfthPercentage}%` : "—"}
              {student.twelfthSchool ? ` · ${student.twelfthSchool}` : ""}
              {student.twelfthBoard ? ` (${student.twelfthBoard})` : ""}
              {student.twelfthYearOfPassing ? `, ${student.twelfthYearOfPassing}` : ""}
            </Field>
            <Field label="Diploma">
              {student.diplomaPercentage != null ? `${student.diplomaPercentage}%` : "—"}
              {student.diplomaSchool ? ` · ${student.diplomaSchool}` : ""}
              {student.diplomaBoard ? ` (${student.diplomaBoard})` : ""}
              {student.diplomaYearOfPassing ? `, ${student.diplomaYearOfPassing}` : ""}
            </Field>
          </SectionCard>

          <SectionCard title="Contact">
            <Field label="Student phone">{student.studentPhone}</Field>
            <Field label="Personal email">{student.personalEmail}</Field>
            <Field label="Alternate phone">{student.alternatePhone}</Field>
            <Field label="Parent / Guardian name">{student.parentName}</Field>
            <Field label="Parent / Guardian phone">{student.parentPhone}</Field>
          </SectionCard>

          <SectionCard title="Address">
            <Field label="Permanent address">{student.address}</Field>
            <Field label="City">{student.city}</Field>
            <Field label="State">{student.state}</Field>
            <Field label="Pincode">{student.pincode}</Field>
          </SectionCard>

          <SectionCard title="Personal details">
            <Field label="Date of birth">{student.dateOfBirth ? new Date(student.dateOfBirth).toLocaleDateString() : undefined}</Field>
            <Field label="Gender">
              <span className="capitalize">{student.gender?.replace("_", " ")}</span>
            </Field>
            <Field label="Blood group">{student.bloodGroup}</Field>
          </SectionCard>

          <Card className="mb-4">
            <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">Skills & links</h3>
            <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
              <Field label="Skills">{(student.skills ?? []).join(", ")}</Field>
              <Field label="Primary language">{student.primaryLanguage}</Field>
              {([
                ["Resume", student.resumeUrl],
                ["LinkedIn", student.linkedinUrl],
                ["GitHub", student.githubUrl],
                ["Portfolio", student.portfolioUrl],
                ["LeetCode", student.leetcodeUrl],
                ["HackerRank", student.hackerrankUrl],
                ["CodeChef", student.codechefUrl],
                ["GeeksforGeeks", student.gfgUrl],
                ["Vedic.dev", student.vedicDevUrl],
              ] as const).map(([label, url]) => (
                <div key={label}>
                  <dt className="text-slate-500">{label}</dt>
                  <dd className="font-medium text-slate-900">
                    {url ? (
                      <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-brand-700 hover:underline">
                        View <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : (
                      "—"
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          </Card>

          {(student.certifications ?? []).length > 0 && (
            <Card className="mb-4">
              <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">Certifications</h3>
              <ul className="divide-y divide-slate-100">
                {(student.certifications ?? []).map((cert, i) => (
                  <li key={i} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <span className="font-medium text-slate-800">{cert.name}</span>
                    {cert.url && (
                      <a href={cert.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-brand-700 hover:underline">
                        View <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {(student.projects ?? []).length > 0 && (
            <Card className="mb-4">
              <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">Projects</h3>
              <ul className="divide-y divide-slate-100">
                {(student.projects ?? []).map((proj, i) => (
                  <li key={i} className="py-2 text-sm">
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-medium text-slate-800">{proj.title}</span>
                      {proj.url && (
                        <a href={proj.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-brand-700 hover:underline">
                          View <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                    {proj.description && <p className="mt-0.5 text-slate-600">{proj.description}</p>}
                    {proj.techUsed && <p className="mt-0.5 text-xs text-slate-500">{proj.techUsed}</p>}
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card className="mb-4">
            <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">Trainings</h3>
            {Object.keys(student.trainings ?? {}).length === 0 ? (
              <p className="text-sm text-slate-500">None recorded yet.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {Object.entries(student.trainings ?? {}).map(([name, label]) => (
                  <Badge key={name} variant="success" title={label}>
                    {name}
                  </Badge>
                ))}
              </div>
            )}
          </Card>

          <CollapsibleCard
            title="Training Attendance"
            badge={
              studentTrainingBatches.length > 0 && (
                <Badge variant="neutral">
                  {studentTrainingBatches.length} batch{studentTrainingBatches.length === 1 ? "" : "es"}
                </Badge>
              )
            }
          >
            {allTrainingBatches === null || allTrainingSessions === null ? (
              <p className="text-sm text-slate-500">Loading…</p>
            ) : studentTrainingBatches.length === 0 ? (
              <p className="text-sm text-slate-500">Not part of any training batch.</p>
            ) : (
              <div className="space-y-3">
                {studentTrainingBatches.map((batch) => {
                  const batchSessions = allTrainingSessions
                    .filter((sess) => sess.batchId === batch.batchId && sess.date <= Date.now())
                    .sort((a, b) => a.date - b.date);
                  const attended = batchSessions.filter((sess) => {
                    const status = trainingAttendance[sess.sessionId]?.[uid as string]?.status;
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
                            const status = trainingAttendance[sess.sessionId]?.[uid as string]?.status;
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
                })}
              </div>
            )}
          </CollapsibleCard>

          <CollapsibleCard
            title="Applications"
            badge={applications.length > 0 && <Badge variant="neutral">{applications.length}</Badge>}
          >
            {applications.length === 0 ? (
              <p className="text-sm text-slate-500">No applications yet.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {applications.map((a) => (
                  <li key={a.applicationId} className="space-y-2 py-2.5 text-sm">
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-medium text-slate-800">{drives[a.driveId]?.companyName ?? a.driveId}</span>
                      <Badge variant={APPLICATION_STATUS_BADGE[a.status]}>{a.status.replace("_", " ")}</Badge>
                    </div>
                    {drives[a.driveId] && <RoundProgress rounds={drives[a.driveId].rounds} application={a} />}
                  </li>
                ))}
              </ul>
            )}
          </CollapsibleCard>

          <Card>
            <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">Offers</h3>
            {offers.length === 0 ? (
              <p className="text-sm text-slate-500">No offers yet.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {offers.map((o) => (
                  <li key={o.offerId} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <span className="font-medium text-slate-800">
                      {drives[o.driveId]?.companyName ?? o.driveId} — {o.designation}
                    </span>
                    <Badge variant="success">{o.status}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <div className="mt-4">
            <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">Mock Interview Performance</h3>
            {mockEvaluations === null ? (
              <Skeleton className="h-24" />
            ) : mockModuleIds.length === 0 ? (
              <Card className="text-sm text-slate-500">No mock interview evaluations yet.</Card>
            ) : (
              <div className="space-y-4">
                {mockModuleIds.map((moduleId) => {
                  const m = mockModules[moduleId];
                  return (
                    <MockEvaluationModuleCard
                      key={moduleId}
                      moduleName={m?.name ?? "Mock interview module"}
                      dateRange={m ? `${formatDay(m.startDate)} – ${formatDay(m.endDate)}` : ""}
                      evaluations={mockEvalsByModule[moduleId]}
                    />
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
