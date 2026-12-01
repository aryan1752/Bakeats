import fs from "fs";
import os from "os";
import path from "path";

const PRIMARY_DATA_DIR = path.join(process.cwd(), "data");
const PRIMARY_DB_FILE = path.join(PRIMARY_DATA_DIR, "kvi_database.json");
const TMP_DATA_DIR = path.join(os.tmpdir(), "kvi_data");
const TMP_DB_FILE = path.join(TMP_DATA_DIR, "kvi_database.json");

export interface LocalDBData {
  students: any[];
  contacts: any[];
  scholarships: any[];
  enrollments: any[];
  materials: any[];
  notifications: any[];
  attendance: { [date: string]: { [studentId: string]: string } };
  fees: { [studentId: string]: { status: "paid" | "pending" | "overdue"; amount?: string; updatedAt?: string; stream?: string } };
  performance: any[];
}

function createEmptyDB(): LocalDBData {
  return {
    students: [],
    contacts: [],
    scholarships: [],
    enrollments: [],
    materials: [],
    notifications: [],
    attendance: {},
    fees: {},
    performance: []
  };
}

function normalizeDB(parsed: any): LocalDBData {
  return {
    students: Array.isArray(parsed?.students) ? parsed.students : [],
    contacts: Array.isArray(parsed?.contacts) ? parsed.contacts : [],
    scholarships: Array.isArray(parsed?.scholarships) ? parsed.scholarships : [],
    enrollments: Array.isArray(parsed?.enrollments) ? parsed.enrollments : [],
    materials: Array.isArray(parsed?.materials) ? parsed.materials : [],
    notifications: Array.isArray(parsed?.notifications) ? parsed.notifications : [],
    attendance: typeof parsed?.attendance === "object" && parsed?.attendance !== null ? parsed.attendance : {},
    fees: typeof parsed?.fees === "object" && parsed?.fees !== null ? parsed.fees : {},
    performance: Array.isArray(parsed?.performance) ? parsed.performance : []
  };
}

function resolveDbPaths(): { dir: string; file: string } {
  const cached = (global as any).__kvi_db_paths;
  if (cached) return cached;

  try {
    if (!fs.existsSync(PRIMARY_DATA_DIR)) {
      fs.mkdirSync(PRIMARY_DATA_DIR, { recursive: true });
    }
    fs.accessSync(PRIMARY_DATA_DIR, fs.constants.W_OK);
    const resolved = { dir: PRIMARY_DATA_DIR, file: PRIMARY_DB_FILE };
    (global as any).__kvi_db_paths = resolved;
    return resolved;
  } catch {
    try {
      if (!fs.existsSync(TMP_DATA_DIR)) {
        fs.mkdirSync(TMP_DATA_DIR, { recursive: true });
      }
    } catch {
      // ignore
    }
    const resolved = { dir: TMP_DATA_DIR, file: TMP_DB_FILE };
    (global as any).__kvi_db_paths = resolved;
    return resolved;
  }
}

function ensureDataFile(): LocalDBData {
  const { dir, file } = resolveDbPaths();

  try {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    if (!fs.existsSync(file)) {
      if ((global as any).__kvi_local_db) {
        const memData = normalizeDB((global as any).__kvi_local_db);
        fs.writeFileSync(file, JSON.stringify(memData, null, 2), "utf8");
        return memData;
      }
      if (file === TMP_DB_FILE && fs.existsSync(PRIMARY_DB_FILE)) {
        const seedRaw = fs.readFileSync(PRIMARY_DB_FILE, "utf8");
        const seedParsed = normalizeDB(JSON.parse(seedRaw));
        fs.writeFileSync(file, JSON.stringify(seedParsed, null, 2), "utf8");
        (global as any).__kvi_local_db = seedParsed;
        return seedParsed;
      }
      const empty = createEmptyDB();
      fs.writeFileSync(file, JSON.stringify(empty, null, 2), "utf8");
      (global as any).__kvi_local_db = empty;
      return empty;
    }

    const raw = fs.readFileSync(file, "utf8");
    const normalized = normalizeDB(JSON.parse(raw));
    (global as any).__kvi_local_db = normalized;
    return normalized;
  } catch (err) {
    console.warn("Failed reading DB file, using in-memory fallback:", err);
    if ((global as any).__kvi_local_db) {
      return normalizeDB((global as any).__kvi_local_db);
    }
    const empty = createEmptyDB();
    (global as any).__kvi_local_db = empty;
    return empty;
  }
}

function writeDataFile(data: LocalDBData): void {
  const normalized = normalizeDB(data);
  (global as any).__kvi_local_db = normalized;

  const { dir, file } = resolveDbPaths();
  try {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(file, JSON.stringify(normalized, null, 2), "utf8");
  } catch (err) {
    // Fallback to tmp if primary became read-only
    try {
      if (!fs.existsSync(TMP_DATA_DIR)) {
        fs.mkdirSync(TMP_DATA_DIR, { recursive: true });
      }
      fs.writeFileSync(TMP_DB_FILE, JSON.stringify(normalized, null, 2), "utf8");
      (global as any).__kvi_db_paths = { dir: TMP_DATA_DIR, file: TMP_DB_FILE };
    } catch (tmpErr) {
      console.error("Error writing to local database file:", err, tmpErr);
    }
  }
}

// ── Students API ──
export function getLocalStudents(): any[] {
  const db = ensureDataFile();
  return db.students;
}

export function addLocalStudent(student: any): any {
  const db = ensureDataFile();
  const id = student._id || student.id || `student_${Date.now()}`;
  const record = { ...student, _id: id, id };
  db.students.unshift(record);
  writeDataFile(db);
  return record;
}

export function deleteLocalStudent(id: string): boolean {
  const db = ensureDataFile();
  const prevCount = db.students.length;
  db.students = db.students.filter(s => String(s._id) !== String(id) && String(s.id) !== String(id));
  writeDataFile(db);
  return db.students.length < prevCount;
}

// ── Attendance API ──
export function getLocalAttendance(date?: string, stream?: string): { [studentId: string]: string } {
  const db = ensureDataFile();
  const targetDate = date || new Date().toISOString().split("T")[0];
  const dateRecords = db.attendance[targetDate] || {};
  return dateRecords;
}

export function saveLocalAttendance(date: string, records: { [studentId: string]: string }): void {
  const db = ensureDataFile();
  const targetDate = date || new Date().toISOString().split("T")[0];
  db.attendance[targetDate] = {
    ...(db.attendance[targetDate] || {}),
    ...records
  };
  writeDataFile(db);
}

// ── Fees API ──
export function getLocalFees(): { [studentId: string]: { status: "paid" | "pending" | "overdue"; amount?: string; updatedAt?: string; stream?: string } } {
  const db = ensureDataFile();
  return db.fees || {};
}

export function saveLocalFees(records: { [studentId: string]: { status: "paid" | "pending" | "overdue"; amount?: string; stream?: string } }): void {
  const db = ensureDataFile();
  const now = new Date().toISOString();
  for (const [studentId, rec] of Object.entries(records)) {
    db.fees[studentId] = {
      ...rec,
      updatedAt: now
    };
  }
  writeDataFile(db);
}

// ── Materials / Notes API ──
export function getLocalMaterials(stream?: string): any[] {
  const db = ensureDataFile();
  if (!stream || stream === "all") {
    return db.materials;
  }
  return db.materials.filter(m => m.stream === stream || m.stream === "all" || !m.stream);
}

export function addLocalMaterial(material: any): any {
  const db = ensureDataFile();
  const id = material._id || `mat_${Date.now()}`;
  const record = {
    ...material,
    _id: id,
    id,
    uploaded_at: material.uploaded_at || new Date().toISOString()
  };
  db.materials.unshift(record);
  writeDataFile(db);
  return record;
}

export function deleteLocalMaterial(id: string): boolean {
  const db = ensureDataFile();
  const prevCount = db.materials.length;
  db.materials = db.materials.filter(m => String(m._id) !== String(id) && String(m.id) !== String(id));
  writeDataFile(db);
  return db.materials.length < prevCount;
}

// ── Enrollments API ──
export function getLocalEnrollments(): any[] {
  const db = ensureDataFile();
  return db.enrollments;
}

export function addLocalEnrollment(enrollment: any): any {
  const db = ensureDataFile();
  const id = enrollment._id || `enr_${Date.now()}`;
  const record = {
    ...enrollment,
    _id: id,
    id,
    status: enrollment.status || "pending",
    created_at: enrollment.created_at || new Date().toISOString()
  };
  db.enrollments.unshift(record);
  writeDataFile(db);
  return record;
}

export function updateLocalEnrollmentStatus(id: string, status: string): boolean {
  const db = ensureDataFile();
  let found = false;
  for (const item of db.enrollments) {
    if (String(item._id) === String(id) || String(item.id) === String(id)) {
      item.status = status;
      found = true;
      break;
    }
  }
  if (found) {
    writeDataFile(db);
  }
  return found;
}

// ── Scholarships API ──
export function getLocalScholarships(): any[] {
  const db = ensureDataFile();
  return db.scholarships;
}

export function addLocalScholarship(scholarship: any): any {
  const db = ensureDataFile();
  const id = scholarship._id || `sch_${Date.now()}`;
  const record = {
    ...scholarship,
    _id: id,
    id,
    status: scholarship.status || "pending",
    created_at: scholarship.created_at || new Date().toISOString()
  };
  db.scholarships.unshift(record);
  writeDataFile(db);
  return record;
}

export function updateLocalScholarshipStatus(id: string, status: string): boolean {
  const db = ensureDataFile();
  let found = false;
  for (const item of db.scholarships) {
    if (String(item._id) === String(id) || String(item.id) === String(id)) {
      item.status = status;
      found = true;
      break;
    }
  }
  if (found) {
    writeDataFile(db);
  }
  return found;
}

// ── Contacts / Enquiries API ──
export function getLocalContacts(): any[] {
  const db = ensureDataFile();
  return db.contacts;
}

export function addLocalContact(contact: any): any {
  const db = ensureDataFile();
  const id = contact._id || `contact_${Date.now()}`;
  const record = {
    ...contact,
    _id: id,
    id,
    created_at: contact.created_at || new Date().toISOString()
  };
  db.contacts.unshift(record);
  writeDataFile(db);
  return record;
}

// ── Notifications / Broadcasts API ──
export function getLocalNotifications(stream?: string): any[] {
  const db = ensureDataFile();
  if (!stream || stream === "all") {
    return db.notifications;
  }
  return db.notifications.filter(n => n.stream === stream || n.stream === "all" || !n.stream);
}

export function addLocalNotification(notification: any): any {
  const db = ensureDataFile();
  const id = notification._id || `notif_${Date.now()}`;
  const record = {
    ...notification,
    _id: id,
    id,
    created_at: notification.created_at || new Date().toISOString()
  };
  db.notifications.unshift(record);
  writeDataFile(db);
  return record;
}

export function deleteLocalNotification(id: string): boolean {
  const db = ensureDataFile();
  const prevCount = db.notifications.length;
  db.notifications = db.notifications.filter(n => String(n._id) !== String(id) && String(n.id) !== String(id));
  writeDataFile(db);
  return db.notifications.length < prevCount;
}

// ── Performance / Test Marks API ──
export function getLocalPerformance(studentId?: string): any[] {
  const db = ensureDataFile();
  if (!studentId) return db.performance;
  return db.performance.filter(p => String(p.student_id) === String(studentId));
}

export function addLocalPerformance(record: any): any {
  const db = ensureDataFile();
  const id = record._id || `perf_${Date.now()}`;
  const item = {
    ...record,
    _id: id,
    id,
    created_at: record.created_at || new Date().toISOString()
  };
  db.performance.unshift(item);
  writeDataFile(db);
  return item;
}
