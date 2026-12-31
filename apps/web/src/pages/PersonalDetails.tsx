import { Fragment, useEffect, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { IdCard, Plus, X, Pencil, BadgeCheck, Eye, Printer } from "lucide-react";
import type { BloodGroup, EntranceExamType, Gender, Student } from "@placement-app/types";
import { useAuth } from "../auth/AuthContext";
import { updatePersonalDetails } from "../lib/personalDetailsActions";
import { useToast } from "../components/ui/Toast";
import { Card } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
import { PageHeader } from "../components/ui/PageHeader";
import { Avatar } from "../components/ui/Avatar";

const inputClass =
  "w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500";
const labelClass = "mb-1 block text-sm font-medium text-slate-700";

const GENDERS: { value: Gender; label: string }[] = [
  { value: "male", label: "Male" },
  { value: "female", label: "Female" },
  { value: "other", label: "Other" },
  { value: "prefer_not_to_say", label: "Prefer not to say" },
];
const GENDER_LABEL: Record<Gender, string> = Object.fromEntries(GENDERS.map((g) => [g.value, g.label])) as Record<
  Gender,
  string
>;

const BLOOD_GROUPS: BloodGroup[] = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];
const ENTRANCE_TYPES: EntranceExamType[] = ["EAMCET", "ECET"];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">{title}</h2>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">{children}</div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <label className={labelClass}>{label}</label>
      {children}
    </div>
  );
}

/** Toggles between the live input (editing) and a plain read-only display of
 * its current value (view mode, the default) — one render path instead of a
 * separate read-only mirror of the whole form. */
function ViewOrEdit({ editing, display, children }: { editing: boolean; display: string; children: ReactNode }) {
  if (editing) return <>{children}</>;
  return (
    <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">
      {display || <span className="text-slate-400">—</span>}
    </p>
  );
}

function toDateInputValue(ts?: number): string {
  if (!ts) return "";
  return new Date(ts).toISOString().slice(0, 10);
}

function fmt(v?: string | number | null): string {
  return v === undefined || v === null || v === "" ? "—" : String(v);
}

function yesNo(v?: boolean): string {
  return v ? "Yes" : "No";
}

function PRow({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[10px] uppercase tracking-wide text-slate-400">{label}</p>
      <p className="text-sm text-slate-800">{value}</p>
    </div>
  );
}

function PSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mt-5 break-inside-avoid">
      <h2 className="border-b border-slate-300 pb-1 text-xs font-bold uppercase tracking-widest text-slate-600">{title}</h2>
      <div className="mt-2 grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">{children}</div>
    </div>
  );
}

/** A single, neatly laid-out A4 sheet of everything on a student's record —
 * for handing to a company at an interview or filing a physical copy,
 * situations where the full editable form (built for on-screen filling,
 * not reading at a glance) doesn't work. Print styling is scoped to this
 * sheet alone (#profile-sheet) so the rest of the app stays out of the
 * printed/PDF output entirely. */
function ProfileSheet({ student, onClose }: { student: Student; onClose: () => void }) {
  const educationRows: { label: string; pct?: number; school?: string; board?: string; year?: number }[] = [
    { label: "10th", pct: student.tenthPercentage, school: student.tenthSchool, board: student.tenthBoard, year: student.tenthYearOfPassing },
    { label: "12th", pct: student.twelfthPercentage, school: student.twelfthSchool, board: student.twelfthBoard, year: student.twelfthYearOfPassing },
  ];
  if (student.diplomaPercentage || student.diplomaSchool) {
    educationRows.push({
      label: "Diploma",
      pct: student.diplomaPercentage,
      school: student.diplomaSchool,
      board: student.diplomaBoard,
      year: student.diplomaYearOfPassing,
    });
  }

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 p-4 print:bg-white print:p-0">
      <style>{`
        @media print {
          body * { visibility: hidden; }
          #profile-sheet, #profile-sheet * { visibility: visible; }
          #profile-sheet { position: absolute; inset: 0; margin: 0; width: auto; box-shadow: none; }
          @page { size: A4; margin: 14mm; }
        }
      `}</style>

      <div className="mx-auto flex w-[210mm] max-w-full justify-end gap-2 pb-3 print:hidden">
        <Button variant="secondary" onClick={() => window.print()}>
          <Printer className="h-4 w-4" />
          Print / Save as PDF
        </Button>
        <Button variant="secondary" onClick={onClose}>
          <X className="h-4 w-4" />
          Close
        </Button>
      </div>

      <div
        id="profile-sheet"
        className="mx-auto w-[210mm] max-w-full rounded-lg bg-white p-[14mm] text-slate-900 shadow-xl print:rounded-none print:p-0 print:shadow-none"
      >
        <div className="flex items-center gap-4 border-b-2 border-slate-800 pb-4">
          <Avatar photoUrl={student.photoUrl} name={student.name} size="lg" />
          <div>
            <h1 className="text-2xl font-bold text-slate-900">{student.name}</h1>
            <p className="text-sm text-slate-600">
              {student.rollNo} · {student.department}
              {student.pgProgram ? ` (${student.pgProgram})` : ""} · Batch {student.batchYear} · Semester {student.currentSemester}
            </p>
            <p className="mt-1 text-sm text-slate-600">
              {[student.email, student.studentPhone, student.personalEmail].filter(Boolean).join("  ·  ")}
            </p>
          </div>
        </div>

        <PSection title="Academic record">
          <PRow label="CGPA" value={fmt(student.cgpa)} />
          <PRow label="Active backlogs" value={fmt(student.activeBacklogs)} />
          <PRow
            label="Entrance rank"
            value={student.entranceRank ? `${student.entranceType ? `${student.entranceType}: ` : ""}${student.entranceRank}` : "—"}
          />
          {student.backlogHistory && <PRow label="Backlog history" value={student.backlogHistory} />}
        </PSection>

        <PSection title="Education">
          {educationRows.map((r) => (
            <PRow
              key={r.label}
              label={r.label}
              value={r.pct || r.school ? `${fmt(r.pct)}%${r.school ? ` · ${r.school}` : ""}${r.board ? ` (${r.board})` : ""}${r.year ? ` · ${r.year}` : ""}` : "—"}
            />
          ))}
        </PSection>

        <PSection title="Contact & address">
          <PRow label="Student phone" value={fmt(student.studentPhone)} />
          <PRow label="Personal email" value={fmt(student.personalEmail)} />
          <PRow label="Parent / guardian" value={fmt(student.parentName)} />
          <PRow label="Parent phone" value={fmt(student.parentPhone)} />
          <PRow label="Alternate phone" value={fmt(student.alternatePhone)} />
          <PRow
            label="Address"
            value={fmt([student.address, student.city, student.state, student.pincode].filter(Boolean).join(", "))}
          />
        </PSection>

        <PSection title="Personal details">
          <PRow label="Date of birth" value={student.dateOfBirth ? new Date(student.dateOfBirth).toLocaleDateString() : "—"} />
          <PRow label="Gender" value={fmt(student.gender)} />
          <PRow label="Blood group" value={fmt(student.bloodGroup)} />
        </PSection>

        {(student.linkedinUrl || student.githubUrl || student.portfolioUrl) && (
          <PSection title="Professional links">
            <PRow label="LinkedIn" value={fmt(student.linkedinUrl)} />
            <PRow label="GitHub" value={fmt(student.githubUrl)} />
            <PRow label="Portfolio" value={fmt(student.portfolioUrl)} />
          </PSection>
        )}

        {(student.leetcodeUrl || student.hackerrankUrl || student.codechefUrl || student.gfgUrl || student.vedicDevUrl || student.primaryLanguage) && (
          <PSection title="Coding profiles">
            <PRow label="Primary language" value={fmt(student.primaryLanguage)} />
            <PRow label="LeetCode" value={fmt(student.leetcodeUrl)} />
            <PRow label="HackerRank" value={fmt(student.hackerrankUrl)} />
            <PRow label="CodeChef" value={fmt(student.codechefUrl)} />
            <PRow label="GeeksforGeeks" value={fmt(student.gfgUrl)} />
            <PRow label="Vedic.dev" value={fmt(student.vedicDevUrl)} />
          </PSection>
        )}

        <PSection title="Skills">
          <div className="sm:col-span-2">
            <p className="text-sm text-slate-800">{student.skills && student.skills.length > 0 ? student.skills.join(", ") : "—"}</p>
          </div>
        </PSection>

        {student.certifications && student.certifications.length > 0 && (
          <PSection title="Certifications">
            <div className="sm:col-span-2 space-y-1">
              {student.certifications.map((c, i) => (
                <p key={i} className="text-sm text-slate-800">
                  {c.name}
                  {c.url ? ` — ${c.url}` : ""}
                </p>
              ))}
            </div>
          </PSection>
        )}

        {student.projects && student.projects.length > 0 && (
          <PSection title="Projects">
            <div className="sm:col-span-2 space-y-2">
              {student.projects.map((p, i) => (
                <div key={i}>
                  <p className="text-sm font-semibold text-slate-800">{p.title}</p>
                  {p.description && <p className="text-sm text-slate-700">{p.description}</p>}
                  <p className="text-xs text-slate-500">
                    {[p.techUsed, p.url].filter(Boolean).join(" · ")}
                  </p>
                </div>
              ))}
            </div>
          </PSection>
        )}

        <PSection title="Job preferences">
          <PRow label="Willing to relocate" value={yesNo(student.jobPreferences?.willingToRelocate)} />
          <PRow label="Preferred locations" value={fmt(student.jobPreferences?.preferredLocations)} />
          <PRow label="Willing anywhere in India" value={yesNo(student.jobPreferences?.willingAnywhereInIndia)} />
          <PRow label="Willing night/rotational shifts" value={yesNo(student.jobPreferences?.willingNightShifts)} />
          <PRow label="Willing to sign bond" value={yesNo(student.jobPreferences?.willingToSignBond)} />
          <PRow label="Max bond period" value={fmt(student.jobPreferences?.maxBondPeriod)} />
          <PRow label="Willing non-dev role" value={yesNo(student.jobPreferences?.willingNonDevRole)} />
          <PRow label="Willing short-notice interviews" value={yesNo(student.jobPreferences?.willingShortNoticeInterviews)} />
        </PSection>

        {(student.languageSkills?.japaneseCertified || student.languageSkills?.otherForeignLanguages) && (
          <PSection title="Languages">
            <PRow label="Japanese certified" value={yesNo(student.languageSkills?.japaneseCertified)} />
            <PRow label="Japanese proficiency" value={fmt(student.languageSkills?.japaneseProficiencyLevel)} />
            <PRow label="Other foreign languages" value={fmt(student.languageSkills?.otherForeignLanguages)} />
          </PSection>
        )}

        {student.resumeUrl && (
          <PSection title="Resume">
            <div className="sm:col-span-2">
              <p className="break-all text-sm text-slate-800">{student.resumeUrl}</p>
            </div>
          </PSection>
        )}
      </div>
    </div>
  );
}

/** Roll No / Name / College Email / current education — none of this is
 * part of PersonalDetailsInput (identity fields freeze on verification, and
 * college email is the login itself, not something this form edits), but
 * the page never showed them at all before. Always read-only. */
function IdentityHeader() {
  const { student } = useAuth();
  if (!student) return null;

  return (
    <Card className="mb-6">
      <div className="mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-slate-500">
        <BadgeCheck className="h-4 w-4" />
        On file with the placement cell
      </div>
      <div className="mb-4 flex items-center gap-3">
        <Avatar photoUrl={student.photoUrl} name={student.name} size="lg" />
      </div>
      <div className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-3">
        <div>
          <p className="text-slate-500">Roll number</p>
          <p className="font-medium text-slate-900">{student.rollNo || "—"}</p>
        </div>
        <div>
          <p className="text-slate-500">Name</p>
          <p className="font-medium text-slate-900">{student.name || "—"}</p>
        </div>
        <div>
          <p className="text-slate-500">College email (login)</p>
          <p className="font-medium text-slate-900">{student.email || "—"}</p>
        </div>
        <div>
          <p className="text-slate-500">Department</p>
          <p className="font-medium text-slate-900">{student.department}</p>
        </div>
        <div>
          <p className="text-slate-500">Batch</p>
          <p className="font-medium text-slate-900">{student.batchYear}</p>
        </div>
        <div>
          <p className="text-slate-500">Current semester</p>
          <p className="font-medium text-slate-900">{student.currentSemester}</p>
        </div>
      </div>
    </Card>
  );
}

export default function PersonalDetails() {
  const { firebaseUser, student } = useAuth();
  const { showToast } = useToast();

  const [studentPhone, setStudentPhone] = useState(student?.studentPhone ?? "");
  const [personalEmail, setPersonalEmail] = useState(student?.personalEmail ?? "");
  const [parentName, setParentName] = useState(student?.parentName ?? "");
  const [parentPhone, setParentPhone] = useState(student?.parentPhone ?? "");
  const [alternatePhone, setAlternatePhone] = useState(student?.alternatePhone ?? "");

  const [address, setAddress] = useState(student?.address ?? "");
  const [city, setCity] = useState(student?.city ?? "");
  const [state, setState] = useState(student?.state ?? "");
  const [pincode, setPincode] = useState(student?.pincode ?? "");

  const [dateOfBirth, setDateOfBirth] = useState(toDateInputValue(student?.dateOfBirth));
  const [gender, setGender] = useState<Gender | "">(student?.gender ?? "");
  const [bloodGroup, setBloodGroup] = useState<BloodGroup | "">(student?.bloodGroup ?? "");

  const [tenthPercentage, setTenthPercentage] = useState(
    student?.tenthPercentage?.toString() ?? ""
  );
  const [tenthSchool, setTenthSchool] = useState(student?.tenthSchool ?? "");
  const [tenthBoard, setTenthBoard] = useState(student?.tenthBoard ?? "");
  const [tenthYearOfPassing, setTenthYearOfPassing] = useState(
    student?.tenthYearOfPassing?.toString() ?? ""
  );

  const [twelfthPercentage, setTwelfthPercentage] = useState(
    student?.twelfthPercentage?.toString() ?? ""
  );
  const [twelfthSchool, setTwelfthSchool] = useState(student?.twelfthSchool ?? "");
  const [twelfthBoard, setTwelfthBoard] = useState(student?.twelfthBoard ?? "");
  const [twelfthYearOfPassing, setTwelfthYearOfPassing] = useState(
    student?.twelfthYearOfPassing?.toString() ?? ""
  );

  const [diplomaPercentage, setDiplomaPercentage] = useState(
    student?.diplomaPercentage?.toString() ?? ""
  );
  const [diplomaSchool, setDiplomaSchool] = useState(student?.diplomaSchool ?? "");
  const [diplomaBoard, setDiplomaBoard] = useState(student?.diplomaBoard ?? "");
  const [diplomaYearOfPassing, setDiplomaYearOfPassing] = useState(
    student?.diplomaYearOfPassing?.toString() ?? ""
  );

  const [entranceType, setEntranceType] = useState<EntranceExamType | "">(student?.entranceType ?? "");
  const [entranceRank, setEntranceRank] = useState(student?.entranceRank ?? "");

  const [linkedinUrl, setLinkedinUrl] = useState(student?.linkedinUrl ?? "");
  const [githubUrl, setGithubUrl] = useState(student?.githubUrl ?? "");
  const [portfolioUrl, setPortfolioUrl] = useState(student?.portfolioUrl ?? "");
  const [leetcodeUrl, setLeetcodeUrl] = useState(student?.leetcodeUrl ?? "");
  const [hackerrankUrl, setHackerrankUrl] = useState(student?.hackerrankUrl ?? "");
  const [codechefUrl, setCodechefUrl] = useState(student?.codechefUrl ?? "");
  const [gfgUrl, setGfgUrl] = useState(student?.gfgUrl ?? "");
  const [vedicDevUrl, setVedicDevUrl] = useState(student?.vedicDevUrl ?? "");
  const [primaryLanguage, setPrimaryLanguage] = useState(student?.primaryLanguage ?? "");
  const [resumeUrl, setResumeUrl] = useState(student?.resumeUrl ?? "");
  const [photoUrl, setPhotoUrl] = useState(student?.photoUrl ?? "");

  const [skillsText, setSkillsText] = useState(student?.skills?.join(", ") ?? "");
  const [certifications, setCertifications] = useState(
    student?.certifications?.map((c) => ({ name: c.name, url: c.url ?? "" })) ?? []
  );
  const [projects, setProjects] = useState(
    student?.projects?.map((p) => ({ title: p.title, description: p.description ?? "", techUsed: p.techUsed ?? "", url: p.url ?? "" })) ?? []
  );

  const [willingToRelocate, setWillingToRelocate] = useState(student?.jobPreferences?.willingToRelocate ?? false);
  const [preferredLocations, setPreferredLocations] = useState(student?.jobPreferences?.preferredLocations ?? "");
  const [willingAnywhereInIndia, setWillingAnywhereInIndia] = useState(student?.jobPreferences?.willingAnywhereInIndia ?? false);
  const [willingNightShifts, setWillingNightShifts] = useState(student?.jobPreferences?.willingNightShifts ?? false);
  const [willingToSignBond, setWillingToSignBond] = useState(student?.jobPreferences?.willingToSignBond ?? false);
  const [maxBondPeriod, setMaxBondPeriod] = useState(student?.jobPreferences?.maxBondPeriod ?? "");
  const [willingNonDevRole, setWillingNonDevRole] = useState(student?.jobPreferences?.willingNonDevRole ?? false);
  const [willingShortNoticeInterviews, setWillingShortNoticeInterviews] = useState(
    student?.jobPreferences?.willingShortNoticeInterviews ?? false
  );

  const [japaneseCertified, setJapaneseCertified] = useState(student?.languageSkills?.japaneseCertified ?? false);
  const [japaneseProficiencyLevel, setJapaneseProficiencyLevel] = useState(student?.languageSkills?.japaneseProficiencyLevel ?? "");
  const [otherForeignLanguages, setOtherForeignLanguages] = useState(student?.languageSkills?.otherForeignLanguages ?? "");

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [showProfile, setShowProfile] = useState(false);

  // Defaults to edit mode for a student filling this in for the first time
  // (profileComplete false), view mode for everyone reviewing what's
  // already on file — set once when the student record first loads, not
  // re-applied afterward so it doesn't fight the Edit/Cancel buttons.
  const [editing, setEditing] = useState(false);
  const [editingInitialized, setEditingInitialized] = useState(false);
  useEffect(() => {
    if (!editingInitialized && student) {
      setEditing(!student.profileComplete);
      setEditingInitialized(true);
    }
  }, [student, editingInitialized]);

  function resetFromStudent() {
    if (!student) return;
    setStudentPhone(student.studentPhone ?? "");
    setPersonalEmail(student.personalEmail ?? "");
    setParentName(student.parentName ?? "");
    setParentPhone(student.parentPhone ?? "");
    setAlternatePhone(student.alternatePhone ?? "");
    setAddress(student.address ?? "");
    setCity(student.city ?? "");
    setState(student.state ?? "");
    setPincode(student.pincode ?? "");
    setDateOfBirth(toDateInputValue(student.dateOfBirth));
    setGender(student.gender ?? "");
    setBloodGroup(student.bloodGroup ?? "");
    setTenthPercentage(student.tenthPercentage?.toString() ?? "");
    setTenthSchool(student.tenthSchool ?? "");
    setTenthBoard(student.tenthBoard ?? "");
    setTenthYearOfPassing(student.tenthYearOfPassing?.toString() ?? "");
    setTwelfthPercentage(student.twelfthPercentage?.toString() ?? "");
    setTwelfthSchool(student.twelfthSchool ?? "");
    setTwelfthBoard(student.twelfthBoard ?? "");
    setTwelfthYearOfPassing(student.twelfthYearOfPassing?.toString() ?? "");
    setDiplomaPercentage(student.diplomaPercentage?.toString() ?? "");
    setDiplomaSchool(student.diplomaSchool ?? "");
    setDiplomaBoard(student.diplomaBoard ?? "");
    setDiplomaYearOfPassing(student.diplomaYearOfPassing?.toString() ?? "");
    setEntranceType(student.entranceType ?? "");
    setEntranceRank(student.entranceRank ?? "");
    setLinkedinUrl(student.linkedinUrl ?? "");
    setGithubUrl(student.githubUrl ?? "");
    setPortfolioUrl(student.portfolioUrl ?? "");
    setLeetcodeUrl(student.leetcodeUrl ?? "");
    setHackerrankUrl(student.hackerrankUrl ?? "");
    setCodechefUrl(student.codechefUrl ?? "");
    setGfgUrl(student.gfgUrl ?? "");
    setVedicDevUrl(student.vedicDevUrl ?? "");
    setPrimaryLanguage(student.primaryLanguage ?? "");
    setResumeUrl(student.resumeUrl ?? "");
    setPhotoUrl(student.photoUrl ?? "");
    setSkillsText(student.skills?.join(", ") ?? "");
    setCertifications(student.certifications?.map((c) => ({ name: c.name, url: c.url ?? "" })) ?? []);
    setProjects(
      student.projects?.map((p) => ({ title: p.title, description: p.description ?? "", techUsed: p.techUsed ?? "", url: p.url ?? "" })) ?? []
    );
    setWillingToRelocate(student.jobPreferences?.willingToRelocate ?? false);
    setPreferredLocations(student.jobPreferences?.preferredLocations ?? "");
    setWillingAnywhereInIndia(student.jobPreferences?.willingAnywhereInIndia ?? false);
    setWillingNightShifts(student.jobPreferences?.willingNightShifts ?? false);
    setWillingToSignBond(student.jobPreferences?.willingToSignBond ?? false);
    setMaxBondPeriod(student.jobPreferences?.maxBondPeriod ?? "");
    setWillingNonDevRole(student.jobPreferences?.willingNonDevRole ?? false);
    setWillingShortNoticeInterviews(student.jobPreferences?.willingShortNoticeInterviews ?? false);
    setJapaneseCertified(student.languageSkills?.japaneseCertified ?? false);
    setJapaneseProficiencyLevel(student.languageSkills?.japaneseProficiencyLevel ?? "");
    setOtherForeignLanguages(student.languageSkills?.otherForeignLanguages ?? "");
  }

  function handleCancel() {
    resetFromStudent();
    setError(null);
    setEditing(false);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!firebaseUser) return;
    setError(null);
    setSubmitting(true);
    try {
      await updatePersonalDetails(firebaseUser.uid, {
        studentPhone,
        personalEmail,
        parentName,
        parentPhone,
        alternatePhone,
        address,
        city,
        state,
        pincode,
        dateOfBirth: dateOfBirth ? new Date(dateOfBirth).getTime() : null,
        gender,
        bloodGroup,
        tenthPercentage: tenthPercentage ? Number(tenthPercentage) : null,
        tenthSchool,
        tenthBoard,
        tenthYearOfPassing: tenthYearOfPassing ? Number(tenthYearOfPassing) : null,
        twelfthPercentage: twelfthPercentage ? Number(twelfthPercentage) : null,
        twelfthSchool,
        twelfthBoard,
        twelfthYearOfPassing: twelfthYearOfPassing ? Number(twelfthYearOfPassing) : null,
        diplomaPercentage: diplomaPercentage ? Number(diplomaPercentage) : null,
        diplomaSchool,
        diplomaBoard,
        diplomaYearOfPassing: diplomaYearOfPassing ? Number(diplomaYearOfPassing) : null,
        entranceType: entranceType || null,
        entranceRank: entranceRank.trim() || null,
        linkedinUrl,
        githubUrl,
        portfolioUrl,
        leetcodeUrl,
        hackerrankUrl,
        codechefUrl,
        gfgUrl,
        vedicDevUrl,
        primaryLanguage,
        resumeUrl,
        photoUrl,
        skills: skillsText
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        certifications: certifications
          .filter((c) => c.name.trim())
          .map((c) => (c.url.trim() ? { name: c.name.trim(), url: c.url.trim() } : { name: c.name.trim() })),
        projects: projects
          .filter((p) => p.title.trim())
          .map((p) => ({
            title: p.title.trim(),
            ...(p.description.trim() ? { description: p.description.trim() } : {}),
            ...(p.techUsed.trim() ? { techUsed: p.techUsed.trim() } : {}),
            ...(p.url.trim() ? { url: p.url.trim() } : {}),
          })),
        jobPreferences: {
          willingToRelocate,
          ...(preferredLocations.trim() ? { preferredLocations: preferredLocations.trim() } : {}),
          willingAnywhereInIndia,
          willingNightShifts,
          willingToSignBond,
          ...(maxBondPeriod.trim() ? { maxBondPeriod: maxBondPeriod.trim() } : {}),
          willingNonDevRole,
          willingShortNoticeInterviews,
        },
        languageSkills: {
          japaneseCertified,
          ...(japaneseProficiencyLevel.trim() ? { japaneseProficiencyLevel: japaneseProficiencyLevel.trim() } : {}),
          ...(otherForeignLanguages.trim() ? { otherForeignLanguages: otherForeignLanguages.trim() } : {}),
        },
      });
      showToast("Verified and saved");
      setEditing(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div>
      <PageHeader
        title="Student Info"
        subtitle="Contact info, address, and academic history — used by the placement cell to reach you."
        icon={IdCard}
        gradient="from-fuchsia-500 to-pink-600"
      />

      <IdentityHeader />

      <Card>
        <form onSubmit={handleSubmit} className="space-y-8">
          <div className="flex items-center gap-3">
            {editing ? (
              // key="editing-actions" forces React to mount fresh DOM buttons
              // here instead of reusing the "Edit" button's node and mutating
              // its type from "button" to "submit" in place — without this,
              // that mutation happens synchronously inside the Edit click's
              // own event handler, so the *same* native click the browser is
              // still dispatching sees a submit button and submits the form
              // immediately (looks like "click Edit → instantly saved").
              <Fragment key="editing-actions">
                <Button type="submit" loading={submitting}>
                  {submitting ? "Saving…" : "Verify"}
                </Button>
                <Button type="button" variant="secondary" onClick={handleCancel} disabled={submitting}>
                  Cancel
                </Button>
              </Fragment>
            ) : (
              <Button key="view-actions" type="button" onClick={() => setEditing(true)}>
                <Pencil className="h-4 w-4" />
                Edit
              </Button>
            )}
            <Button type="button" variant="secondary" onClick={() => setShowProfile(true)}>
              <Eye className="h-4 w-4" />
              Show Profile
            </Button>
          </div>
          {error && <p className="text-sm text-red-600">{error}</p>}

          <Section title="Contact details">
            <Field label="Student phone number">
              <ViewOrEdit editing={editing} display={studentPhone}>
                <input type="tel" value={studentPhone} onChange={(e) => setStudentPhone(e.target.value)} className={inputClass} />
              </ViewOrEdit>
            </Field>
            <Field label="Personal email">
              <ViewOrEdit editing={editing} display={personalEmail}>
                <input type="email" value={personalEmail} onChange={(e) => setPersonalEmail(e.target.value)} className={inputClass} />
              </ViewOrEdit>
            </Field>
            <Field label="Parent / Guardian name">
              <ViewOrEdit editing={editing} display={parentName}>
                <input type="text" value={parentName} onChange={(e) => setParentName(e.target.value)} className={inputClass} />
              </ViewOrEdit>
            </Field>
            <Field label="Parent / Guardian phone number">
              <ViewOrEdit editing={editing} display={parentPhone}>
                <input type="tel" value={parentPhone} onChange={(e) => setParentPhone(e.target.value)} className={inputClass} />
              </ViewOrEdit>
            </Field>
            <Field label="Alternate contact number">
              <ViewOrEdit editing={editing} display={alternatePhone}>
                <input type="tel" value={alternatePhone} onChange={(e) => setAlternatePhone(e.target.value)} className={inputClass} />
              </ViewOrEdit>
            </Field>
          </Section>

          <Section title="Address">
            <div className="sm:col-span-2">
              <Field label="Permanent address">
                <ViewOrEdit editing={editing} display={address}>
                  <textarea
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    rows={2}
                    className={inputClass}
                  />
                </ViewOrEdit>
              </Field>
            </div>
            <Field label="City">
              <ViewOrEdit editing={editing} display={city}>
                <input type="text" value={city} onChange={(e) => setCity(e.target.value)} className={inputClass} />
              </ViewOrEdit>
            </Field>
            <Field label="State">
              <ViewOrEdit editing={editing} display={state}>
                <input type="text" value={state} onChange={(e) => setState(e.target.value)} className={inputClass} />
              </ViewOrEdit>
            </Field>
            <Field label="Pincode">
              <ViewOrEdit editing={editing} display={pincode}>
                <input type="text" value={pincode} onChange={(e) => setPincode(e.target.value)} className={inputClass} />
              </ViewOrEdit>
            </Field>
          </Section>

          <Section title="Personal details">
            <Field label="Date of birth">
              <ViewOrEdit editing={editing} display={dateOfBirth ? new Date(dateOfBirth).toLocaleDateString() : ""}>
                <input
                  type="date"
                  value={dateOfBirth}
                  onChange={(e) => setDateOfBirth(e.target.value)}
                  className={inputClass}
                />
              </ViewOrEdit>
            </Field>
            <Field label="Gender">
              <ViewOrEdit editing={editing} display={gender ? GENDER_LABEL[gender] : ""}>
                <select value={gender} onChange={(e) => setGender(e.target.value as Gender)} className={inputClass}>
                  <option value="">Select</option>
                  {GENDERS.map((g) => (
                    <option key={g.value} value={g.value}>
                      {g.label}
                    </option>
                  ))}
                </select>
              </ViewOrEdit>
            </Field>
            <Field label="Blood group">
              <ViewOrEdit editing={editing} display={bloodGroup}>
                <select
                  value={bloodGroup}
                  onChange={(e) => setBloodGroup(e.target.value as BloodGroup)}
                  className={inputClass}
                >
                  <option value="">Select</option>
                  {BLOOD_GROUPS.map((bg) => (
                    <option key={bg} value={bg}>
                      {bg}
                    </option>
                  ))}
                </select>
              </ViewOrEdit>
            </Field>
          </Section>

          <Section title="10th details">
            <Field label="Percentage %">
              <ViewOrEdit editing={editing} display={tenthPercentage}>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  max={100}
                  value={tenthPercentage}
                  onChange={(e) => setTenthPercentage(e.target.value)}
                  className={inputClass}
                />
              </ViewOrEdit>
            </Field>
            <Field label="School name">
              <ViewOrEdit editing={editing} display={tenthSchool}>
                <input type="text" value={tenthSchool} onChange={(e) => setTenthSchool(e.target.value)} className={inputClass} />
              </ViewOrEdit>
            </Field>
            <Field label="Board">
              <ViewOrEdit editing={editing} display={tenthBoard}>
                <input type="text" value={tenthBoard} onChange={(e) => setTenthBoard(e.target.value)} className={inputClass} />
              </ViewOrEdit>
            </Field>
            <Field label="Year of passing">
              <ViewOrEdit editing={editing} display={tenthYearOfPassing}>
                <input
                  type="number"
                  value={tenthYearOfPassing}
                  onChange={(e) => setTenthYearOfPassing(e.target.value)}
                  className={inputClass}
                />
              </ViewOrEdit>
            </Field>
          </Section>

          <Section title="12th details">
            <Field label="Percentage %">
              <ViewOrEdit editing={editing} display={twelfthPercentage}>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  max={100}
                  value={twelfthPercentage}
                  onChange={(e) => setTwelfthPercentage(e.target.value)}
                  className={inputClass}
                />
              </ViewOrEdit>
            </Field>
            <Field label="School / College name">
              <ViewOrEdit editing={editing} display={twelfthSchool}>
                <input type="text" value={twelfthSchool} onChange={(e) => setTwelfthSchool(e.target.value)} className={inputClass} />
              </ViewOrEdit>
            </Field>
            <Field label="Board">
              <ViewOrEdit editing={editing} display={twelfthBoard}>
                <input type="text" value={twelfthBoard} onChange={(e) => setTwelfthBoard(e.target.value)} className={inputClass} />
              </ViewOrEdit>
            </Field>
            <Field label="Year of passing">
              <ViewOrEdit editing={editing} display={twelfthYearOfPassing}>
                <input
                  type="number"
                  value={twelfthYearOfPassing}
                  onChange={(e) => setTwelfthYearOfPassing(e.target.value)}
                  className={inputClass}
                />
              </ViewOrEdit>
            </Field>
          </Section>

          <Section title="Diploma details (if applicable)">
            <Field label="Percentage %">
              <ViewOrEdit editing={editing} display={diplomaPercentage}>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  max={100}
                  value={diplomaPercentage}
                  onChange={(e) => setDiplomaPercentage(e.target.value)}
                  className={inputClass}
                />
              </ViewOrEdit>
            </Field>
            <Field label="College name">
              <ViewOrEdit editing={editing} display={diplomaSchool}>
                <input type="text" value={diplomaSchool} onChange={(e) => setDiplomaSchool(e.target.value)} className={inputClass} />
              </ViewOrEdit>
            </Field>
            <Field label="Board">
              <ViewOrEdit editing={editing} display={diplomaBoard}>
                <input type="text" value={diplomaBoard} onChange={(e) => setDiplomaBoard(e.target.value)} className={inputClass} />
              </ViewOrEdit>
            </Field>
            <Field label="Year of passing">
              <ViewOrEdit editing={editing} display={diplomaYearOfPassing}>
                <input
                  type="number"
                  value={diplomaYearOfPassing}
                  onChange={(e) => setDiplomaYearOfPassing(e.target.value)}
                  className={inputClass}
                />
              </ViewOrEdit>
            </Field>
          </Section>

          <Section title="Entrance exam">
            <Field label="Entrance type">
              <ViewOrEdit editing={editing} display={entranceType}>
                <select value={entranceType} onChange={(e) => setEntranceType(e.target.value as EntranceExamType | "")} className={inputClass}>
                  <option value="">Select</option>
                  {ENTRANCE_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </ViewOrEdit>
            </Field>
            <Field label="Rank">
              <ViewOrEdit editing={editing} display={entranceRank}>
                <input
                  type="text"
                  placeholder="e.g. 12345, SPOT, or BCAT"
                  value={entranceRank}
                  onChange={(e) => setEntranceRank(e.target.value)}
                  className={inputClass}
                />
              </ViewOrEdit>
            </Field>
          </Section>

          <Section title="Profile photo">
            <div className="sm:col-span-2">
              <Field label="Photo link">
                {editing ? (
                  <>
                    <div className="flex items-center gap-3">
                      <Avatar photoUrl={photoUrl} name={student?.name ?? ""} size="lg" />
                      <input
                        type="url"
                        placeholder="https://drive.google.com/..."
                        value={photoUrl}
                        onChange={(e) => setPhotoUrl(e.target.value)}
                        className={inputClass}
                      />
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      A clear face photo helps the placement cell and companies recognize you at drives/interviews.
                      Paste a Google Drive share link (set to "Anyone with the link can view") or any direct image
                      URL — no file upload here.
                    </p>
                  </>
                ) : (
                  <Avatar photoUrl={photoUrl} name={student?.name ?? ""} size="lg" />
                )}
              </Field>
            </div>
          </Section>

          <Section title="Resume">
            <div className="sm:col-span-2">
              <Field label="Resume link">
                {editing ? (
                  <>
                    <input
                      type="url"
                      placeholder="https://drive.google.com/..."
                      value={resumeUrl}
                      onChange={(e) => setResumeUrl(e.target.value)}
                      className={inputClass}
                    />
                    <p className="mt-1 text-xs text-slate-500">
                      Paste a Google Drive share link (set to "Anyone with the link can view") — there's no file
                      upload here, just a link to wherever your resume already lives.
                    </p>
                  </>
                ) : resumeUrl ? (
                  <a
                    href={resumeUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-50 px-3 py-2 text-sm font-medium text-brand-700 hover:bg-slate-100 hover:underline"
                  >
                    View current resume →
                  </a>
                ) : (
                  <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-400">
                    No resume added yet — click Edit to add a link.
                  </p>
                )}
              </Field>
            </div>
          </Section>

          <Section title="Professional links">
            <Field label="LinkedIn">
              <ViewOrEdit editing={editing} display={linkedinUrl}>
                <input
                  type="url"
                  placeholder="https://linkedin.com/in/..."
                  value={linkedinUrl}
                  onChange={(e) => setLinkedinUrl(e.target.value)}
                  className={inputClass}
                />
              </ViewOrEdit>
            </Field>
            <Field label="GitHub">
              <ViewOrEdit editing={editing} display={githubUrl}>
                <input
                  type="url"
                  placeholder="https://github.com/..."
                  value={githubUrl}
                  onChange={(e) => setGithubUrl(e.target.value)}
                  className={inputClass}
                />
              </ViewOrEdit>
            </Field>
            <Field label="Portfolio">
              <ViewOrEdit editing={editing} display={portfolioUrl}>
                <input
                  type="url"
                  placeholder="https://..."
                  value={portfolioUrl}
                  onChange={(e) => setPortfolioUrl(e.target.value)}
                  className={inputClass}
                />
              </ViewOrEdit>
            </Field>
          </Section>

          <Section title="Coding profiles">
            <Field label="LeetCode">
              <ViewOrEdit editing={editing} display={leetcodeUrl}>
                <input
                  type="url"
                  placeholder="https://leetcode.com/..."
                  value={leetcodeUrl}
                  onChange={(e) => setLeetcodeUrl(e.target.value)}
                  className={inputClass}
                />
              </ViewOrEdit>
            </Field>
            <Field label="HackerRank">
              <ViewOrEdit editing={editing} display={hackerrankUrl}>
                <input
                  type="url"
                  placeholder="https://hackerrank.com/..."
                  value={hackerrankUrl}
                  onChange={(e) => setHackerrankUrl(e.target.value)}
                  className={inputClass}
                />
              </ViewOrEdit>
            </Field>
            <Field label="CodeChef">
              <ViewOrEdit editing={editing} display={codechefUrl}>
                <input
                  type="url"
                  placeholder="https://codechef.com/users/..."
                  value={codechefUrl}
                  onChange={(e) => setCodechefUrl(e.target.value)}
                  className={inputClass}
                />
              </ViewOrEdit>
            </Field>
            <Field label="GeeksforGeeks">
              <ViewOrEdit editing={editing} display={gfgUrl}>
                <input
                  type="url"
                  placeholder="https://geeksforgeeks.org/user/..."
                  value={gfgUrl}
                  onChange={(e) => setGfgUrl(e.target.value)}
                  className={inputClass}
                />
              </ViewOrEdit>
            </Field>
            <Field label="Vedic.dev">
              <ViewOrEdit editing={editing} display={vedicDevUrl}>
                <input
                  type="url"
                  placeholder="https://vedic.dev/..."
                  value={vedicDevUrl}
                  onChange={(e) => setVedicDevUrl(e.target.value)}
                  className={inputClass}
                />
              </ViewOrEdit>
            </Field>
            <Field label="Primary programming language">
              <ViewOrEdit editing={editing} display={primaryLanguage}>
                <input
                  type="text"
                  placeholder="e.g. Java"
                  value={primaryLanguage}
                  onChange={(e) => setPrimaryLanguage(e.target.value)}
                  className={inputClass}
                />
              </ViewOrEdit>
            </Field>
          </Section>

          <Section title="Skills">
            <div className="sm:col-span-2">
              <Field label="Skills (comma separated)">
                <ViewOrEdit editing={editing} display={skillsText}>
                  <input
                    type="text"
                    placeholder="e.g. React, Java, SQL, Python"
                    value={skillsText}
                    onChange={(e) => setSkillsText(e.target.value)}
                    className={inputClass}
                  />
                </ViewOrEdit>
              </Field>
              {editing && (
                <p className="mt-1 text-xs text-slate-500">
                  Companies filter drives by skill, so keep this current — add anything you've learned since setup.
                </p>
              )}
            </div>
          </Section>

          <Section title="Certifications">
            <div className="space-y-2 sm:col-span-2">
              {!editing && certifications.length === 0 && <p className="text-sm text-slate-400">—</p>}
              {editing
                ? certifications.map((cert, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <input
                        type="text"
                        placeholder="Certification name"
                        value={cert.name}
                        onChange={(e) =>
                          setCertifications((prev) => prev.map((c, idx) => (idx === i ? { ...c, name: e.target.value } : c)))
                        }
                        className={`${inputClass} flex-1`}
                      />
                      <input
                        type="url"
                        placeholder="Credential link (optional)"
                        value={cert.url}
                        onChange={(e) =>
                          setCertifications((prev) => prev.map((c, idx) => (idx === i ? { ...c, url: e.target.value } : c)))
                        }
                        className={`${inputClass} flex-1`}
                      />
                      <button
                        type="button"
                        onClick={() => setCertifications((prev) => prev.filter((_, idx) => idx !== i))}
                        className="shrink-0 rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-red-600"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ))
                : certifications.map((cert, i) => (
                    <p key={i} className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">
                      {cert.name}
                      {cert.url && (
                        <a href={cert.url} target="_blank" rel="noreferrer" className="ml-2 text-brand-700 hover:underline">
                          link
                        </a>
                      )}
                    </p>
                  ))}
              {editing && (
                <button
                  type="button"
                  onClick={() => setCertifications((prev) => [...prev, { name: "", url: "" }])}
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-700 hover:text-brand-800"
                >
                  <Plus className="h-4 w-4" />
                  Add certification
                </button>
              )}
            </div>
          </Section>

          <Section title="Projects">
            <div className="space-y-3 sm:col-span-2">
              {!editing && projects.length === 0 && <p className="text-sm text-slate-400">—</p>}
              {editing
                ? projects.map((proj, i) => (
                    <div key={i} className="space-y-2 rounded-lg border border-slate-200 p-3">
                      <div className="flex items-start gap-2">
                        <input
                          type="text"
                          placeholder="Project title"
                          value={proj.title}
                          onChange={(e) =>
                            setProjects((prev) => prev.map((p, idx) => (idx === i ? { ...p, title: e.target.value } : p)))
                          }
                          className={`${inputClass} flex-1`}
                        />
                        <button
                          type="button"
                          onClick={() => setProjects((prev) => prev.filter((_, idx) => idx !== i))}
                          className="shrink-0 rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-red-600"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                      <textarea
                        rows={2}
                        placeholder="Description and key features"
                        value={proj.description}
                        onChange={(e) =>
                          setProjects((prev) => prev.map((p, idx) => (idx === i ? { ...p, description: e.target.value } : p)))
                        }
                        className={inputClass}
                      />
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <input
                          type="text"
                          placeholder="Technologies used"
                          value={proj.techUsed}
                          onChange={(e) =>
                            setProjects((prev) => prev.map((p, idx) => (idx === i ? { ...p, techUsed: e.target.value } : p)))
                          }
                          className={inputClass}
                        />
                        <input
                          type="url"
                          placeholder="GitHub / demo link (optional)"
                          value={proj.url}
                          onChange={(e) =>
                            setProjects((prev) => prev.map((p, idx) => (idx === i ? { ...p, url: e.target.value } : p)))
                          }
                          className={inputClass}
                        />
                      </div>
                    </div>
                  ))
                : projects.map((proj, i) => (
                    <div key={i} className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">
                      <p className="font-medium">{proj.title}</p>
                      {proj.description && <p className="mt-0.5 text-slate-600">{proj.description}</p>}
                      {proj.techUsed && <p className="mt-0.5 text-xs text-slate-500">{proj.techUsed}</p>}
                      {proj.url && (
                        <a href={proj.url} target="_blank" rel="noreferrer" className="mt-0.5 inline-block text-brand-700 hover:underline">
                          link
                        </a>
                      )}
                    </div>
                  ))}
              {editing && (
                <button
                  type="button"
                  onClick={() => setProjects((prev) => [...prev, { title: "", description: "", techUsed: "", url: "" }])}
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-700 hover:text-brand-800"
                >
                  <Plus className="h-4 w-4" />
                  Add project
                </button>
              )}
            </div>
          </Section>

          <Section title="Job preferences">
            <Field label="Willing to relocate?">
              <ViewOrEdit editing={editing} display={willingToRelocate ? "Yes" : "No"}>
                <select
                  value={willingToRelocate ? "yes" : "no"}
                  onChange={(e) => setWillingToRelocate(e.target.value === "yes")}
                  className={inputClass}
                >
                  <option value="no">No</option>
                  <option value="yes">Yes</option>
                </select>
              </ViewOrEdit>
            </Field>
            <Field label="Preferred job locations">
              <ViewOrEdit editing={editing} display={preferredLocations}>
                <input
                  type="text"
                  placeholder="e.g. Hyderabad, Bangalore"
                  value={preferredLocations}
                  onChange={(e) => setPreferredLocations(e.target.value)}
                  className={inputClass}
                />
              </ViewOrEdit>
            </Field>
            <Field label="Willing to work anywhere in India?">
              <ViewOrEdit editing={editing} display={willingAnywhereInIndia ? "Yes" : "No"}>
                <select
                  value={willingAnywhereInIndia ? "yes" : "no"}
                  onChange={(e) => setWillingAnywhereInIndia(e.target.value === "yes")}
                  className={inputClass}
                >
                  <option value="no">No</option>
                  <option value="yes">Yes</option>
                </select>
              </ViewOrEdit>
            </Field>
            <Field label="Willing to work night/rotational shifts?">
              <ViewOrEdit editing={editing} display={willingNightShifts ? "Yes" : "No"}>
                <select
                  value={willingNightShifts ? "yes" : "no"}
                  onChange={(e) => setWillingNightShifts(e.target.value === "yes")}
                  className={inputClass}
                >
                  <option value="no">No</option>
                  <option value="yes">Yes</option>
                </select>
              </ViewOrEdit>
            </Field>
            <Field label="Willing to sign a service agreement / bond?">
              <ViewOrEdit editing={editing} display={willingToSignBond ? "Yes" : "No"}>
                <select
                  value={willingToSignBond ? "yes" : "no"}
                  onChange={(e) => setWillingToSignBond(e.target.value === "yes")}
                  className={inputClass}
                >
                  <option value="no">No</option>
                  <option value="yes">Yes</option>
                </select>
              </ViewOrEdit>
            </Field>
            <Field label="Maximum bond period you'd accept">
              <ViewOrEdit editing={editing} display={maxBondPeriod}>
                <input
                  type="text"
                  placeholder="e.g. 1 year"
                  value={maxBondPeriod}
                  onChange={(e) => setMaxBondPeriod(e.target.value)}
                  className={inputClass}
                />
              </ViewOrEdit>
            </Field>
            <Field label="Willing to work a non-development role if required?">
              <ViewOrEdit editing={editing} display={willingNonDevRole ? "Yes" : "No"}>
                <select
                  value={willingNonDevRole ? "yes" : "no"}
                  onChange={(e) => setWillingNonDevRole(e.target.value === "yes")}
                  className={inputClass}
                >
                  <option value="no">No</option>
                  <option value="yes">Yes</option>
                </select>
              </ViewOrEdit>
            </Field>
            <Field label="Willing to attend assessments/interviews at short notice?">
              <ViewOrEdit editing={editing} display={willingShortNoticeInterviews ? "Yes" : "No"}>
                <select
                  value={willingShortNoticeInterviews ? "yes" : "no"}
                  onChange={(e) => setWillingShortNoticeInterviews(e.target.value === "yes")}
                  className={inputClass}
                >
                  <option value="no">No</option>
                  <option value="yes">Yes</option>
                </select>
              </ViewOrEdit>
            </Field>
          </Section>

          <Section title="Languages">
            <Field label="Japanese language certification?">
              <ViewOrEdit editing={editing} display={japaneseCertified ? "Yes" : "No"}>
                <select
                  value={japaneseCertified ? "yes" : "no"}
                  onChange={(e) => setJapaneseCertified(e.target.value === "yes")}
                  className={inputClass}
                >
                  <option value="no">No</option>
                  <option value="yes">Yes</option>
                </select>
              </ViewOrEdit>
            </Field>
            <Field label="Japanese proficiency level">
              <ViewOrEdit editing={editing} display={japaneseProficiencyLevel}>
                <input
                  type="text"
                  placeholder="e.g. N3"
                  value={japaneseProficiencyLevel}
                  onChange={(e) => setJapaneseProficiencyLevel(e.target.value)}
                  className={inputClass}
                />
              </ViewOrEdit>
            </Field>
            <Field label="Other foreign languages known">
              <ViewOrEdit editing={editing} display={otherForeignLanguages}>
                <input
                  type="text"
                  placeholder="e.g. French, German"
                  value={otherForeignLanguages}
                  onChange={(e) => setOtherForeignLanguages(e.target.value)}
                  className={inputClass}
                />
              </ViewOrEdit>
            </Field>
          </Section>
        </form>
      </Card>

      {showProfile && student && <ProfileSheet student={student} onClose={() => setShowProfile(false)} />}
    </div>
  );
}
