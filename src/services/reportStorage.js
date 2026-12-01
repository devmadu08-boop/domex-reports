import { exportFile } from "../utils/exportFile.js";
import { upgradeDefaultCaptions } from "../../shared/whatsappCaptions.js";
import { DEFAULT_DELIVERED_RIDER_TEMPLATE, DELIVERED_RIDER_TEMPLATE_PRESETS } from "../utils/deliveredRiderWhatsAppTemplates.js";
import {
  LEGACY_BRANCH_ACCESS,
  REGIONAL_MANAGER_ACCESS,
  getAccessibleBranches,
  normalizeAssignedBranches,
  normalizeUserPermissions,
  normalizeUserRole,
} from "../permissions.js";

const STORAGE_KEY = "daily-courier-report-system-v1";
const COURIER_NAMES_KEY = "daily-courier-report-system-courier-names-v1";
const SETTINGS_KEY = "daily-courier-report-system-settings-v1";
const META_KEY = "daily-courier-report-system-meta-v1";
const SESSION_KEY = "daily-courier-report-system-session-v1";
const USERS_KEY = "daily-courier-report-system-users-v1";
const UNDO_HISTORY_KEY = "daily-courier-report-system-undo-history-v1";
const REDO_HISTORY_KEY = "daily-courier-report-system-redo-history-v1";
const BACKUP_VERSION = 1;
const MAX_UNDO_HISTORY = 5;
const MAX_PERSISTED_HISTORY_CHARS = 1_200_000;
const DEFAULT_COMPANY_NAME = "Domestic Express (pvt) ltd";
const ADMIN_USER = { id: "system-admin", branchName: "madu", password: import.meta.env?.VITE_DESKTOP === 'true' ? '' : "2006", role: "superadmin", permissions: LEGACY_BRANCH_ACCESS, createdAt: "system" };
const DATA_CHANGED_EVENT = "daily-courier-report-data-changed";
let suppressChangeEvent = false;
let suppressHistory = false;
let activeBranchName = "";
const memoryHistory = new Map();

const emptyReport = {
  courierRows: [],
  operation: null,
  delivered: {},
  rescheduleRows: [],
  pettyCash: null,
  account: null,
  audit: null,
};

function normalizeDelivered(value) {
  if (!value) return {};
  if (Array.isArray(value) || value.entries) {
    const riderName = value.riderName || "Unknown Rider";
    return {
      [riderName]: value,
    };
  }
  return value;
}

function readStore() {
  try {
    const saved = localStorage.getItem(scopedKey(STORAGE_KEY));
    return saved ? JSON.parse(saved) : {};
  } catch {
    return {};
  }
}

function scopedKey(key) {
  return activeBranchName ? `${key}::${activeBranchName.toLowerCase()}` : key;
}

function getHistoryStorage() {
  if (typeof sessionStorage !== "undefined") return sessionStorage;
  return typeof localStorage !== "undefined" ? localStorage : null;
}

function readHistory(key) {
  const storageKey = scopedKey(key);
  if (memoryHistory.has(storageKey)) return memoryHistory.get(storageKey);
  const storage = getHistoryStorage();
  if (!storage) return [];
  try {
    const history = JSON.parse(storage.getItem(storageKey) || "[]");
    const normalized = Array.isArray(history) ? history.slice(0, MAX_UNDO_HISTORY) : [];
    memoryHistory.set(storageKey, normalized);
    return normalized;
  } catch {
    return [];
  }
}

function writeHistory(key, entries) {
  const storageKey = scopedKey(key);
  const normalized = (Array.isArray(entries) ? entries : []).slice(0, MAX_UNDO_HISTORY);
  memoryHistory.set(storageKey, normalized);

  const storage = getHistoryStorage();
  if (!storage) return normalized;
  let persisted = normalized;
  let serialized = JSON.stringify(persisted);
  while (persisted.length && serialized.length > MAX_PERSISTED_HISTORY_CHARS) {
    persisted = persisted.slice(0, -1);
    serialized = JSON.stringify(persisted);
  }
  try {
    if (persisted.length) storage.setItem(storageKey, serialized);
    else storage.removeItem(storageKey);
  } catch {
    // Undo remains available in memory even when browser session storage is full.
    try {
      storage.removeItem(storageKey);
    } catch {
      // Report saving must never fail because optional history could not be persisted.
    }
  }
  return normalized;
}

function clearHistory(key) {
  const storageKey = scopedKey(key);
  memoryHistory.delete(storageKey);
  try {
    getHistoryStorage()?.removeItem(storageKey);
  } catch {
    // History cleanup is best effort.
  }
}

function removeLegacyLocalHistory() {
  if (typeof localStorage === "undefined") return;
  try {
    const legacyPrefixes = [UNDO_HISTORY_KEY, REDO_HISTORY_KEY];
    const legacyKeys = [];
    if (Number.isInteger(localStorage.length) && typeof localStorage.key === "function") {
      for (let index = 0; index < localStorage.length; index += 1) {
        const key = localStorage.key(index);
        if (legacyPrefixes.some((prefix) => key === prefix || key?.startsWith(`${prefix}::`))) {
          legacyKeys.push(key);
        }
      }
    } else {
      legacyKeys.push(scopedKey(UNDO_HISTORY_KEY), scopedKey(REDO_HISTORY_KEY));
    }
    legacyKeys.forEach((key) => localStorage.removeItem(key));
  } catch {
    // A restricted browser may not expose writable local storage.
  }
}

function emitDataChanged() {
  if (suppressChangeEvent || typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(DATA_CHANGED_EVENT));
}

export function addDataChangeListener(listener) {
  window.addEventListener(DATA_CHANGED_EVENT, listener);
  return () => window.removeEventListener(DATA_CHANGED_EVENT, listener);
}

function writeStore(store) {
  captureUndoSnapshot("Report data changed");
  localStorage.setItem(scopedKey(STORAGE_KEY), JSON.stringify(store));
  markLocalDataChanged();
  emitDataChanged();
}

function readJson(key, fallback) {
  try {
    const saved = localStorage.getItem(scopedKey(key));
    return saved ? JSON.parse(saved) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  captureUndoSnapshot(key === SETTINGS_KEY ? "Settings changed" : "Saved courier names changed");
  localStorage.setItem(scopedKey(key), JSON.stringify(value));
  markLocalDataChanged();
  emitDataChanged();
}

function readScopedState() {
  return {
    reports: readStore(),
    courierNames: readJson(COURIER_NAMES_KEY, []),
    settings: readJson(SETTINGS_KEY, {}),
    localUpdatedAt: getLocalUpdatedAt(),
  };
}

function captureUndoSnapshot(action) {
  if (suppressHistory || typeof localStorage === "undefined") return;
  const history = getUndoHistory();
  const entry = {
    id: crypto.randomUUID(),
    action,
    createdAt: new Date().toISOString(),
    state: readScopedState(),
  };
  writeHistory(UNDO_HISTORY_KEY, [entry, ...history]);
  clearHistory(REDO_HISTORY_KEY);
}

function applyScopedState(state) {
  localStorage.setItem(scopedKey(STORAGE_KEY), JSON.stringify(state?.reports || {}));
  localStorage.setItem(scopedKey(COURIER_NAMES_KEY), JSON.stringify(state?.courierNames || []));
  localStorage.setItem(scopedKey(SETTINGS_KEY), JSON.stringify(state?.settings || {}));
  markLocalDataChanged();
  emitDataChanged();
}

function readRawJson(key, fallback) {
  try {
    const saved = localStorage.getItem(key);
    return saved ? JSON.parse(saved) : fallback;
  } catch {
    return fallback;
  }
}

function writeRawJson(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function normalizeBranchName(value) {
  return String(value || "").trim().toLowerCase();
}

export function setActiveBranch(branchName) {
  activeBranchName = normalizeBranchName(branchName);
  removeLegacyLocalHistory();
}

export function getActiveBranch() {
  return activeBranchName;
}

export function getStoredSession() {
  const stored = readRawJson(SESSION_KEY, null);
  if (!stored?.branchName) return null;
  const homeBranchName = normalizeBranchName(stored.homeBranchName || stored.branchName);
  const role = normalizeUserRole(stored.role, { systemAdmin: homeBranchName === ADMIN_USER.branchName });
  const assignedBranches = normalizeAssignedBranches(stored.assignedBranches);
  const allowedBranches = getAccessibleBranches({ ...stored, homeBranchName, role, assignedBranches });
  const activeBranchName = normalizeBranchName(stored.branchName);
  return {
    ...stored,
    branchName: allowedBranches.includes(activeBranchName) ? activeBranchName : (allowedBranches[0] || homeBranchName),
    homeBranchName,
    assignedBranches,
    role,
  };
}

export function saveStoredSession(session) {
  writeRawJson(SESSION_KEY, session);
}

export function clearStoredSession() {
  localStorage.removeItem(SESSION_KEY);
  activeBranchName = "";
}

export function getUsers() {
  const users = readRawJson(USERS_KEY, []);
  const normalizedUsers = Array.isArray(users) ? users : [];
  const hasAdmin = normalizedUsers.some((user) => normalizeBranchName(user.branchName) === ADMIN_USER.branchName);
  return (hasAdmin ? normalizedUsers : [ADMIN_USER, ...normalizedUsers])
    .map(normalizeStoredUser)
    .sort((a, b) => a.branchName.localeCompare(b.branchName));
}

export function saveUserAccount(user) {
  const branchName = normalizeBranchName(user.branchName);
  if (!branchName) throw new Error("Branch name is required.");
  if (branchName === ADMIN_USER.branchName) throw new Error("Admin account cannot be edited.");

  const users = getUsers().filter((item) => normalizeBranchName(item.branchName) !== ADMIN_USER.branchName);
  const userId = String(user.id || "").trim();
  const existing = users.find((item) => (userId && item.id === userId) || (!userId && item.authProvider !== "google" && normalizeBranchName(item.branchName) === branchName));
  const authProvider = user.authProvider || existing?.authProvider || "password";
  const password = String(user.password || existing?.password || "").trim();
  if (authProvider !== "google" && !password) throw new Error("Password is required for a branch login.");
  const role = normalizeUserRole(user.role || existing?.role);
  const assignedBranches = normalizeAssignedBranches(user.assignedBranches ?? existing?.assignedBranches);
  if (role === "regional_manager" && !assignedBranches.length) throw new Error("Assign at least one branch to a Regional Manager.");
  const nextUser = normalizeStoredUser({
    ...existing,
    ...user,
    id: userId || existing?.id || `branch-${branchName}`,
    branchName,
    password,
    role,
    assignedBranches,
    authProvider,
    status: user.status || existing?.status || "approved",
    permissions: normalizeUserPermissions(user.permissions, { legacyDefault: existing ? !Array.isArray(existing.permissions) : false }),
    createdAt: existing?.createdAt || user.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
  const nextUsers = [
    ...users.filter((item) => item.id !== nextUser.id && !(authProvider !== "google" && item.authProvider !== "google" && normalizeBranchName(item.branchName) === branchName)),
    nextUser,
  ].sort((a, b) => a.branchName.localeCompare(b.branchName));

  writeRawJson(USERS_KEY, nextUsers);
  return getUsers();
}

export function deleteUserAccount(identifier) {
  const cleanIdentifier = String(identifier || "").trim();
  const cleanBranchName = normalizeBranchName(identifier);
  if (cleanIdentifier === ADMIN_USER.id || cleanBranchName === ADMIN_USER.branchName) throw new Error("Admin account cannot be deleted.");
  writeRawJson(
    USERS_KEY,
    getUsers().filter((user) => user.id !== cleanIdentifier && !(user.id === `branch-${cleanBranchName}`) && normalizeBranchName(user.branchName) !== ADMIN_USER.branchName),
  );
  return getUsers();
}

export function replaceUserAccounts(users) {
  const nextUsers = (Array.isArray(users) ? users : [])
    .filter((user) => normalizeBranchName(user.branchName) && normalizeBranchName(user.branchName) !== ADMIN_USER.branchName)
    .map(normalizeStoredUser);
  writeRawJson(USERS_KEY, nextUsers);
  return getUsers();
}

export function loginWithBranch(branchName, password) {
  const cleanBranchName = normalizeBranchName(branchName);
  const user = getUsers().find((item) => item.authProvider !== "google" && item.status !== "disabled" && normalizeBranchName(item.branchName) === cleanBranchName && String(item.password) === String(password || ""));
  if (!user) throw new Error("Invalid branch name or password.");

  return createSessionFromUser(user, { authProvider: "password" });
}

export function createSessionFromUser(user, authDetails = {}) {
  if (!user?.branchName) throw new Error("This account does not have an assigned branch.");
  if (user.status === "pending") throw new Error("This account is waiting for administrator approval.");
  if (user.status === "disabled") throw new Error("This account has been disabled by the administrator.");
  const homeBranchName = normalizeBranchName(user.branchName);
  const role = normalizeUserRole(user.role, { systemAdmin: homeBranchName === ADMIN_USER.branchName });
  const assignedBranches = normalizeAssignedBranches(user.assignedBranches);
  const requestedBranch = normalizeBranchName(authDetails.activeBranchName);
  const allowedBranches = getAccessibleBranches({ homeBranchName, branchName: homeBranchName, role, assignedBranches });
  const activeBranchName = requestedBranch && allowedBranches.includes(requestedBranch) ? requestedBranch : (allowedBranches[0] || homeBranchName);
  const session = {
    branchName: activeBranchName,
    homeBranchName,
    assignedBranches,
    role,
    userId: user.id || "",
    email: user.email || authDetails.email || "",
    displayName: user.displayName || authDetails.displayName || "",
    photoURL: user.photoURL || authDetails.photoURL || "",
    authProvider: authDetails.authProvider || user.authProvider || "password",
    permissions: role === "regional_manager" && (!Array.isArray(user.permissions) || user.permissions.length === 0)
      ? [...REGIONAL_MANAGER_ACCESS]
      : normalizeUserPermissions(user.permissions),
    loggedAt: new Date().toISOString(),
  };
  setActiveBranch(session.branchName);
  saveStoredSession(session);
  return session;
}

function normalizeStoredUser(user) {
  const branchName = normalizeBranchName(user?.branchName);
  const role = normalizeUserRole(user?.role, { systemAdmin: branchName === ADMIN_USER.branchName });
  const hasFullAccess = role === "admin" || role === "superadmin";
  const assignedBranches = normalizeAssignedBranches(user?.assignedBranches);
  return {
    ...user,
    id: user?.id || (branchName === ADMIN_USER.branchName ? "system-admin" : user?.uid ? `google-${user.uid}` : `branch-${branchName}`),
    branchName,
    password: String(user?.password || ""),
    role,
    assignedBranches: role === "regional_manager" ? assignedBranches : [],
    authProvider: user?.authProvider || "password",
    status: user?.status || "approved",
    permissions: hasFullAccess
      ? [...LEGACY_BRANCH_ACCESS]
      : (role === "regional_manager" && (!Array.isArray(user?.permissions) || user.permissions.length === 0)
        ? [...REGIONAL_MANAGER_ACCESS]
        : normalizeUserPermissions(user?.permissions, { legacyDefault: role !== "regional_manager" })),
    createdAt: user?.createdAt || new Date().toISOString(),
  };
}

function writeMeta(meta) {
  localStorage.setItem(scopedKey(META_KEY), JSON.stringify(meta));
}

function markLocalDataChanged(value = new Date().toISOString()) {
  writeMeta({
    ...readJson(META_KEY, {}),
    localUpdatedAt: value,
  });
}

export function getLocalUpdatedAt() {
  return readJson(META_KEY, {}).localUpdatedAt || "";
}

export function getUndoHistory() {
  return readHistory(UNDO_HISTORY_KEY);
}

export function undoLastChange() {
  const history = getUndoHistory();
  const [latest, ...remaining] = history;
  if (!latest?.state) return null;

  const redoHistory = getRedoHistory();
  const redoEntry = {
    id: crypto.randomUUID(),
    action: latest.action,
    createdAt: new Date().toISOString(),
    state: readScopedState(),
  };

  suppressHistory = true;
  try {
    applyScopedState(latest.state);
    writeHistory(UNDO_HISTORY_KEY, remaining);
    writeHistory(REDO_HISTORY_KEY, [redoEntry, ...redoHistory]);
  } finally {
    suppressHistory = false;
  }
  return latest;
}

export function getRedoHistory() {
  return readHistory(REDO_HISTORY_KEY);
}

export function redoLastChange() {
  const history = getRedoHistory();
  const [latest, ...remaining] = history;
  if (!latest?.state) return null;

  const undoEntry = {
    id: crypto.randomUUID(),
    action: latest.action,
    createdAt: new Date().toISOString(),
    state: readScopedState(),
  };

  suppressHistory = true;
  try {
    applyScopedState(latest.state);
    writeHistory(UNDO_HISTORY_KEY, [undoEntry, ...getUndoHistory()]);
    writeHistory(REDO_HISTORY_KEY, remaining);
  } finally {
    suppressHistory = false;
  }
  return latest;
}

export function clearUndoHistory() {
  clearHistory(UNDO_HISTORY_KEY);
  clearHistory(REDO_HISTORY_KEY);
}

export function getReportByDate(date) {
  const store = readStore();
  const report = {
    ...emptyReport,
    ...(store[date] || {}),
  };
  return {
    ...report,
    delivered: normalizeDelivered(report.delivered),
  };
}

export function saveReportByDate(date, report) {
  const store = readStore();
  store[date] = {
    ...emptyReport,
    ...report,
    updatedAt: new Date().toISOString(),
  };
  writeStore(store);
}

export function saveReportType(date, type, data) {
  const store = readStore();
  store[date] = {
    ...emptyReport,
    ...(store[date] || {}),
    [type]: data,
    updatedAt: new Date().toISOString(),
  };
  writeStore(store);
  return store[date];
}

export function saveDeliveredReport(date, riderName, data) {
  const cleanRiderName = riderName.trim() || "Unknown Rider";
  const store = readStore();
  const current = {
    ...emptyReport,
    ...(store[date] || {}),
  };
  const delivered = normalizeDelivered(current.delivered);

  store[date] = {
    ...current,
    delivered: {
      ...delivered,
      [cleanRiderName]: {
        ...data,
        riderName: cleanRiderName,
      },
    },
    updatedAt: new Date().toISOString(),
  };

  writeStore(store);
  return store[date].delivered[cleanRiderName];
}

export function saveRescheduleRows(rows, fallbackDate) {
  const normalizedRows = (Array.isArray(rows) ? rows : [])
    .map((row) => ({
      trackingNo: String(row.trackingNo || "").trim().replace(/\s+/g, "").toUpperCase(),
      riderName: String(row.riderName || "").trim(),
      reason: String(row.reason || "").trim(),
      reportDate: String(row.reportDate || fallbackDate || "").trim(),
    }))
    .filter((row) => row.trackingNo && row.reportDate);

  if (!normalizedRows.length) return [];

  const store = readStore();
  const rowsByDate = new Map();
  normalizedRows.forEach((row) => {
    const dateRows = rowsByDate.get(row.reportDate) || [];
    dateRows.push(row);
    rowsByDate.set(row.reportDate, dateRows);
  });

  rowsByDate.forEach((dateRows, date) => {
    const current = {
      ...emptyReport,
      ...(store[date] || {}),
    };
    const merged = new Map(
      (current.rescheduleRows || []).map((row) => [String(row.trackingNo || "").trim().replace(/\s+/g, "").toUpperCase(), row]),
    );
    dateRows.forEach((row) => merged.set(row.trackingNo, row));

    store[date] = {
      ...current,
      rescheduleRows: [...merged.values()].sort((a, b) =>
        a.riderName.localeCompare(b.riderName) || a.trackingNo.localeCompare(b.trackingNo),
      ),
      updatedAt: new Date().toISOString(),
    };
  });

  writeStore(store);
  return normalizedRows;
}

export function getRescheduleRows(date) {
  return getReportByDate(date).rescheduleRows || [];
}

export function getDeliveredReport(date, riderName) {
  const cleanRiderName = riderName.trim();
  if (!cleanRiderName) return null;
  return getReportByDate(date).delivered?.[cleanRiderName] || null;
}

export function getDeliveredRiderNames(date) {
  return Object.keys(getReportByDate(date).delivered || {}).sort((a, b) => a.localeCompare(b));
}

export function getAllDeliveredRiderNames() {
  const store = readStore();
  return [
    ...new Set(
      Object.values(store).flatMap((report) => Object.keys(normalizeDelivered(report.delivered))),
    ),
  ].sort((a, b) => a.localeCompare(b));
}

export function deleteDeliveredReport(date, riderName) {
  const cleanRiderName = riderName.trim();
  const store = readStore();
  if (!store[date] || !cleanRiderName) return;

  const delivered = normalizeDelivered(store[date].delivered);
  delete delivered[cleanRiderName];

  store[date] = {
    ...emptyReport,
    ...store[date],
    delivered,
    updatedAt: new Date().toISOString(),
  };

  const isEmpty =
    (store[date].courierRows?.length || 0) === 0 &&
    !store[date].operation &&
    !store[date].account &&
    !store[date].pettyCash &&
    !Object.keys(store[date].riderDeliveryPerformance || {}).length &&
    (store[date].rescheduleRows?.length || 0) === 0 &&
    Object.keys(normalizeDelivered(store[date].delivered)).length === 0;

  if (isEmpty) {
    delete store[date];
  }

  writeStore(store);
}

export function deleteReportType(date, type) {
  const store = readStore();
  if (!store[date]) return;

  store[date] = {
    ...emptyReport,
    ...store[date],
    [type]: type === "courierRows" || type === "rescheduleRows" ? [] : type === "delivered" ? {} : null,
    updatedAt: new Date().toISOString(),
  };

  const isEmpty =
    (store[date].courierRows?.length || 0) === 0 &&
    !store[date].operation &&
    !store[date].account &&
    !store[date].pettyCash &&
    !Object.keys(store[date].riderDeliveryPerformance || {}).length &&
    (store[date].rescheduleRows?.length || 0) === 0 &&
    Object.keys(normalizeDelivered(store[date].delivered)).length === 0;

  if (isEmpty) {
    delete store[date];
  }

  writeStore(store);
}

export function getReportHistory() {
  const store = readStore();
  return Object.entries(store)
    .map(([date, value]) => ({
      date,
      courierCount: value.courierRows?.length || 0,
      hasCourier: (value.courierRows?.length || 0) > 0,
      hasOperation: Boolean(value.operation),
      deliveredCount: Object.keys(normalizeDelivered(value.delivered)).length,
      deliveredRiders: Object.keys(normalizeDelivered(value.delivered)),
      hasDelivered: Object.keys(normalizeDelivered(value.delivered)).length > 0,
      rescheduleCount: value.rescheduleRows?.length || 0,
      hasReschedule: (value.rescheduleRows?.length || 0) > 0,
      updatedAt: value.updatedAt,
    }))
    .sort((a, b) => b.date.localeCompare(a.date));
}

export function getAllReports() {
  const store = readStore();
  return Object.entries(store)
    .map(([date, value]) => ({
      date,
      courierRows: value.courierRows || [],
      operation: value.operation || null,
      delivered: normalizeDelivered(value.delivered),
      rescheduleRows: value.rescheduleRows || [],
      riderDeliveryPerformance: value.riderDeliveryPerformance || {},
      pettyCash: value.pettyCash || null,
      account: value.account || null,
      updatedAt: value.updatedAt,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

// One branch-scoped write makes a multi-date reset undoable as a single action.
export function updateSavedFinanceReports(update) {
  const store = readStore();
  const next = update(store);
  if (next !== store) writeStore(next);
}

export function clearSavedPettyCashReports() {
  updateSavedFinanceReports(store => Object.fromEntries(Object.entries(store).map(([date, report]) => {
    if (!report.pettyCash) return [date, report];
    const { pettyCash, ...kept } = report;
    return [date, { ...kept, updatedAt: new Date().toISOString() }];
  })));
}

export function clearReportByDate(date) {
  const store = readStore();
  delete store[date];
  writeStore(store);
}

export function getCourierNames() {
  return readJson(COURIER_NAMES_KEY, []).sort((a, b) => a.localeCompare(b));
}

export function saveCourierName(name) {
  const cleanName = name.trim();
  if (!cleanName) return getCourierNames();

  const names = getCourierNames();
  const exists = names.some((item) => item.toLowerCase() === cleanName.toLowerCase());
  const nextNames = exists ? names : [...names, cleanName].sort((a, b) => a.localeCompare(b));
  writeJson(COURIER_NAMES_KEY, nextNames);
  return nextNames;
}

export function deleteCourierName(name) {
  const nextNames = getCourierNames().filter((item) => item !== name);
  writeJson(COURIER_NAMES_KEY, nextNames);
  return nextNames;
}

export function getSettings() {
  const savedSettings = readJson(SETTINGS_KEY, {});
  return {
    companyName: DEFAULT_COMPANY_NAME,
    branchName: "",
    operationTarget: "",
    autoWeeklyBackup: true,
    lastAutoBackupAt: "",
    firestoreRealtimeSync: false,
    cloudLastSyncedAt: "",
    uiTheme: "default",
    deliveredRiderWhatsAppNumbers: {},
    deliveredRiderDefaultCaptionTemplate: DEFAULT_DELIVERED_RIDER_TEMPLATE,
    deliveredRiderCaptionTemplates: {},
    deliveredExportAutoWhatsApp: false,
    defaultGroupJids: [],
    courierAutoSendEnabled: true,
    convertDefaultGroupJids: [],
    rescheduleDefaultGroupJids: [],
    auditDefaultGroupJids: [],
    backupWhatsappNumber: "",
    pettyCashVehicleEmployees: [],
    pettyCashFloatAmount: 0,
    rescheduleApprovalReaction: "✅",
    geminiApiKey: "",
    ...savedSettings,
    deliveredRiderDefaultCaptionTemplate: savedSettings.deliveredRiderDefaultCaptionTemplate === DELIVERED_RIDER_TEMPLATE_PRESETS[1] ? DEFAULT_DELIVERED_RIDER_TEMPLATE : (savedSettings.deliveredRiderDefaultCaptionTemplate || DEFAULT_DELIVERED_RIDER_TEMPLATE),
    whatsappCaptionTemplates: upgradeDefaultCaptions(savedSettings.whatsappCaptionTemplates),
    whatsappCustomCaptionTemplates: {
      courier: [],
      operation: [],
      delivered: [],
      reschedule: [],
      ...(savedSettings.whatsappCustomCaptionTemplates || {}),
    },
  };
}

export function saveSettings(settings) {
  const nextSettings = {
    ...getSettings(),
    ...settings,
  };
  writeJson(SETTINGS_KEY, nextSettings);
  return nextSettings;
}

export function createBackupData() {
  return {
    app: "Daily Courier Report System",
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    localUpdatedAt: getLocalUpdatedAt(),
    reports: readStore(),
    courierNames: getCourierNames(),
    settings: getSettings(),
    users: getUsers(),
  };
}

export function downloadBackupFile(reason = "manual") {
  const data = {
    ...createBackupData(),
    reason,
  };
  const date = new Date().toISOString().slice(0, 10);
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  exportFile(blob, `Daily_Courier_Report_System_Backup_${date}.json`);
  return data;
}

export async function restoreBackupFile(file) {
  const text = await file.text();
  const data = JSON.parse(text);
  return restoreBackupData(data);
}

export function restoreBackupData(data, { silent = false } = {}) {
  if (!data || typeof data !== "object" || !data.reports || !Array.isArray(data.courierNames)) {
    throw new Error("Invalid backup file.");
  }

  if (!silent) captureUndoSnapshot("Backup restored");
  suppressChangeEvent = silent;
  suppressHistory = true;
  try {
    writeStore(data.reports || {});
    writeJson(COURIER_NAMES_KEY, data.courierNames || []);
    writeJson(SETTINGS_KEY, {
      ...getSettings(),
      ...(data.settings || {}),
      restoredAt: new Date().toISOString(),
    });
    if (Array.isArray(data.users)) {
      writeRawJson(
        USERS_KEY,
        data.users.filter((user) => normalizeBranchName(user.branchName) !== ADMIN_USER.branchName),
      );
    }
    markLocalDataChanged(data.cloudUpdatedAt || data.exportedAt || new Date().toISOString());
  } finally {
    suppressChangeEvent = false;
    suppressHistory = false;
  }

  return createBackupData();
}

export function shouldRunWeeklyBackup(settings = getSettings()) {
  if (!settings.autoWeeklyBackup) return false;
  if (!settings.lastAutoBackupAt) return true;

  const lastBackupTime = new Date(settings.lastAutoBackupAt).getTime();
  if (!Number.isFinite(lastBackupTime)) return true;

  const weekInMs = 7 * 24 * 60 * 60 * 1000;
  return Date.now() - lastBackupTime >= weekInMs;
}

export function markWeeklyBackupComplete() {
  return saveSettings({ lastAutoBackupAt: new Date().toISOString() });
}
