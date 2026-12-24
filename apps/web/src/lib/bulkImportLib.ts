import { initializeApp, deleteApp } from "firebase/app";
import { getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut } from "firebase/auth";
import { ref, update, get, serverTimestamp } from "firebase/database";
import { db, firebaseConfig } from "../firebase/config";
import { DB_NODES } from "@placement-app/types";
import type { Department, EntranceExamType, Gender, PgProgram } from "@placement-app/types";
import { PG_PROGRAMS_BY_DEPARTMENT } from "@placement-app/types";

/** Column headers this expects, normalized (lowercased, punctuation/spaces
 * stripped) so minor formatting differences in a pasted sheet still match.
 * Keyed to the exact columns from the source roster (roll number, name,
 * gender, branch, CGPA, backlogs, passout year, phone, DOB, 10th/12th
 * percentage+year, college email, personal email, resume link). */
export function normalizeHeader(h: string): string {
  return h.toLowerCase().replace(/[^a-z0-9]/g, "");
}

const HEADER_MAP: Record<string, string> = {
  [normalizeHeader("Roll Number")]: "rollNo",
  [normalizeHeader("Roll No")]: "rollNo",
  [normalizeHeader("Full Name(As per Aadhar)")]: "name",
  [normalizeHeader("Full Name")]: "name",
  [normalizeHeader("Name")]: "name",
  [normalizeHeader("Gender")]: "gender",
  [normalizeHeader("Branch")]: "department",
  [normalizeHeader("DEPT")]: "department",
  [normalizeHeader("Department")]: "department",
  [normalizeHeader("PG Program")]: "pgProgram",
  [normalizeHeader("PG Programme")]: "pgProgram",
  [normalizeHeader("B.Tech CGPA")]: "cgpa",
  [normalizeHeader("CGPA")]: "cgpa",
  [normalizeHeader("Backlogs")]: "activeBacklogs",
  [normalizeHeader("Year of Passedout")]: "batchYear",
  [normalizeHeader("Batch")]: "batchYear",
  [normalizeHeader("Batch Year")]: "batchYear",
  [normalizeHeader("Current Semester")]: "currentSemester",
  [normalizeHeader("Semester")]: "currentSemester",
  [normalizeHeader("Phone Number")]: "studentPhone",
  [normalizeHeader("Student Phone")]: "studentPhone",
  [normalizeHeader("Mobile Number")]: "studentPhone",
  [normalizeHeader("Date of Birth")]: "dateOfBirth",
  [normalizeHeader("X Class Percentage %")]: "tenthPercentage",
  [normalizeHeader("10th Percentage")]: "tenthPercentage",
  [normalizeHeader("X Class Year of passing")]: "tenthYearOfPassing",
  [normalizeHeader("10th Year Of Passing")]: "tenthYearOfPassing",
  [normalizeHeader("10th School")]: "tenthSchool",
  [normalizeHeader("XII/Diploma Percentage %")]: "twelfthPercentage",
  [normalizeHeader("12th Percentage")]: "twelfthPercentage",
  [normalizeHeader("XII/Diploma Year of passing")]: "twelfthYearOfPassing",
  [normalizeHeader("12th Year Of Passing")]: "twelfthYearOfPassing",
  [normalizeHeader("12th School")]: "twelfthSchool",
  [normalizeHeader("Email Address (College Domain Mail ID)")]: "email",
  [normalizeHeader("Email")]: "email",
  [normalizeHeader("College Email")]: "email",
  [normalizeHeader("Personal Email")]: "personalEmail",
  [normalizeHeader("Parent Name")]: "parentName",
  [normalizeHeader("Parent Phone")]: "parentPhone",
  [normalizeHeader("Address")]: "address",
  [normalizeHeader("Entrance Type")]: "entranceType",
  [normalizeHeader("EAMCET/ECET")]: "entranceType",
  [normalizeHeader("Rank")]: "entranceRank",
  [normalizeHeader("Entrance Rank")]: "entranceRank",
  [normalizeHeader("Resume Link (It should be accessible by everyone)")]: "resumeUrl",
  [normalizeHeader("Resume Link")]: "resumeUrl",
  [normalizeHeader("Latest Resume")]: "resumeUrl",
  [normalizeHeader("LinkedIn Profile Link")]: "linkedinUrl",
  [normalizeHeader("GitHub Profile Link")]: "githubUrl",
  [normalizeHeader("Portfolio Website Link")]: "portfolioUrl",
  [normalizeHeader("LeetCode Profile Link")]: "leetcodeUrl",
  [normalizeHeader("HackerRank Profile Link")]: "hackerrankUrl",
  [normalizeHeader("CodeChef Profile Link")]: "codechefUrl",
  [normalizeHeader("GeeksforGeeks Profile")]: "gfgUrl",
  [normalizeHeader("Vedic.dev Profile Link")]: "vedicDevUrl",
  [normalizeHeader("Primary Programming Language")]: "primaryLanguage",
  [normalizeHeader("Academic Gap")]: "academicGap",
  [normalizeHeader("History of Backlogs")]: "backlogHistory",
  [normalizeHeader("Are you willing to relocate for a job?")]: "willingToRelocate",
  [normalizeHeader("Preferred Job Locations")]: "preferredLocations",
  [normalizeHeader("Are you willing to work anywhere in India based on company requirements?")]: "willingAnywhereInIndia",
  [normalizeHeader("Are you willing to work in night shifts / rotational shifts?")]: "willingNightShifts",
  [normalizeHeader("Are you willing to sign a service agreement / bond?")]: "willingToSignBond",
  [normalizeHeader("Maximum Bond Period You Are Willing to Accept")]: "maxBondPeriod",
  [normalizeHeader("Are you willing to work in a non-development role if required by the company?")]: "willingNonDevRole",
  [normalizeHeader("Are you willing to attend company-specific assessments and interviews at short notice?")]: "willingShortNoticeInterviews",
  [normalizeHeader("Do you have any Japanese language certification?")]: "japaneseCertified",
  [normalizeHeader("Japanese Language Proficiency Level (if applicable)")]: "japaneseProficiencyLevel",
  [normalizeHeader("Other Foreign Languages Known")]: "otherForeignLanguages",
  // Password is always the roll number (see createBulkStudent) — mapped here
  // only so a "Password" column in the sheet doesn't show up as unmapped;
  // parseStudentRows below warns if it's present but doesn't match the roll number.
  [normalizeHeader("Password")]: "password",
};

// A sheet's academic-record section is at least as often one column per
// semester ("Sem 1", "Sem 2", ...) as a single CGPA figure — each cell is
// that semester's SGPA. Field names are "sgpaSem1".."sgpaSem{MAX}", kept
// flat (not nested) so they go through the exact same HEADER_MAP/get()
// machinery as every other column; writeStudentRecords assembles them
// into the actual Student.semesterWiseSgpa shape below.
export const MAX_SGPA_SEMESTERS = 8;
for (let i = 1; i <= MAX_SGPA_SEMESTERS; i++) {
  HEADER_MAP[normalizeHeader(`Sem ${i}`)] = `sgpaSem${i}`;
  HEADER_MAP[normalizeHeader(`Semester ${i}`)] = `sgpaSem${i}`;
  HEADER_MAP[normalizeHeader(`Sem ${i} SGPA`)] = `sgpaSem${i}`;
  HEADER_MAP[normalizeHeader(`Semester ${i} SGPA`)] = `sgpaSem${i}`;
}

const DEPARTMENT_ALIASES: Record<string, Department> = {
  cse: "CSE",
  computerscience: "CSE",
  computerscienceengineering: "CSE",
  ece: "ECE",
  electronicsandcommunication: "ECE",
  electronicsandcommunicationengineering: "ECE",
  eee: "EEE",
  electricalandelectronics: "EEE",
  electricalandelectronicsengineering: "EEE",
  mech: "MECH",
  mechanical: "MECH",
  mechanicalengineering: "MECH",
  civil: "CIVIL",
  civilengineering: "CIVIL",
  it: "IT",
  informationtechnology: "IT",
  aiml: "AI&ML",
  aiandml: "AI&ML",
  artificialintelligenceandmachinelearning: "AI&ML",
  aids: "AI&DS",
  aianddatascience: "AI&DS",
  artificialintelligenceanddatascience: "AI&DS",
  csbs: "CS&BS",
  csandbs: "CS&BS",
  computerscienceandbusinesssystems: "CS&BS",
};

export function parseDepartment(raw: string): { value: Department; warning?: string } {
  const key = normalizeHeader(raw);
  const mapped = DEPARTMENT_ALIASES[key];
  if (mapped) return { value: mapped };
  return { value: "OTHER", warning: `Branch "${raw}" not recognized — set to OTHER, please fix manually` };
}

// Keyed the same way DEPARTMENT_ALIASES normalizes branch names, so "M.Tech
// CSE(AI&ML)" and "mtech cse ai ml" both still match.
const PG_PROGRAM_ALIASES: Record<string, PgProgram> = Object.fromEntries(
  Object.values(PG_PROGRAMS_BY_DEPARTMENT)
    .flat()
    .map((p) => [normalizeHeader(p), p])
);

/** Blank means UG (the default, by far the common case) — not an error.
 * A non-blank value that isn't one of the fixed 5 program names, or isn't
 * actually offered under this row's own department, is left blank with a
 * warning rather than silently assigning the wrong program. */
export function parsePgProgram(raw: string, department: Department): { value: PgProgram | undefined; warning?: string } {
  const key = normalizeHeader(raw);
  if (!key) return { value: undefined };
  const mapped = PG_PROGRAM_ALIASES[key];
  if (!mapped) return { value: undefined, warning: `PG program "${raw}" not recognized — left as UG, please fix manually` };
  const allowed = PG_PROGRAMS_BY_DEPARTMENT[department] ?? [];
  if (!allowed.includes(mapped)) {
    return { value: undefined, warning: `PG program "${raw}" isn't offered under ${department} — left as UG, please fix manually` };
  }
  return { value: mapped };
}

export function parseGender(raw: string): { value: Gender; warning?: string } {
  const key = normalizeHeader(raw);
  if (["m", "male"].includes(key)) return { value: "male" };
  if (["f", "female"].includes(key)) return { value: "female" };
  if (["o", "other"].includes(key)) return { value: "other" };
  if (!key) return { value: "prefer_not_to_say" };
  return { value: "prefer_not_to_say", warning: `Gender "${raw}" not recognized` };
}

export function parseYesNo(raw: string): { value: boolean | undefined; warning?: string } {
  const key = normalizeHeader(raw);
  if (!key) return { value: undefined };
  if (["y", "yes", "true", "1"].includes(key)) return { value: true };
  if (["n", "no", "false", "0"].includes(key)) return { value: false };
  return { value: undefined, warning: `"${raw}" not recognized as Yes/No — left blank` };
}

export function parseEntranceType(raw: string): { value: EntranceExamType | undefined; warning?: string } {
  const key = normalizeHeader(raw);
  if (!key) return { value: undefined };
  if (key === "eamcet") return { value: "EAMCET" };
  if (key === "ecet") return { value: "ECET" };
  return { value: undefined, warning: `Entrance type "${raw}" not recognized — expected EAMCET or ECET, left blank` };
}

/** Indian sheets are almost always DD/MM/YYYY, not the US MM/DD/YYYY that
 * Date.parse assumes — parsing that ambiguity wrong silently swaps day and
 * month, so this parses DD/MM/YYYY explicitly first. */
export function parseIndianDate(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const parts = trimmed.split(/[/.-]/);
  if (parts.length === 3) {
    const d = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10);
    let y = parseInt(parts[2], 10);
    if (y < 100) y += 2000;
    if (d >= 1 && d <= 31 && m >= 1 && m <= 12 && y > 1900) {
      const date = new Date(y, m - 1, d);
      if (!isNaN(date.getTime())) return date.getTime();
    }
  }
  const fallback = Date.parse(trimmed);
  return isNaN(fallback) ? undefined : fallback;
}

export function parseNumber(raw: string): number | undefined {
  const n = parseFloat(raw.trim());
  return isNaN(n) ? undefined : n;
}

/** Current Semester specifically — a sheet column for this is at least as
 * often "Sem 3"/"Semester 3"/"3rd Sem" as a bare "3", and parseNumber (a
 * plain parseFloat) rejects all of those outright since they don't start
 * with a digit. Pulls out the first run of digits instead, so the word
 * around it doesn't matter. */
export function parseSemesterNumber(raw: string): number | undefined {
  const match = raw.match(/\d+/);
  return match ? Number(match[0]) : undefined;
}

export interface ParsedStudentRow {
  rowIndex: number; // 1-based within the pasted data, for error display
  rollNo: string;
  name: string;
  gender: Gender;
  department: Department;
  pgProgram?: PgProgram;
  cgpa: number;
  activeBacklogs: number;
  batchYear: number;
  currentSemester?: number; // defaults to 8 (final year) in writeStudentRecords when the column's absent
  semesterWiseSgpa?: Record<string, number>; // { sem1: 8.2, sem2: 7.9, ... } from "Sem 1"/"Sem 2"/... columns
  studentPhone: string;
  dateOfBirth?: number;
  tenthPercentage?: number;
  tenthYearOfPassing?: number;
  tenthSchool?: string;
  twelfthPercentage?: number;
  twelfthYearOfPassing?: number;
  twelfthSchool?: string;
  entranceType?: EntranceExamType;
  entranceRank?: string; // usually numeric, but can be a category like "SPOT" or "BCAT" — see the Student.entranceRank doc comment
  email: string; // college email — becomes the login
  personalEmail: string;
  parentName: string;
  parentPhone: string;
  address: string;
  resumeUrl: string;
  linkedinUrl: string;
  githubUrl: string;
  portfolioUrl: string;
  leetcodeUrl: string;
  hackerrankUrl: string;
  codechefUrl: string;
  gfgUrl: string;
  vedicDevUrl: string;
  primaryLanguage: string;
  academicGap?: boolean;
  backlogHistory: string;
  willingToRelocate?: boolean;
  preferredLocations: string;
  willingAnywhereInIndia?: boolean;
  willingNightShifts?: boolean;
  willingToSignBond?: boolean;
  maxBondPeriod: string;
  willingNonDevRole?: boolean;
  willingShortNoticeInterviews?: boolean;
  japaneseCertified?: boolean;
  japaneseProficiencyLevel: string;
  otherForeignLanguages: string;
  warnings: string[];
  errors: string[]; // non-empty means this row can't be imported as-is
}

export interface ParseResult {
  rows: ParsedStudentRow[];
  unmappedHeaders: string[];
}

export function parseStudentRows(headers: string[], rawRows: string[][]): ParseResult {
  const fieldIndex: Record<string, number> = {};
  const unmappedHeaders: string[] = [];
  headers.forEach((h, i) => {
    const field = HEADER_MAP[normalizeHeader(h)];
    if (field) fieldIndex[field] = i;
    else if (h.trim()) unmappedHeaders.push(h);
  });

  const get = (row: string[], field: string) => (fieldIndex[field] != null ? (row[fieldIndex[field]] ?? "").trim() : "");

  const rows = rawRows.map((row, i): ParsedStudentRow => {
    const warnings: string[] = [];
    const errors: string[] = [];

    const rollNo = get(row, "rollNo");
    if (!rollNo) errors.push("Missing roll number");
    if (rollNo && rollNo.length < 6) warnings.push("Roll number is under 6 characters — it's used as the temporary password, Firebase requires 6+");

    const passwordCol = get(row, "password");
    if (passwordCol && passwordCol !== rollNo) warnings.push(`Password column "${passwordCol}" ignored — login password is always the roll number`);

    const name = get(row, "name");
    if (!name) errors.push("Missing name");

    const email = get(row, "email");
    if (!email || !email.includes("@")) errors.push("Missing or invalid college email");

    const { value: department, warning: deptWarning } = parseDepartment(get(row, "department"));
    if (deptWarning) warnings.push(deptWarning);

    const { value: pgProgram, warning: pgProgramWarning } = parsePgProgram(get(row, "pgProgram"), department);
    if (pgProgramWarning) warnings.push(pgProgramWarning);

    const { value: gender, warning: genderWarning } = parseGender(get(row, "gender"));
    if (genderWarning) warnings.push(genderWarning);

    const cgpaRaw = get(row, "cgpa");
    const cgpa = parseNumber(cgpaRaw);
    if (cgpa == null) errors.push(`CGPA "${cgpaRaw}" isn't a number`);

    const backlogsRaw = get(row, "activeBacklogs");
    const activeBacklogs = backlogsRaw ? parseNumber(backlogsRaw) : 0;
    if (activeBacklogs == null) warnings.push(`Backlogs "${backlogsRaw}" isn't a number — set to 0`);

    const batchYearRaw = get(row, "batchYear");
    const batchYear = parseNumber(batchYearRaw);
    // Blocking, not a warning: this used to silently fall back to the
    // current calendar year, which is wrong for every student it applied to
    // (their actual passout year) and quietly split the roster across two
    // batches — see the database.rules.json / StudentMasterReport batch
    // filter conversation. Treat a bad value the same as a bad rollNo/name/CGPA.
    if (batchYear == null) errors.push(`Passout year "${batchYearRaw}" isn't a number`);

    // Optional — absent means writeStudentRecords falls back to 8 (final
    // year), the original assumption this tool was built around. Given,
    // not blocking: now that bulk import covers every batch year (not just
    // a graduating CSE roster), a bad value shouldn't stop the whole row.
    const currentSemesterRaw = get(row, "currentSemester");
    const currentSemester = currentSemesterRaw ? parseSemesterNumber(currentSemesterRaw) : undefined;
    if (currentSemesterRaw && currentSemester == null) warnings.push(`Semester "${currentSemesterRaw}" isn't a number — defaulted to 8`);

    const semesterWiseSgpa: Record<string, number> = {};
    for (let sem = 1; sem <= MAX_SGPA_SEMESTERS; sem++) {
      const raw = get(row, `sgpaSem${sem}`);
      if (!raw) continue;
      const n = parseNumber(raw);
      if (n == null) warnings.push(`Sem ${sem} SGPA "${raw}" isn't a number — skipped`);
      else semesterWiseSgpa[`sem${sem}`] = n;
    }

    const dateOfBirth = parseIndianDate(get(row, "dateOfBirth"));
    if (get(row, "dateOfBirth") && !dateOfBirth) warnings.push("Date of birth couldn't be parsed");

    const tenthPercentage = parseNumber(get(row, "tenthPercentage"));
    const tenthYearOfPassing = parseNumber(get(row, "tenthYearOfPassing"));
    const twelfthPercentage = parseNumber(get(row, "twelfthPercentage"));
    const twelfthYearOfPassing = parseNumber(get(row, "twelfthYearOfPassing"));

    const { value: entranceType, warning: entranceTypeWarning } = parseEntranceType(get(row, "entranceType"));
    if (entranceTypeWarning) warnings.push(entranceTypeWarning);
    // Free text — usually a number, but "SPOT"/"BCAT" for category-admitted
    // students who were never assigned an entrance exam rank at all.
    const entranceRank = get(row, "entranceRank") || undefined;

    const resumeUrl = get(row, "resumeUrl");
    if (!resumeUrl) warnings.push("No resume link");

    const { value: academicGap, warning: academicGapWarning } = parseYesNo(get(row, "academicGap"));
    if (academicGapWarning) warnings.push(`Academic gap: ${academicGapWarning}`);
    const { value: willingToRelocate, warning: relocateWarning } = parseYesNo(get(row, "willingToRelocate"));
    if (relocateWarning) warnings.push(`Willing to relocate: ${relocateWarning}`);
    const { value: willingAnywhereInIndia, warning: anywhereWarning } = parseYesNo(get(row, "willingAnywhereInIndia"));
    if (anywhereWarning) warnings.push(`Willing anywhere in India: ${anywhereWarning}`);
    const { value: willingNightShifts, warning: nightShiftsWarning } = parseYesNo(get(row, "willingNightShifts"));
    if (nightShiftsWarning) warnings.push(`Willing night shifts: ${nightShiftsWarning}`);
    const { value: willingToSignBond, warning: bondWarning } = parseYesNo(get(row, "willingToSignBond"));
    if (bondWarning) warnings.push(`Willing to sign bond: ${bondWarning}`);
    const { value: willingNonDevRole, warning: nonDevWarning } = parseYesNo(get(row, "willingNonDevRole"));
    if (nonDevWarning) warnings.push(`Willing non-dev role: ${nonDevWarning}`);
    const { value: willingShortNoticeInterviews, warning: shortNoticeWarning } = parseYesNo(get(row, "willingShortNoticeInterviews"));
    if (shortNoticeWarning) warnings.push(`Willing short-notice interviews: ${shortNoticeWarning}`);
    const { value: japaneseCertified, warning: japaneseWarning } = parseYesNo(get(row, "japaneseCertified"));
    if (japaneseWarning) warnings.push(`Japanese certification: ${japaneseWarning}`);

    return {
      rowIndex: i + 1,
      rollNo,
      name,
      gender,
      department,
      pgProgram,
      cgpa: cgpa ?? 0,
      activeBacklogs: activeBacklogs ?? 0,
      batchYear: batchYear ?? 0, // never used: batchYear==null already pushed a blocking error above
      currentSemester,
      semesterWiseSgpa: Object.keys(semesterWiseSgpa).length > 0 ? semesterWiseSgpa : undefined,
      studentPhone: get(row, "studentPhone"),
      dateOfBirth,
      tenthPercentage,
      tenthYearOfPassing,
      tenthSchool: get(row, "tenthSchool"),
      twelfthPercentage,
      twelfthYearOfPassing,
      twelfthSchool: get(row, "twelfthSchool"),
      entranceType,
      entranceRank,
      email,
      personalEmail: get(row, "personalEmail"),
      parentName: get(row, "parentName"),
      parentPhone: get(row, "parentPhone"),
      address: get(row, "address"),
      resumeUrl,
      linkedinUrl: get(row, "linkedinUrl"),
      githubUrl: get(row, "githubUrl"),
      portfolioUrl: get(row, "portfolioUrl"),
      leetcodeUrl: get(row, "leetcodeUrl"),
      hackerrankUrl: get(row, "hackerrankUrl"),
      codechefUrl: get(row, "codechefUrl"),
      gfgUrl: get(row, "gfgUrl"),
      vedicDevUrl: get(row, "vedicDevUrl"),
      primaryLanguage: get(row, "primaryLanguage"),
      academicGap,
      backlogHistory: get(row, "backlogHistory"),
      willingToRelocate,
      preferredLocations: get(row, "preferredLocations"),
      willingAnywhereInIndia,
      willingNightShifts,
      willingToSignBond,
      maxBondPeriod: get(row, "maxBondPeriod"),
      willingNonDevRole,
      willingShortNoticeInterviews,
      japaneseCertified,
      japaneseProficiencyLevel: get(row, "japaneseProficiencyLevel"),
      otherForeignLanguages: get(row, "otherForeignLanguages"),
      warnings,
      errors,
    };
  });

  return { rows, unmappedHeaders };
}

export type CreateBulkStudentResult = { uid: string } | { alreadyExists: true } | { error: string };

/** Same secondary-app technique as createStaffAccount (in staffAuthActions.ts)
 * — creating a user on the primary auth instance would sign the admin out.
 * Password is the roll number (confirmed choice — students change it after
 * first login; there's no backend to force-reset it to the roll number later,
 * only the standard Firebase "forgot password" email flow going forward). */
export async function createBulkStudent(row: ParsedStudentRow): Promise<CreateBulkStudentResult> {
  const secondaryApp = initializeApp(firebaseConfig, `secondary-bulk-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  try {
    const secondaryAuth = getAuth(secondaryApp);

    let uid: string;
    try {
      const cred = await createUserWithEmailAndPassword(secondaryAuth, row.email, row.rollNo);
      uid = cred.user.uid;
    } catch (createErr) {
      // "email-already-in-use" almost always means a previous import attempt
      // created this Auth login but never finished the DB write (rules
      // rejection, closed tab, dropped connection mid-import) — an orphaned
      // account with the roll number still as its password. Recover it by
      // signing in rather than reporting a false "already exists" failure.
      const code = (createErr as { code?: string }).code;
      if (code !== "auth/email-already-in-use") throw createErr;
      const cred = await signInWithEmailAndPassword(secondaryAuth, row.email, row.rollNo);
      uid = cred.user.uid;
    }

    const existing = await get(ref(db, `${DB_NODES.students}/${uid}`));
    if (existing.exists()) {
      await signOut(secondaryAuth);
      return { alreadyExists: true };
    }

    try {
      await writeStudentRecords(uid, row);
    } catch (writeErr) {
      // The auth account exists but has no /users or /students record — a
      // dept-scoped coordinator importing a row for a different department
      // hits exactly this (rules deny the write after the account already
      // exists). Delete it rather than leave an orphaned login with no
      // profile and an email that's now permanently "taken".
      await secondaryAuth.currentUser?.delete().catch(() => {});
      throw writeErr;
    }

    await signOut(secondaryAuth);
    return { uid };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Unknown error" };
  } finally {
    await deleteApp(secondaryApp);
  }
}

async function writeStudentRecords(uid: string, row: ParsedStudentRow) {
    const studentRecord: Record<string, unknown> = {
      studentId: uid,
      uid,
      campusId: "main",
      rollNo: row.rollNo,
      name: row.name,
      email: row.email,
      department: row.department,
      batchYear: row.batchYear,
      ...(row.pgProgram ? { pgProgram: row.pgProgram } : {}),
      currentSemester: row.currentSemester ?? 8, // defaults to final year unless a Current Semester column says otherwise
      ...(row.semesterWiseSgpa ? { semesterWiseSgpa: row.semesterWiseSgpa } : {}),
      cgpa: row.cgpa,
      activeBacklogs: row.activeBacklogs,
      gender: row.gender,
      skills: [],
      profileComplete: true,
      placementStatus: "not_placed",
      isAlumni: false,
      verifiedByFaculty: true, // sourced from the college's own official roster, not self-reported
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (row.studentPhone) studentRecord.studentPhone = row.studentPhone;
    if (row.personalEmail) studentRecord.personalEmail = row.personalEmail;
    if (row.parentName) studentRecord.parentName = row.parentName;
    if (row.parentPhone) studentRecord.parentPhone = row.parentPhone;
    if (row.address) studentRecord.address = row.address;
    if (row.dateOfBirth) studentRecord.dateOfBirth = row.dateOfBirth;
    if (row.tenthPercentage != null) studentRecord.tenthPercentage = row.tenthPercentage;
    if (row.tenthYearOfPassing != null) studentRecord.tenthYearOfPassing = row.tenthYearOfPassing;
    if (row.tenthSchool) studentRecord.tenthSchool = row.tenthSchool;
    if (row.twelfthPercentage != null) studentRecord.twelfthPercentage = row.twelfthPercentage;
    if (row.twelfthYearOfPassing != null) studentRecord.twelfthYearOfPassing = row.twelfthYearOfPassing;
    if (row.twelfthSchool) studentRecord.twelfthSchool = row.twelfthSchool;
    if (row.entranceType) studentRecord.entranceType = row.entranceType;
    if (row.entranceRank) studentRecord.entranceRank = row.entranceRank;
    if (row.resumeUrl) studentRecord.resumeUrl = row.resumeUrl;
    if (row.linkedinUrl) studentRecord.linkedinUrl = row.linkedinUrl;
    if (row.githubUrl) studentRecord.githubUrl = row.githubUrl;
    if (row.portfolioUrl) studentRecord.portfolioUrl = row.portfolioUrl;
    if (row.leetcodeUrl) studentRecord.leetcodeUrl = row.leetcodeUrl;
    if (row.hackerrankUrl) studentRecord.hackerrankUrl = row.hackerrankUrl;
    if (row.codechefUrl) studentRecord.codechefUrl = row.codechefUrl;
    if (row.gfgUrl) studentRecord.gfgUrl = row.gfgUrl;
    if (row.vedicDevUrl) studentRecord.vedicDevUrl = row.vedicDevUrl;
    if (row.primaryLanguage) studentRecord.primaryLanguage = row.primaryLanguage;
    if (row.academicGap != null) studentRecord.academicGap = row.academicGap;
    if (row.backlogHistory) studentRecord.backlogHistory = row.backlogHistory;

    const jobPreferences: Record<string, unknown> = {};
    if (row.willingToRelocate != null) jobPreferences.willingToRelocate = row.willingToRelocate;
    if (row.preferredLocations) jobPreferences.preferredLocations = row.preferredLocations;
    if (row.willingAnywhereInIndia != null) jobPreferences.willingAnywhereInIndia = row.willingAnywhereInIndia;
    if (row.willingNightShifts != null) jobPreferences.willingNightShifts = row.willingNightShifts;
    if (row.willingToSignBond != null) jobPreferences.willingToSignBond = row.willingToSignBond;
    if (row.maxBondPeriod) jobPreferences.maxBondPeriod = row.maxBondPeriod;
    if (row.willingNonDevRole != null) jobPreferences.willingNonDevRole = row.willingNonDevRole;
    if (row.willingShortNoticeInterviews != null) jobPreferences.willingShortNoticeInterviews = row.willingShortNoticeInterviews;
    if (Object.keys(jobPreferences).length > 0) studentRecord.jobPreferences = jobPreferences;

    const languageSkills: Record<string, unknown> = {};
    if (row.japaneseCertified != null) languageSkills.japaneseCertified = row.japaneseCertified;
    if (row.japaneseProficiencyLevel) languageSkills.japaneseProficiencyLevel = row.japaneseProficiencyLevel;
    if (row.otherForeignLanguages) languageSkills.otherForeignLanguages = row.otherForeignLanguages;
    if (Object.keys(languageSkills).length > 0) studentRecord.languageSkills = languageSkills;

    await update(ref(db), {
      [`${DB_NODES.users}/${uid}`]: {
        uid,
        email: row.email,
        name: row.name,
        role: "student",
        campusId: "main",
        createdAt: serverTimestamp(),
        isActive: true,
      },
      [`${DB_NODES.students}/${uid}`]: studentRecord,
      [`${DB_NODES.departmentIndex}/${row.department}/${uid}`]: true,
    });
}
