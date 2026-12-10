// Private, owner-managed accounting records. No payment-provider connections.
const crypto = require("node:crypto");
const fail = (message, field = "", statusCode = 400) => Object.assign(new Error(message), { statusCode, field });
const MAX_MONEY = 999999999; // Sen; keep multiplication and report totals bounded.
const idPattern = /^[a-zA-Z0-9_-]{1,100}$/;
function text(value, label, max, required = true) {
  if (typeof value !== "string" || value.trim().length > max ||
      /[\x00-\x1f\x7f]/.test(value) || (required && !value.trim())) {
    throw fail(`Enter ${label}, within ${max} characters.`, label);
  }
  return value.trim();
}
function amount(value, label, maximum = MAX_MONEY) {
  if (typeof value !== "number" || !Number.isFinite(value) || !/^\d+(?:\.\d{1,2})?$/.test(String(value))) {
    throw fail(`Enter ${label} as a positive number or zero, with up to two decimal places.`, label);
  }
  const [whole, fraction = ""] = String(value).split(".");
  const sen = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(sen) || sen > maximum) throw fail(`${label} is too large.`, label);
  return sen;
}
function validDate(value) {
  if (typeof value !== "string" || !/^(?:19|20|21)\d{2}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
const malaysiaToday = (now = Date.now()) => new Date(now + 8 * 3600000).toISOString().slice(0, 10);
function roundShare(sen, basisPoints) {
  return Number((BigInt(sen) * BigInt(basisPoints) + 5000n) / 10000n);
}

function ensureTeacherCodes(database) {
  database.commissionTeachers ||= [];
  const used = new Set(database.commissionTeachers.map((teacher) => teacher.code));
  let next = database.commissionTeachers.reduce((maximum, teacher) =>
    Math.max(maximum, Number(teacher.code.slice(4)) || 0), 0);
  let changed = false;
  for (const tutor of database.tutors || []) {
    if (database.commissionTeachers.some((teacher) => teacher.tutorId === tutor.id)) continue;
    let code;
    do { code = `TCH-${String(++next).padStart(3, "0")}`; } while (used.has(code));
    database.commissionTeachers.push({ tutorId: tutor.id, code, preparationFee: 0 });
    used.add(code);
    changed = true;
  }
  return changed;
}

function teacherList(database) {
  return (database.commissionTeachers || []).map((record) => {
    const tutor = database.tutors.find((item) => item.id === record.tutorId);
    return { ...record, name: tutor?.name || "Former contributor", subjects: tutor?.subjects || [],
      available: Boolean(tutor && (!tutor.applicationId || tutor.applicationStatus === "approved")) };
  });
}

function saveTeacherFee(database, tutorId, body) {
  ensureTeacherCodes(database);
  const teacher = database.commissionTeachers.find((item) => item.tutorId === tutorId);
  if (!teacher || !database.tutors.some((tutor) => tutor.id === tutorId)) throw fail("Teacher not found.", "", 404);
  teacher.preparationFee = amount(body.preparationFee, "preparationFee");
  return teacher;
}

function savePackage(database, body, id) {
  ensureTeacherCodes(database);
  const previous = id && (database.commissionPackages || []).find((item) => item.id === id);
  if (id && !previous) throw fail("Commission package not found.", "", 404);
  const name = text(body.name, "package name", 140);
  const subject = text(body.subject, "subject", 80);
  const unitPrice = amount(body.unitPrice, "unitPrice");
  if (typeof body.active !== "boolean") throw fail("Choose whether this package is active.", "active");
  if (!Array.isArray(body.contributors) || !body.contributors.length || body.contributors.length > 20) {
    throw fail("Assign at least one teacher, up to 20.", "contributors");
  }
  const seen = new Set();
  const contributors = body.contributors.map((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry) ||
        typeof entry.tutorId !== "string" || !idPattern.test(entry.tutorId) || seen.has(entry.tutorId)) {
      throw fail("Choose each teacher only once.", "contributors");
    }
    const teacher = teacherList(database).find((item) => item.tutorId === entry.tutorId && item.available);
    if (!teacher && !(previous?.contributors.some((item) => item.tutorId === entry.tutorId) && !body.active)) {
      throw fail("Choose an existing, approved teacher.", "contributors");
    }
    seen.add(entry.tutorId);
    return { tutorId: entry.tutorId, rateBps: amount(entry.rate, "commission rate", 10000) };
  });
  if (contributors.reduce((sum, entry) => sum + entry.rateBps, 0) > 10000) {
    throw fail("Combined teacher commission rates cannot exceed 100%.", "contributors");
  }
  database.commissionPackages ||= [];
  if (database.commissionPackages.some((item) => item.id !== id &&
      item.name.toLowerCase() === name.toLowerCase() && item.subject.toLowerCase() === subject.toLowerCase())) {
    throw fail("A package with this name and subject already exists.", "name", 409);
  }
  const record = {
    id: previous?.id || `pkg_${crypto.randomUUID()}`, name, subject, unitPrice, active: body.active,
    contributors, createdAt: previous?.createdAt || new Date().toISOString(), updatedAt: new Date().toISOString(),
  };
  if (previous) Object.assign(previous, record);
  else database.commissionPackages.push(record);
  return record;
}

function recordSale(database, body, ownerId, now = Date.now()) {
  if (typeof body.requestId !== "string" || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(body.requestId)) {
    throw fail("Refresh the sale form and try again.", "requestId");
  }
  if (typeof body.packageId !== "string" || !idPattern.test(body.packageId)) throw fail("Choose a package.", "packageId");
  if (!Number.isSafeInteger(body.units) || body.units < 1 || body.units > 100000) throw fail("Enter 1–100,000 units.", "units");
  if (!validDate(body.date) || body.date > malaysiaToday(now)) throw fail("Enter a real sale date that is not in the future.", "date");
  const reference = text(body.reference, "sale reference", 120);
  const notes = body.notes === undefined ? "" : text(body.notes, "notes", 500, false);
  database.commissionSales ||= [];
  const duplicate = database.commissionSales.find((sale) => sale.requestId === body.requestId);
  if (duplicate) {
    if (duplicate.packageId !== body.packageId || duplicate.units !== body.units || duplicate.date !== body.date ||
        duplicate.reference !== reference || duplicate.notes !== notes) throw fail("This sale request was already used. Refresh the form.", "", 409);
    return { sale: duplicate, created: false };
  }
  if (database.commissionSales.some((sale) => !sale.voidedAt && sale.reference.toLowerCase() === reference.toLowerCase())) {
    throw fail("This sale reference is already recorded. Check Sales recorded before adding it again.", "reference", 409);
  }
  const pack = (database.commissionPackages || []).find((item) => item.id === body.packageId && item.active);
  if (!pack) throw fail("Choose an active commission package.", "packageId");
  const salesAmount = pack.unitPrice * body.units;
  if (!Number.isSafeInteger(salesAmount) || salesAmount > MAX_MONEY) throw fail("The sale total is too large. Split it into smaller entries.", "units");
  const teachers = teacherList(database);
  const credits = pack.contributors.map((entry) => {
    const teacher = teachers.find((item) => item.tutorId === entry.tutorId && item.available);
    if (!teacher) throw fail("A teacher assigned to this package is no longer available. Edit the package first.", "packageId", 409);
    return { tutorId: entry.tutorId, teacherCode: teacher.code, teacherName: teacher.name,
      rateBps: entry.rateBps, commission: roundShare(salesAmount, entry.rateBps) };
  });
  const sale = {
    id: `sale_${crypto.randomUUID()}`, requestId: body.requestId, packageId: pack.id,
    packageName: pack.name, subject: pack.subject, unitPrice: pack.unitPrice,
    date: body.date, units: body.units, salesAmount, credits, reference, notes,
    recordedAt: new Date(now).toISOString(), recordedBy: ownerId,
  };
  database.commissionSales.push(sale);
  return { sale, created: true };
}

function voidSale(database, id, body, ownerId) {
  const reason = text(body.reason, "void reason", 300);
  const sale = (database.commissionSales || []).find((item) => item.id === id);
  if (!sale) throw fail("Sale not found.", "", 404);
  if (!sale.voidedAt) Object.assign(sale, { voidedAt: new Date().toISOString(), voidReason: reason, voidedBy: ownerId });
  return sale;
}

function reportFilters(params) {
  let start = params.get("start") || "", end = params.get("end") || "";
  const month = params.get("month") || "";
  if (month && (start || end)) throw fail("Choose a month or a custom range, not both.");
  if (month) {
    if (!/^(?:19|20|21)\d{2}-(?:0[1-9]|1[0-2])$/.test(month)) throw fail("Choose a valid report month.", "month");
    start = `${month}-01`;
    end = `${month}-${String(new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate()).padStart(2, "0")}`;
  }
  if (!validDate(start) || !validDate(end) || start > end) throw fail("Choose a valid start and end date.", "start");
  const teacherCode = params.get("teacherCode") || "", subject = params.get("subject") || "", packageId = params.get("packageId") || "";
  if (teacherCode && !/^TCH-\d{3,}$/.test(teacherCode)) throw fail("Choose a valid teacher code.", "teacherCode");
  if (packageId && !idPattern.test(packageId)) throw fail("Choose a valid package.", "packageId");
  if (subject) text(subject, "subject", 80);
  return { start, end, teacherCode, subject, packageId };
}

function commissionReport(database, params) {
  const filters = reportFilters(params);
  const rows = new Map();
  for (const sale of database.commissionSales || []) {
    if (sale.voidedAt || sale.date < filters.start || sale.date > filters.end ||
        (filters.packageId && sale.packageId !== filters.packageId) ||
        (filters.subject && sale.subject !== filters.subject)) continue;
    for (const credit of sale.credits) {
      if (filters.teacherCode && credit.teacherCode !== filters.teacherCode) continue;
      const key = `${credit.teacherCode}/${sale.packageId}`;
      if (!rows.has(key)) rows.set(key, {
        teacherCode: credit.teacherCode, teacherName: credit.teacherName, packageId: sale.packageId,
        packageName: sale.packageName, subjects: [], rates: [], units: 0, salesAmount: 0, commission: 0,
      });
      const row = rows.get(key);
      if (!row.subjects.includes(sale.subject)) row.subjects.push(sale.subject);
      if (!row.rates.includes(credit.rateBps)) row.rates.push(credit.rateBps);
      row.units += sale.units;
      row.salesAmount += sale.salesAmount;
      row.commission += credit.commission;
      if (![row.units, row.salesAmount, row.commission].every(Number.isSafeInteger)) throw fail("Report totals are too large. Choose a shorter range.");
    }
  }
  const sorted = [...rows.values()].sort((a, b) => a.teacherCode.localeCompare(b.teacherCode, "en", { numeric: true }) ||
    a.packageName.localeCompare(b.packageName));
  const teachers = [];
  for (const row of sorted) {
    let teacher = teachers.find((item) => item.teacherCode === row.teacherCode);
    if (!teacher) {
      teacher = { teacherCode: row.teacherCode, teacherName: row.teacherName, units: 0, salesAmount: 0, commission: 0, rows: [] };
      teachers.push(teacher);
    }
    teacher.rows.push(row);
    teacher.units += row.units;
    teacher.salesAmount += row.salesAmount;
    teacher.commission += row.commission;
    if (![teacher.units, teacher.salesAmount, teacher.commission].every(Number.isSafeInteger)) {
      throw fail("Report totals are too large. Choose a shorter range.");
    }
  }
  const totalCommission = teachers.reduce((sum, teacher) => sum + teacher.commission, 0);
  if (!Number.isSafeInteger(totalCommission)) throw fail("Report totals are too large. Choose a shorter range.");
  return { filters, currency: "MYR", teachers, totalCommission,
    generatedAt: new Date().toISOString() };
}

function reportCsv(report) {
  // Quote every cell and neutralise Excel formula prefixes in owner-entered text.
  const cell = (value) => `"${String(value).replace(/^[\s]*[=+@\-\t\r]/, (prefix) => `'${prefix}`).replace(/"/g, '""')}"`;
  const money = (value) => (value / 100).toFixed(2);
  const lines = [["Teacher code", "Teacher", "Subject", "Package", "Units sold", "Sales amount (MYR)", "Commission (MYR)", "Rate (%)"]];
  for (const teacher of report.teachers) {
    for (const row of teacher.rows) lines.push([row.teacherCode, row.teacherName, row.subjects.join(", "), row.packageName,
      row.units, money(row.salesAmount), money(row.commission), row.rates.map((rate) => rate / 100).join(", ")]);
    lines.push([teacher.teacherCode, `${teacher.teacherName} total`, "", "", teacher.units, money(teacher.salesAmount), money(teacher.commission), ""]);
  }
  lines.push(["", "Total commission", "", "", "", "", money(report.totalCommission), ""]);
  return "\ufeff" + lines.map((line) => line.map(cell).join(",")).join("\r\n") + "\r\n";
}

function commissionData(database) {
  const sales = database.commissionSales || [];
  return {
    teachers: teacherList(database), packages: database.commissionPackages || [],
    recentSales: sales.slice().reverse().slice(0, 50),
    subjects: [...new Set([...(database.commissionPackages || []).map((pack) => pack.subject), ...sales.map((sale) => sale.subject)])].sort(),
    historicalPackages: [...new Map(sales.map((sale) => [sale.packageId, { id: sale.packageId, name: sale.packageName }])).values()],
  };
}

module.exports = { ensureTeacherCodes, saveTeacherFee, savePackage, recordSale, voidSale,
  commissionReport, reportCsv, commissionData, malaysiaToday };
