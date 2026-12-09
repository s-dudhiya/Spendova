import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent, ReactNode } from "react";
import { Navigate, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { CategoryPicker } from "@/components/CategoryPicker";
import { RatingFeedbackModal } from "@/components/RatingFeedbackModal";
import { useExpenseCategories } from "@/hooks/useExpenseCategories";
import { APP_VERSION } from "@/lib/version";
import { syncAndMatchContacts, type MatchedSpendovaContact, type UnmatchedPhoneContact } from "@/lib/contacts";
import { buildWhatsAppUrl, formatPhoneDisplay, normalizePhone, SPENDOVA_WEBSITE_URL } from "@/lib/phone";
import {
  ArrowLeft,
  ArrowRight,
  AlertTriangle,
  Bell,
  Wallet,
  Car,
  Check,
  ChevronDown,
  ChevronRight,
  CircleDollarSign,
  Coffee,
  Copy,
  Crown,
  Filter,
  Fingerprint,
  Home,
  Inbox,
  Link as LinkIcon,
  LogOut,
  MessageSquare,
  MoreHorizontal,
  MoreVertical,
  Moon,
  Pencil,
  Phone,
  Plus,
  Search,
  Share2,
  ShieldCheck,
  Split,
  Smartphone,
  Sun,
  Trash2,
  TrendingDown,
  TrendingUp,
  User,
  Users,
  UserMinus,
  UserPlus,
  UtensilsCrossed,
  Upload,
  WalletCards,
  Receipt,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { AppLoader } from "@/components/AppLoader";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Capacitor } from "@capacitor/core";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { useTheme } from "@/hooks/useTheme";
import { canUsePlatformBiometrics, disableBiometricLock, enableBiometricLock, isBiometricLockEnabled } from "@/lib/biometric-lock";
import { getDeviceId, listDeviceSessions, type DeviceSession } from "@/lib/device-session";
import { getFriendlyErrorMessage, getFriendlyErrorTitle } from "@/lib/friendly-error";
import { getSpendingChartAverageLabel, getSpendingChartAxisLabels, getSpendingChartSummary, type SpendingChartBucketUnit } from "@/lib/spending-chart";
import { simplifyGroupDebts, isGroupSimplifyEnabled, setGroupSimplifyEnabled, buildDebtBalances, aggregateDebtsByUser, planSimplifiedGroupSettlementWrites, type DebtBalance, type AggregatedDebtRow } from "@/lib/debt-simplification";
import { bootLog, safeStorage, withTimeout } from "@/lib/startup-safety";
import { registerBackHandler } from "@/lib/back-handler";
import { BudgetLedgerView } from "./Ledger";
import { triggerHaptic } from "@/utils/haptics";
import { UniversalAddDrawer } from "@/components/drawers/UniversalAddDrawer";
import { BeautifulEmptyState } from "@/components/BeautifulEmptyState";
import { AddExpenseDrawer as LedgerAddExpenseDrawer } from "./Ledger/drawers/AddExpenseDrawer";

type TabKey = "home" | "split" | "personal" | "ledger";
type ContentKey = TabKey | "profile";
type Theme = "light" | "dark";
type SplitStrategy = "equal" | "exact" | "percentage" | "shares";
type ModalType =
  | "notifications"
  | "feedback-support"
  | "add-expense"
  | "chart-details"
  | "edit-expense"
  | "expense-summary"
  | "delete-expense"
  | "clear-expense"
  | "create-group"
  | "group-details"
  | "edit-group"
  | "delete-group"
  | "leave-group"
  | "remove-group-member"
  | "invite-members"
  | "group-expense"
  | "choose-friend-expense"
  | "choose-group-expense"
  | "choose-ledger-expense"
  | "ledger-expense-drawer"
  | "friend-details"
  | "add-friend"
  | "remove-friend"
  | "friend-requests"
  | "settle-up"
  | "logout"
  | "delete-account"
  | "saved"
  | "universal-add"
  | null;

type ModalState = { type: ModalType; item?: string };

type Profile = {
  user_id: string;
  full_name: string | null;
  username: string | null;
  email?: string | null;
};

type ExpenseSplitRow = {
  id: string;
  user_id: string;
  amount_owed: number;
  amount_paid?: number | null;
  has_paid: boolean | null;
  created_at?: string | null;
  profiles?: Profile | null;
};

type ExpenseRow = {
  id: string;
  user_id: string;
  paid_by: string;
  amount: number;
  category: string | null;
  category_id?: string | null;
  note: string | null;
  status: string | null;
  split_type: string | null;
  group_id: string | null;
  created_at: string | null;
  expense_splits?: ExpenseSplitRow[];
  profiles?: Profile | null;
  payer_profile?: Profile | null;
};

type ConnectionRow = {
  id: string;
  requester_id: string;
  receiver_id: string;
  status: "pending" | "accepted" | "rejected";
  created_at: string | null;
  profiles: Profile;
};

type GroupMemberRow = {
  user_id: string;
  joined_at: string | null;
  profiles: Profile;
};

type GroupRow = {
  id: string;
  name: string;
  emoji?: string | null;
  description?: string | null;
  simplify_debts?: boolean | null;
  created_by: string;
  created_at: string | null;
  group_members: GroupMemberRow[];
};

type InviteRow = {
  id: string;
  email: string | null;
  token: string;
  status: string;
  created_at: string;
  expires_at?: string | null;
  invite_type?: "email" | "link";
};

type SplitSettlementRow = {
  id: string;
  group_id: string | null;
  expense_id?: string | null;
  from_user_id: string;
  to_user_id: string;
  amount: number;
  note: string | null;
  created_at: string;
  payment_proof_path?: string | null;
  payment_proof_uploaded_at?: string | null;
  payment_proof_deleted_at?: string | null;
  from_profile?: Profile | null;
  to_profile?: Profile | null;
};

type NotificationRow = {
  id: string;
  user_id: string;
  actor_id: string | null;
  type: string;
  title: string;
  message: string;
  entity_type: string;
  entity_id: string | null;
  is_read: boolean;
  created_at: string;
};

export type ExpenseCategoryRow = {
  id: string;
  name: string;
  type: "personal" | "group";
  user_id: string | null;
  group_id: string | null;
  created_by: string;
  is_deleted: boolean;
  created_at: string;
  updated_at?: string | null;
};

type FeedbackReportRow = {
  id: string;
  user_id: string;
  type: "bug_report" | "feature_request" | "suggestion" | "general_feedback";
  title: string;
  description: string;
  screenshot_url: string | null;
  priority: "low" | "medium" | "high" | "critical";
  status: "open" | "investigating" | "resolved" | "closed";
  device_info: Record<string, unknown>;
  app_version: string;
  admin_notes: string | null;
  created_at: string;
  updated_at: string;
};

// ── Budget Ledger types ──
type LedgerMemberRow = {
  id: string;
  user_id: string;
  role: "owner" | "admin" | "member";
  joined_at: string | null;
  profiles: Profile;
};

type LedgerRow = {
  id: string;
  name: string;
  description: string | null;
  ledger_type: "personal" | "shared";
  budget_type: "monthly" | "one_time";
  total_savings: number;
  owner_id: string;
  is_archived: boolean;
  created_at: string;
  updated_at: string | null;
  ledger_members: LedgerMemberRow[];
};

type ExpensePayload = {
  user_id: string;
  paid_by: string;
  category: string;
  category_id?: string | null;
  amount: number;
  note?: string | null;
  status: string;
  split_type: string;
  group_id?: string | null;
  created_at: string;
};

type ConnectionQueryRow = Omit<ConnectionRow, "profiles"> & { profiles: Profile | null };
type GroupQueryRow = GroupRow;

type FriendProfile = Profile & {
  connection_id: string;
  requester_id: string;
  receiver_id: string;
};

type AppData = {
  expenses: ExpenseRow[];
  friends: FriendProfile[];
  incomingRequests: ConnectionRow[];
  outgoingRequests: ConnectionRow[];
  groups: GroupRow[];
  groupInvites: Record<string, InviteRow[]>;
  settlements: SplitSettlementRow[];
  notifications: NotificationRow[];
  categories: ExpenseCategoryRow[];
  ledgers: LedgerRow[];
};

const tabs: Array<{ key: TabKey; label: string; icon: typeof Home }> = [
  { key: "home", label: "Home", icon: Home },
  { key: "split", label: "Split", icon: Split },
  { key: "personal", label: "Personal", icon: WalletCards },
  { key: "ledger", label: "Ledger", icon: Wallet },
];

const emojiChoices = ["Home", "Trip", "Food", "Party", "Beach", "Movie", "Sports", "Books", "Work", "Cart"];
const emojiMap: Record<string, string> = {
  Home: "🏠",
  Trip: "✈️",
  Food: "🍽️",
  Party: "🎉",
  Beach: "🏖️",
  Movie: "🎬",
  Sports: "⚽",
  Books: "📚",
  Work: "💼",
  Cart: "🛒",
};



const money = (amount: number) => {
  const value = Number.isFinite(amount) ? amount : 0;
  const hasPaise = Math.round(value * 100) % 100 !== 0;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: hasPaise ? 2 : 0,
    maximumFractionDigits: hasPaise ? 2 : 0,
  }).format(value);
};
const dateLabel = (value?: string | null) => value ? new Date(value).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "Today";
const timeAgo = (value?: string | null) => {
  if (!value) return "";
  const diff = Date.now() - new Date(value).getTime();
  if (!Number.isFinite(diff) || diff < 0) return dateLabel(value);
  const minute = 60 * 1000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (diff < minute) return "Just now";
  if (diff < hour) return `${Math.floor(diff / minute)}m ago`;
  if (diff < day) return `${Math.floor(diff / hour)}h ago`;
  if (diff < 7 * day) return `${Math.floor(diff / day)}d ago`;
  return dateLabel(value);
};
const displayName = (profile?: Profile | null) => profile?.full_name || profile?.username || profile?.email || "User";
const UNCATEGORIZED_CATEGORY = "__uncategorized";
const CREATE_CATEGORY_ACTION = "__create_category";
const MANAGE_CATEGORIES_ACTION = "__manage_categories";
const categoryScope = (group?: GroupRow | null) => group ? "group" as const : "personal" as const;
const categoryLabel = (expense: ExpenseRow, categories: ExpenseCategoryRow[]) => (
  expense.category_id ? categories.find((category) => category.id === expense.category_id && !category.is_deleted)?.name || "Uncategorized" : "Uncategorized"
);
const scopedCategories = (categories: ExpenseCategoryRow[], scope: "personal" | "group", userId: string, groupId?: string | null) => (
  categories
    .filter((category) => !category.is_deleted && category.type === scope && (scope === "personal" ? category.user_id === userId : category.group_id === groupId))
    .sort((a, b) => a.name.localeCompare(b.name))
);
const toPaise = (amount: number) => Math.round((Number.isFinite(amount) ? amount : 0) * 100);
const fromPaise = (paise: number) => Number((paise / 100).toFixed(2));
const MAX_FEEDBACK_IMAGE_SIZE = 1024 * 1024;
const MAX_PAYMENT_PROOF_SOURCE_SIZE = 10 * 1024 * 1024;
const MAX_PAYMENT_PROOF_UPLOAD_SIZE = 2 * 1024 * 1024;
const FEEDBACK_IMAGE_EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
const PAYMENT_PROOF_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

const feedbackTypeOptions: Array<{ value: FeedbackReportRow["type"]; label: string }> = [
  { value: "bug_report", label: "Bug Report" },
  { value: "feature_request", label: "Feature Request" },
  { value: "suggestion", label: "Suggestion" },
  { value: "general_feedback", label: "General Feedback" },
];

const feedbackStatusLabel = (status: FeedbackReportRow["status"]) => ({
  open: "Open",
  investigating: "Investigating",
  resolved: "Resolved",
  closed: "Closed",
}[status]);

const getDeviceInfo = () => {
  const userAgent = navigator.userAgent || "";
  const platform = navigator.platform || "";
  const isMobile = /Mobi|Android|iPhone|iPad|iPod/i.test(userAgent);
  const os = /iPhone|iPad|iPod/i.test(userAgent)
    ? "iOS"
    : /Android/i.test(userAgent)
      ? "Android"
      : /Win/i.test(platform)
        ? "Windows"
        : /Mac/i.test(platform)
          ? "macOS"
          : /Linux/i.test(platform)
            ? "Linux"
            : "Unknown";
  const browser = /CriOS|Chrome/i.test(userAgent)
    ? "Chrome"
    : /FxiOS|Firefox/i.test(userAgent)
      ? "Firefox"
      : /Safari/i.test(userAgent)
        ? "Safari"
        : "Unknown";
  return {
    app_version: APP_VERSION,
    browser,
    os,
    platform,
    device_type: isMobile ? "Mobile" : "Desktop",
    viewport: typeof window !== "undefined" ? `${window.innerWidth}x${window.innerHeight}` : "unknown",
    user_agent: userAgent,
    timestamp: new Date().toISOString(),
  };
};

const loadFeedbackImage = async (file: File): Promise<ImageBitmap | HTMLImageElement> => {
  if ("createImageBitmap" in window) return createImageBitmap(file);
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not read the screenshot."));
    };
    image.src = url;
  });
};

const compressFeedbackImage = async (file: File): Promise<Blob> => {
  if (!FEEDBACK_IMAGE_EXTENSIONS[file.type]) throw new Error("Please upload a JPEG, PNG, or WebP screenshot.");
  if (file.size <= MAX_FEEDBACK_IMAGE_SIZE) return file;

  const bitmap = await loadFeedbackImage(file);
  const canvas = document.createElement("canvas");
  const maxSide = 1280;
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not prepare the screenshot.");
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

  const toBlob = (quality: number) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", quality));
  for (const quality of [0.82, 0.72, 0.62, 0.52]) {
    const blob = await toBlob(quality);
    if (blob && blob.size <= MAX_FEEDBACK_IMAGE_SIZE) return blob;
  }
  throw new Error("Image must be under 1 MB.");
};

const getFeedbackImageExtension = (blob: Blob) => FEEDBACK_IMAGE_EXTENSIONS[blob.type];

const preparePaymentProofImage = async (file: File): Promise<Blob> => {
  if (!PAYMENT_PROOF_MIME_TYPES.has(file.type)) throw new Error("Please upload a JPEG, PNG, or WebP proof image.");
  if (file.size > MAX_PAYMENT_PROOF_SOURCE_SIZE) throw new Error("Proof image is too large. Please choose an image under 10 MB.");

  const bitmap = await loadFeedbackImage(file);
  const canvas = document.createElement("canvas");
  const maxSide = 1200;
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not prepare the proof image.");
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  if ("close" in bitmap && typeof bitmap.close === "function") bitmap.close();

  const toBlob = (quality: number) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", quality));
  for (const quality of [0.78, 0.72, 0.66, 0.6]) {
    const blob = await toBlob(quality);
    if (blob && blob.size <= MAX_PAYMENT_PROOF_UPLOAD_SIZE) return blob;
  }
  throw new Error("Proof image is still too large after compression. Please choose a smaller screenshot.");
};

const uploadPaymentProof = async (userId: string, entityId: string, file: File) => {
  const blob = await preparePaymentProofImage(file);
  const path = `${userId}/${entityId}/${Date.now()}.webp`;
  const { error } = await supabase.storage.from("payment-proofs").upload(path, blob, {
    contentType: "image/webp",
    upsert: false,
  });
  if (error) throw new Error(error.message || "Could not upload payment proof.");
  return path;
};

const attachPaymentProofToSettlement = async (settlementId: unknown, proofPath?: string | null) => {
  if (!proofPath || typeof settlementId !== "string") return;
  const { error } = await supabase.from("split_settlements" as never).update({
    payment_proof_path: proofPath,
    payment_proof_uploaded_at: new Date().toISOString(),
    payment_proof_deleted_at: null,
  } as never).eq("id", settlementId);
  if (error) throw error;
};

const removeUploadedPaymentProof = async (proofPath?: string | null) => {
  if (!proofPath) return;
  const { error } = await supabase.storage.from("payment-proofs").remove([proofPath]);
  if (error) console.warn("Could not clean up uploaded payment proof", error);
};

const getPaymentProofErrorMessage = (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error || "");
  const lower = message.toLowerCase();
  if (lower.includes("proof image") || lower.includes("jpeg") || lower.includes("png") || lower.includes("webp")) return message;
  if (lower.includes("payload too large") || lower.includes("entity too large") || lower.includes("file size")) {
    return "The proof image is too large to upload. Please choose a smaller screenshot.";
  }
  if (lower.includes("mime") || lower.includes("content type") || lower.includes("not supported")) {
    return "This proof format is not supported. Please upload a JPEG, PNG, or WebP image.";
  }
  if (lower.includes("permission") || lower.includes("not authorized") || lower.includes("unauthorized") || lower.includes("row-level security")) {
    return "Payment proof upload was denied by storage permissions. Please sign in again and retry.";
  }
  if (lower.includes("failed to fetch") || lower.includes("network") || lower.includes("offline") || lower.includes("timeout")) {
    return "Payment proof could not be uploaded. Please check your connection and try again.";
  }
  return message || "Payment proof could not be uploaded. Please try again.";
};

class FeedbackScreenshotUploadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FeedbackScreenshotUploadError";
  }
}

const getFeedbackScreenshotUploadMessage = (error: FeedbackScreenshotUploadError) => {
  const message = error.message.toLowerCase();
  if (message.includes("payload too large") || message.includes("entity too large") || message.includes("file size")) {
    return "The screenshot is too large to upload. Please choose a smaller image.";
  }
  if (message.includes("mime") || message.includes("content type") || message.includes("not supported")) {
    return "This screenshot format is not supported. Please upload a JPEG, PNG, or WebP image.";
  }
  if (message.includes("permission") || message.includes("not authorized") || message.includes("unauthorized") || message.includes("row-level security")) {
    return "The screenshot could not be uploaded because storage access was denied. Please sign in again and retry.";
  }
  if (message.includes("failed to fetch") || message.includes("network") || message.includes("offline") || message.includes("timeout")) {
    return "The screenshot could not be uploaded. Please check your connection and try again.";
  }
  return "The screenshot could not be uploaded. Please try again.";
};
const notifySharedAction = (payload: {
  type: string;
  recipients: string[];
  title: string;
  message: string;
  entity_type: string;
  entity_id?: string | null;
  amount?: number | null;
  expense_name?: string | null;
  group_name?: string | null;
}) => {
  const recipients = [...new Set(payload.recipients)].filter(Boolean);
  if (!recipients.length) return;
  supabase.functions
    .invoke("send-shared-notification", { body: { ...payload, recipients } })
    .then(({ error }) => {
      if (error) console.warn("Shared notification failed", error);
    })
    .catch((error) => console.warn("Shared notification failed", error));
};
const allocateEqualSplitDebts = (amount: number, participantIds: string[], payerId: string) => {
  const totalPaise = toPaise(amount);
  const count = participantIds.length;
  if (!count) return [];
  const baseShare = Math.floor(totalPaise / count);
  let remainder = totalPaise % count;
  return participantIds
    .map((user_id) => {
      const share = baseShare + (remainder > 0 ? 1 : 0);
      remainder -= 1;
      return { user_id, amount_owed: fromPaise(share) };
    })
    .filter((split) => split.user_id !== payerId && split.amount_owed > 0);
};
const allocateSharesSplitDebts = (
  amount: number,
  participantIds: string[],
  payerId: string,
  sharesByUserId: Record<string, number | string>
) => {
  const totalPaise = toPaise(amount);
  const count = participantIds.length;
  if (!count) return [];

  const sharesList = participantIds.map((user_id) => {
    const raw = sharesByUserId[user_id];
    const val = raw !== undefined && raw !== "" ? Number(raw) : 1;
    const shares = Number.isFinite(val) && val >= 0 ? val : 1;
    return { user_id, shares };
  });

  const totalShares = sharesList.reduce((sum, item) => sum + item.shares, 0);
  if (totalShares <= 0) return [];

  let allocatedPaise = 0;
  const splitCalculations = sharesList.map((item) => {
    const paise = Math.round((totalPaise * item.shares) / totalShares);
    allocatedPaise += paise;
    return { user_id: item.user_id, shares: item.shares, paise };
  });

  // Distribute rounding remainder (in paise) to members with non-zero shares
  let remainder = totalPaise - allocatedPaise;
  if (remainder !== 0) {
    for (const item of splitCalculations) {
      if (item.shares > 0) {
        const adjustment = remainder > 0 ? 1 : -1;
        item.paise += adjustment;
        remainder -= adjustment;
        if (remainder === 0) break;
      }
    }
  }

  return splitCalculations
    .map((item) => ({
      user_id: item.user_id,
      amount_owed: fromPaise(item.paise),
    }))
    .filter((split) => split.user_id !== payerId && split.amount_owed > 0);
};
const StatusPill = ({ status }: { status: string }) => {
  const cleared = ["cleared", "paid", "accepted", "settled"].includes(status.toLowerCase());
  return <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${cleared ? "bg-success/15 text-success" : "bg-warning/15 text-warning"}`}>{status}</span>;
};

const SectionHeader = ({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) => (
  <div className="mb-3 flex items-center justify-between">
    <h2 className="text-base font-bold tracking-tight text-foreground">{title}</h2>
    {action ? <button onClick={onAction} className="text-sm font-semibold text-primary">{action}</button> : null}
  </div>
);

type DateFilter = "all" | "today" | "week" | "month" | "previous_month" | "custom";
type AmountSort = "newest" | "oldest" | "amount-desc" | "amount-asc";

const filterByDate = (value: string | null | undefined, filter: DateFilter, customStart?: string, customEnd?: string) => {
  if (filter === "all") return true;
  if (!value) return false;
  const date = new Date(value);
  const now = new Date();
  if (Number.isNaN(date.getTime())) return false;
  if (filter === "custom") {
    const start = customStart ? new Date(`${customStart}T00:00:00`) : null;
    const end = customEnd ? new Date(`${customEnd}T23:59:59`) : null;
    if (start && date < start) return false;
    if (end && date > end) return false;
    return Boolean(start || end);
  }
  if (filter === "today") return date.toDateString() === now.toDateString();
  const start = new Date(now);
  if (filter === "week") {
    start.setDate(now.getDate() - now.getDay()); // Sunday
    start.setHours(0, 0, 0, 0);
  } else if (filter === "month") {
    start.setDate(1);
    start.setHours(0, 0, 0, 0);
  } else if (filter === "previous_month") {
    const pMonth = now.getMonth() === 0 ? 12 : now.getMonth();
    const pYear = now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();
    const prevStart = new Date(pYear, pMonth - 1, 1, 0, 0, 0, 0);
    const prevEnd = new Date(pYear, pMonth, 0, 23, 59, 59, 999);
    return date >= prevStart && date <= prevEnd;
  }
  return date >= start;
};

const sortByDateOrAmount = <T,>(items: T[], sort: AmountSort, getDate: (item: T) => string | null | undefined, getAmount: (item: T) => number) => {
  return [...items].sort((a, b) => {
    if (sort === "amount-desc") return getAmount(b) - getAmount(a);
    if (sort === "amount-asc") return getAmount(a) - getAmount(b);
    const dateA = new Date(getDate(a) || 0).getTime();
    const dateB = new Date(getDate(b) || 0).getTime();
    return sort === "oldest" ? dateA - dateB : dateB - dateA;
  });
};

const sortTimelineByCreatedAt = <T,>(items: T[], getDate: (item: T) => string | null | undefined, direction: "newest" | "oldest" = "newest") => {
  return [...items].sort((a, b) => {
    const dateA = new Date(getDate(a) || 0).getTime();
    const dateB = new Date(getDate(b) || 0).getTime();
    return direction === "oldest" ? dateA - dateB : dateB - dateA;
  });
};

const getExpenseTimelineCreatedAt = (expense: ExpenseRow) => {
  const splitTimes = (expense.expense_splits || [])
    .map((split) => split.created_at)
    .filter((value): value is string => Boolean(value))
    .map((value) => new Date(value).getTime())
    .filter((value) => Number.isFinite(value));
  if (splitTimes.length) return new Date(Math.min(...splitTimes)).toISOString();
  return expense.created_at;
};

const FilterTrigger = ({ count, onClick }: { count: number; onClick: () => void }) => (
  <button type="button" onClick={onClick} className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs font-bold text-primary">
    <Filter className="size-3.5 shrink-0" />Filter{count > 0 ? ` (${count})` : ""}
  </button>
);

const CountBadge = ({ count, className = "" }: { count: number; className?: string }) => {
  if (count <= 0) return null;
  return (
    <span className={`absolute -right-1 -top-1 grid min-h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] font-black leading-none text-primary-foreground shadow-primary-action ring-2 ring-card ${className}`}>
      {count > 9 ? "9+" : count}
    </span>
  );
};

const BellButton = ({ count, onClick, size = "md" }: { count: number; onClick: () => void; size?: "sm" | "md" }) => (
  <button onClick={onClick} className={`relative grid ${size === "sm" ? "size-9" : "size-10"} place-items-center rounded-full bg-card text-muted-foreground shadow-soft`} aria-label="Notifications">
    <Bell className="size-4" />
    <CountBadge count={count} />
  </button>
);

const FilterSheet = ({ open, onOpenChange, title, onClear, children }: { open: boolean; onOpenChange: (open: boolean) => void; title: string; onClear: () => void; children: ReactNode }) => (
  <Drawer open={open} onOpenChange={onOpenChange}>
    <DrawerContent className="mx-auto flex flex-col max-h-[calc(100dvh_-_env(safe-area-inset-top)_-_0.75rem)] w-full max-w-3xl overflow-hidden rounded-t-3xl border-border bg-card px-4 pb-0">
      <DrawerHeader className="px-0 pb-3 pt-4 text-left">
        <DrawerTitle>{title}</DrawerTitle>
        <DrawerDescription>Filters update the list immediately.</DrawerDescription>
      </DrawerHeader>
      <div className="min-h-0 overflow-y-auto overscroll-contain pr-1">
        <div className="space-y-3 pb-4">
          {children}
        </div>
      </div>
      <div className="-mx-4 flex gap-2 border-t border-border/60 bg-card px-4 pb-[max(0.875rem,env(safe-area-inset-bottom))] pt-3">
        <Button type="button" variant="quiet" className="flex-1" onClick={onClear}>Clear filters</Button>
        <Button type="button" className="flex-1" onClick={() => onOpenChange(false)}>Apply</Button>
      </div>
    </DrawerContent>
  </Drawer>
);

const AppSelect = ({ value, onChange, options, disabled, placeholder = "Select" }: { value: string; onChange: (value: string) => void; options: Array<{ value: string; label: string }>; disabled?: boolean; placeholder?: string }) => (
  <Select value={value} onValueChange={onChange} disabled={disabled}>
    <SelectTrigger className="min-h-11 rounded-full border-input bg-background px-4 py-3 text-sm font-normal focus:ring-2 focus:ring-inset focus:ring-ring focus:ring-offset-0">
      <SelectValue placeholder={placeholder} />
    </SelectTrigger>
    <SelectContent>
      {options.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}
    </SelectContent>
  </Select>
);

const FilterField = ({ label, value, onChange, options }: { label: string; value: string; onChange: (value: string) => void; options: Array<{ value: string; label: string }> }) => (
  <label className="block text-sm font-semibold text-foreground">
    {label}
    <div className="mt-2">
      <AppSelect value={value} onChange={onChange} options={options} />
    </div>
  </label>
);

const dateFilterOptions = [
  { value: "all", label: "All dates" },
  { value: "today", label: "Today" },
  { value: "week", label: "This week" },
  { value: "month", label: "This month" },
  { value: "previous_month", label: "Previous month" },
  { value: "custom", label: "Custom date" },
];

const DateFilterControls = ({
  value,
  start,
  end,
  onDateChange,
  onStartChange,
  onEndChange,
}: {
  value: string;
  start?: string;
  end?: string;
  onDateChange: (value: string) => void;
  onStartChange: (value: string) => void;
  onEndChange: (value: string) => void;
}) => {
  const threeMonthsAgo = new Date();
  threeMonthsAgo.setMonth(threeMonthsAgo.getMonth() - 3);
  threeMonthsAgo.setDate(1);
  const minFilterDate = threeMonthsAgo.toISOString().split("T")[0];

  return (
    <div className="space-y-2.5">
      <FilterField label="Date" value={value} onChange={onDateChange} options={dateFilterOptions} />
      {value === "custom" ? (
        <div className="grid grid-cols-2 gap-2">
          <Field type="date" label="From" value={start || ""} min={minFilterDate} max={new Date().toISOString().split("T")[0]} onChange={onStartChange} />
          <Field type="date" label="To" value={end || ""} min={minFilterDate} max={new Date().toISOString().split("T")[0]} onChange={onEndChange} />
        </div>
      ) : null}
    </div>
  );
};

const FilterEmptyState = ({ onClear, isDefault, onViewAll }: { onClear: () => void; isDefault?: boolean; onViewAll?: () => void }) => (
  <div className="rounded-2xl border border-dashed border-border bg-card p-6 text-center">
    <p className="text-sm font-medium text-muted-foreground">
      {isDefault ? "No expenses added for this month till now." : "No results match your filters."}
    </p>
    <Button type="button" variant="quiet" className="mt-4" onClick={isDefault && onViewAll ? onViewAll : onClear}>
      {isDefault ? "View past expenses" : "Clear filters"}
    </Button>
  </div>
);

const CategoryBadge = ({ label }: { label: string }) => (
  <span className="mt-1 block max-w-full text-xs font-medium leading-4 text-muted-foreground">
    <span className="break-words">{label}</span>
  </span>
);

const Field = ({
  label,
  placeholder,
  value,
  onChange,
  type = "text",
  hint,
  min,
  max,
}: {
  label: string;
  placeholder?: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  hint?: string;
  min?: string;
  max?: string;
}) => {
  const isDateEmpty = type === "date" && !value;
  return (
    <label className="block text-sm font-semibold text-foreground">
      {label}
      <div className="relative mt-2">
        <input type={type} value={value} min={min} max={max} step={type === "number" ? "any" : undefined} onChange={(event) => onChange(event.target.value)} className={`block min-w-0 max-w-full w-full rounded-full border border-input bg-background px-4 py-3 text-sm font-normal outline-none focus:ring-2 focus:ring-inset focus:ring-ring ${isDateEmpty ? "text-transparent" : ""}`} placeholder={placeholder} />
        {isDateEmpty && <span className="pointer-events-none absolute inset-y-0 left-4 flex items-center text-sm font-normal text-muted-foreground">{placeholder || "Select date"}</span>}
      </div>
      {hint ? <span className="mt-1 block text-xs font-medium text-muted-foreground">{hint}</span> : null}
    </label>
  );
};

const Textarea = ({ label, placeholder, value, onChange }: { label: string; placeholder?: string; value: string; onChange: (value: string) => void }) => (
  <label className="block text-sm font-semibold text-foreground">
    {label}
    <textarea value={value} onChange={(event) => onChange(event.target.value)} rows={2} className="mt-2 w-full resize-none rounded-2xl border border-input bg-background px-4 py-3 text-sm font-normal outline-none focus:ring-2 focus:ring-inset focus:ring-ring" placeholder={placeholder} />
  </label>
);



const AppHeader = ({ title, theme, unreadCount, onThemeToggle, onProfile, openModal }: { title: string; theme: Theme; unreadCount: number; onThemeToggle: () => void; onProfile: () => void; openModal: (type: ModalType, item?: string) => void }) => (
  <header className="mb-5 border-b border-border/70 bg-background py-3">
    <div className="mx-auto flex max-w-3xl items-center justify-between">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">Spendova</p>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">{title}</h1>
      </div>
      <div className="flex items-center gap-2">
        <BellButton count={unreadCount} onClick={() => openModal("notifications")} />
        <button onClick={onThemeToggle} className="grid size-10 place-items-center rounded-full bg-card text-foreground shadow-soft" aria-label="Toggle theme">
          {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
        </button>
        <button onClick={onProfile} className="grid size-10 place-items-center rounded-full bg-card text-foreground shadow-soft" aria-label="Profile">
          <User className="size-4" />
        </button>
      </div>
    </div>
  </header>
);

function useSpendovaData(userId?: string) {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const refreshTimerRef = useRef<number | null>(null);
  const [data, setData] = useState<AppData>({
    expenses: [],
    friends: [],
    incomingRequests: [],
    outgoingRequests: [],
    groups: [],
    groupInvites: {},
    settlements: [],
    notifications: [],
    categories: [],
    ledgers: [],
  });

  const refresh = useCallback(async (options?: { silent?: boolean }) => {
    if (!userId) {
      setLoading(false);
      return;
    }
    if (!options?.silent) setLoading(true);
    try {
      bootLog("dashboard data fetch start");
      const [expensesRes, reqRes, recRes, groupsRes, settlementsRes, notificationsRes, categoriesRes, ledgersRes] = await Promise.all([
        withTimeout(supabase
          .from("expenses")
          .select(`
            id, user_id, paid_by, amount, category, category_id, note, status, split_type, group_id, created_at,
            profiles!expenses_user_id_fkey(user_id, full_name, username),
            payer_profile:profiles!expenses_paid_by_fkey(user_id, full_name, username),
            expense_splits(id, user_id, amount_owed, amount_paid, has_paid, created_at, profiles!expense_splits_user_id_fkey(user_id, full_name, username))
          `)
          .order("created_at", { ascending: false }), 15000, "expenses fetch"),
        withTimeout(supabase
          .from("connections")
          .select("id, requester_id, receiver_id, status, created_at, profiles!connections_receiver_id_fkey(user_id, full_name, username)")
          .eq("requester_id", userId), 15000, "sent connections fetch"),
        withTimeout(supabase
          .from("connections")
          .select("id, requester_id, receiver_id, status, created_at, profiles!connections_requester_id_fkey(user_id, full_name, username)")
          .eq("receiver_id", userId), 15000, "received connections fetch"),
        withTimeout(supabase
          .from("groups")
          .select("id, name, emoji, description, simplify_debts, created_by, created_at, group_members(user_id, joined_at, profiles!group_members_user_id_fkey(user_id, full_name, username))")
          .order("created_at", { ascending: false }), 15000, "groups fetch"),
        withTimeout(supabase
          .from("split_settlements" as never)
          .select("id, group_id, expense_id, from_user_id, to_user_id, amount, note, created_at, payment_proof_path, payment_proof_uploaded_at, payment_proof_deleted_at, from_profile:profiles!split_settlements_from_user_id_fkey(user_id, full_name, username), to_profile:profiles!split_settlements_to_user_id_fkey(user_id, full_name, username)")
          .order("created_at", { ascending: false }), 15000, "settlements fetch"),
        withTimeout(supabase
          .from("notifications" as never)
          .select("id, user_id, actor_id, type, title, message, entity_type, entity_id, is_read, created_at")
          .eq("user_id", userId)
          .order("created_at", { ascending: false })
          .limit(10), 15000, "notifications fetch"),
        withTimeout(supabase
          .from("expense_categories" as never)
          .select("id, name, type, user_id, group_id, created_by, is_deleted, created_at, updated_at")
          .eq("is_deleted", false)
          .order("name", { ascending: true }), 15000, "expense categories fetch"),
        withTimeout(supabase
          .from("ledgers" as never)
          .select("id, name, description, ledger_type, budget_type, total_savings, owner_id, budget_admin_id, icon, is_archived, created_at, updated_at, ledger_members(id, user_id, role, joined_at, profiles!ledger_members_user_id_fkey(user_id, full_name, username))")
          .eq("is_archived" as never, false as never)
          .order("created_at", { ascending: false }), 15000, "ledgers fetch"),
      ]);

      if (expensesRes.error) console.error("Dashboard expenses fetch failed", expensesRes.error);
      if (reqRes.error) console.error("Dashboard sent connections fetch failed", reqRes.error);
      if (recRes.error) console.error("Dashboard received connections fetch failed", recRes.error);
      if (groupsRes.error) console.error("Dashboard groups fetch failed", groupsRes.error);
      if (settlementsRes.error) console.warn("Could not load settlement history", settlementsRes.error);
      if (notificationsRes.error) console.warn("Could not load notifications", notificationsRes.error);
      if (categoriesRes.error) console.warn("Could not load expense categories", categoriesRes.error);

      const requested = ((reqRes.data || []) as unknown as ConnectionQueryRow[]).map((row) => ({ ...row, profiles: row.profiles || { user_id: "", full_name: null, username: null } })) as ConnectionRow[];
      const received = ((recRes.data || []) as unknown as ConnectionQueryRow[]).map((row) => ({ ...row, profiles: row.profiles || { user_id: "", full_name: null, username: null } })) as ConnectionRow[];
      const accepted = [...requested, ...received].filter((row) => row.status === "accepted");

      const groupInvites: Record<string, InviteRow[]> = {};
      await Promise.all(((groupsRes.data || []) as unknown as GroupQueryRow[]).map(async (group) => {
        const { data: invites } = await withTimeout(supabase
          .from("group_invites" as never)
          .select("id, email, token, status, created_at")
          .eq("group_id", group.id)
          .eq("status", "pending")
          .order("created_at", { ascending: false }), 5000, "group invites fetch").catch((error) => {
            console.error("Dashboard group invites fetch failed", error);
            return { data: [] };
          });
        groupInvites[group.id] = (invites || []) as InviteRow[];
      }));

      setData({
        expenses: (expensesRes.data || []) as unknown as ExpenseRow[],
        friends: accepted.map((row) => ({
          ...row.profiles,
          connection_id: row.id,
          requester_id: row.requester_id,
          receiver_id: row.receiver_id,
        })),
        incomingRequests: received.filter((row) => row.status === "pending"),
        outgoingRequests: requested.filter((row) => row.status === "pending"),
        groups: (groupsRes.data || []) as unknown as GroupRow[],
        groupInvites,
        settlements: settlementsRes.error ? [] : (settlementsRes.data || []) as unknown as SplitSettlementRow[],
        notifications: notificationsRes.error ? [] : (notificationsRes.data || []) as unknown as NotificationRow[],
        categories: categoriesRes.error ? [] : (categoriesRes.data || []) as unknown as ExpenseCategoryRow[],
        ledgers: ledgersRes.error ? [] : (ledgersRes.data || []) as unknown as LedgerRow[],
      });
      bootLog("dashboard data fetch end");
    } catch (error: unknown) {
      console.error("Dashboard data fetch failed", error);
      toast({ title: "Could not refresh data", description: "Showing what is available. Please retry if needed.", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }, [toast, userId]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const scheduleRealtimeRefresh = useCallback(() => {
    if (refreshTimerRef.current) window.clearTimeout(refreshTimerRef.current);
    refreshTimerRef.current = window.setTimeout(() => {
      refreshTimerRef.current = null;
      void refresh({ silent: true });
    }, 350);
  }, [refresh]);

  useEffect(() => {
    if (!userId) return;

    const channel = supabase
      .channel(`spendova-live-${userId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "expenses" }, scheduleRealtimeRefresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "expense_splits" }, scheduleRealtimeRefresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "split_settlements" }, scheduleRealtimeRefresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "groups" }, scheduleRealtimeRefresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "group_members" }, scheduleRealtimeRefresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "connections" }, scheduleRealtimeRefresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "group_invites" }, scheduleRealtimeRefresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "profiles" }, scheduleRealtimeRefresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "notifications", filter: `user_id=eq.${userId}` }, scheduleRealtimeRefresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "ledgers" }, scheduleRealtimeRefresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "ledger_members" }, scheduleRealtimeRefresh)
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          void refresh({ silent: true });
        }
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          console.warn("Realtime sync unavailable; focus refresh fallback remains active.", status);
        }
      });

    return () => {
      if (refreshTimerRef.current) {
        window.clearTimeout(refreshTimerRef.current);
        refreshTimerRef.current = null;
      }
      void supabase.removeChannel(channel);
    };
  }, [scheduleRealtimeRefresh, userId]);

  useEffect(() => {
    if (!userId) return;
    const refreshOnResume = () => {
      if (document.visibilityState === "visible") void refresh({ silent: true });
    };
    const refreshOnFocus = () => {
      if (document.visibilityState !== "hidden") void refresh({ silent: true });
    };
    const fallbackInterval = window.setInterval(() => {
      if (document.visibilityState !== "hidden") void refresh({ silent: true });
    }, 15000);
    document.addEventListener("visibilitychange", refreshOnResume);
    window.addEventListener("focus", refreshOnFocus);
    window.addEventListener("online", refreshOnFocus);
    return () => {
      window.clearInterval(fallbackInterval);
      document.removeEventListener("visibilitychange", refreshOnResume);
      window.removeEventListener("focus", refreshOnFocus);
      window.removeEventListener("online", refreshOnFocus);
    };
  }, [refresh, userId]);

  return { data, loading, refresh };
}

function getExpenseShare(expense: ExpenseRow, userId: string) {
  const isPayer = expense.paid_by === userId;
  if (isPayer) {
    const owedByOthers = expense.expense_splits?.reduce((sum, split) => sum + Number(split.amount_owed || 0), 0) || 0;
    return expense.expense_splits?.length ? expense.amount - owedByOthers : expense.amount;
  }
  return expense.expense_splits?.find((split) => split.user_id === userId)?.amount_owed || 0;
}

function isPersonalOnlyExpense(expense: ExpenseRow) {
  return !expense.group_id
    && (!expense.expense_splits || expense.expense_splits.length === 0);
}

function isUserInExpenseSplit(expense: ExpenseRow, userId: string): boolean {
  if (expense.paid_by === userId) return true;
  return Boolean(
    expense.expense_splits?.some(
      (split) => split.user_id === userId && Number(split.amount_owed || 0) > 0
    )
  );
}

function splitRemaining(split?: ExpenseSplitRow) {
  if (!split) return 0;
  const paid = Number(split.amount_paid || (split.has_paid ? split.amount_owed : 0) || 0);
  return Math.max(Number(split.amount_owed || 0) - paid, 0);
}

function getExpenseSettlementState(expense: ExpenseRow, relevantSplits = expense.expense_splits || []) {
  if (isPersonalOnlyExpense(expense)) {
    const cleared = expense.status === "cleared";
    return {
      originalAmount: Number(expense.amount || 0),
      totalOwed: Number(expense.amount || 0),
      totalPaid: cleared ? Number(expense.amount || 0) : 0,
      remainingAmount: cleared ? 0 : Number(expense.amount || 0),
      status: cleared ? "cleared" as const : "pending" as const,
    };
  }
  const totalOwed = relevantSplits.reduce((sum, split) => sum + Number(split.amount_owed || 0), 0);
  const totalPaid = relevantSplits.reduce((sum, split) => sum + Math.min(Number(split.amount_paid || (split.has_paid ? split.amount_owed : 0) || 0), Number(split.amount_owed || 0)), 0);
  const remainingAmount = Math.max(totalOwed - totalPaid, 0);
  const status = remainingAmount <= 0.009 ? "cleared" as const : totalPaid > 0 ? "partial" as const : "pending" as const;
  return { originalAmount: Number(expense.amount || 0), totalOwed, totalPaid, remainingAmount, status };
}

function getSplitExpenseDisplayStatus(expense: ExpenseRow, currentUserId: string) {
  if (expense.paid_by === currentUserId) {
    return getExpenseSettlementState(expense, (expense.expense_splits || []).filter((split) => split.user_id !== currentUserId));
  }
  const mySplit = expense.expense_splits?.find((split) => split.user_id === currentUserId);
  return getExpenseSettlementState(expense, mySplit ? [mySplit] : []);
}

function getPersonalShareStatus(expense: ExpenseRow, currentUserId: string) {
  if (isPersonalOnlyExpense(expense)) {
    return expense.status === "cleared" ? "cleared" as const : "pending" as const;
  }
  if (expense.paid_by === currentUserId) return "cleared" as const;
  const mySplit = expense.expense_splits?.find((split) => split.user_id === currentUserId);
  return splitRemaining(mySplit) <= 0.009 ? "cleared" as const : "pending" as const;
}

function getPersonalExpenseDisplay(expense: ExpenseRow, currentUserId: string, groups: GroupRow[], friends: FriendProfile[], allExpenses: ExpenseRow[], settlements: SplitSettlementRow[]) {
  const personalOnly = isPersonalOnlyExpense(expense);
  if (personalOnly) {
    const state = getExpenseSettlementState(expense);
    return {
      amount: Number(expense.amount || 0),
      status: state.status,
      context: expense.note || "",
      canClear: expense.status !== "cleared",
      remainingAmount: state.remainingAmount,
      originalAmount: state.originalAmount,
    };
  }

  const payerName = expense.paid_by === currentUserId
    ? "You"
    : displayName(expense.payer_profile || friends.find((friend) => friend.user_id === expense.paid_by));
  const source = expense.group_id ? "Group" : "Split";
  const personalStatus = getPersonalShareStatus(expense, currentUserId);
  const myShare = Number(getExpenseShare(expense, currentUserId) || 0);

  if (expense.paid_by === currentUserId) {
    const group = groups.find((item) => item.id === expense.group_id);
    const context = expense.group_id
      ? `${source} · You paid${group?.name ? ` · ${group.name}` : ""}`
      : `${source} · You paid`;
    return { amount: myShare, status: personalStatus, context, canClear: false, remainingAmount: 0, originalAmount: myShare };
  }

  const mySplit = expense.expense_splits?.find((split) => split.user_id === currentUserId);
  const myRemaining = splitRemaining(mySplit);
  const amount = Number(mySplit?.amount_owed || myShare || 0);
  return {
    amount,
    status: personalStatus,
    context: `${source} · ${payerName} paid`,
    canClear: false,
    remainingAmount: personalStatus === "cleared" ? 0 : myRemaining,
    originalAmount: amount,
  };
}


function getSummary(expenses: ExpenseRow[], userId: string, settlements: SplitSettlementRow[] = [], groupSimplifyMap?: Record<string, boolean>) {
  let totalLent = 0;
  let totalOwed = 0;
  let personal = 0;
  let personalPending = 0;
  let personalCleared = 0;

  expenses.forEach((expense) => {
    const personalOnly = isPersonalOnlyExpense(expense);

    const share = personalOnly
      ? Number(expense.amount || 0)
      : Number(getExpenseShare(expense, userId) || 0);
    personal += share;
    const status = getPersonalShareStatus(expense, userId);
    if (status === "cleared") personalCleared += share;
    else personalPending += share;
  });

  buildDebtBalances(expenses, settlements, { currentUserId: userId, groupSimplifyMap }).forEach((balance) => {
    if (balance.toUserId === userId) totalLent += balance.amount;
    if (balance.fromUserId === userId) totalOwed += balance.amount;
  });

  return { totalLent, totalOwed, net: totalLent - totalOwed, personal, personalPending, personalCleared };
}

type ChartRange = "7d" | "30d" | "3m" | "6m" | "this_year" | "all";

const chartRangeLabels: Record<ChartRange, string> = {
  "7d": "Last 7 Days",
  "30d": "Last 30 Days",
  "3m": "Last 3 Months",
  "6m": "Last 6 Months",
  this_year: "This Year",
  all: "All Time",
};

const chartRangeHelpers: Record<ChartRange, string> = {
  "7d": "Daily spending",
  "30d": "Weekly trend",
  "3m": "Monthly trend",
  "6m": "Monthly trend",
  this_year: "Month-by-month",
  all: "Full history",
};

const expenseImpactForUser = (expense: ExpenseRow, userId: string) => Math.max(Number(getExpenseShare(expense, userId) || 0), 0);
const expenseSpendType = (expense: ExpenseRow) => {
  if (expense.group_id) return "group";
  if (expense.expense_splits?.length) return "split";
  return "personal";
};

const getRangeStart = (range: ChartRange, expenses: ExpenseRow[] = []) => {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  if (range === "7d") start.setDate(start.getDate() - 6);
  if (range === "30d") start.setDate(start.getDate() - 29);
  if (range === "3m") start.setMonth(start.getMonth() - 3);
  if (range === "6m") start.setMonth(start.getMonth() - 6);
  if (range === "this_year") start.setMonth(0, 1);
  if (range === "all") {
    const first = expenses
      .map((expense) => expense.created_at ? new Date(expense.created_at) : null)
      .filter((date): date is Date => Boolean(date) && !Number.isNaN(date.getTime()))
      .sort((a, b) => a.getTime() - b.getTime())[0];
    if (first) return new Date(first.getFullYear(), first.getMonth(), 1);
  }
  return start;
};

type ChartBucketUnit = SpendingChartBucketUnit;

const chartBucketUnit = (range: ChartRange): ChartBucketUnit => {
  if (range === "7d") return "day";
  if (range === "30d") return "week";
  return "month";
};

const monthSpan = (start: Date, end: Date) => ((end.getFullYear() - start.getFullYear()) * 12) + end.getMonth() - start.getMonth();

const startOfWeek = (date: Date) => {
  const copy = new Date(date);
  copy.setHours(0, 0, 0, 0);
  copy.setDate(copy.getDate() - copy.getDay());
  return copy;
};

const bucketKey = (date: Date, unit: ChartBucketUnit) => {
  if (unit === "year") return `${date.getFullYear()}`;
  if (unit === "month") return `${date.getFullYear()}-${date.getMonth()}`;
  if (unit === "week") {
    const weekStart = startOfWeek(date);
    return `${weekStart.getFullYear()}-${weekStart.getMonth()}-${weekStart.getDate()}`;
  }
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
};

const bucketLabel = (date: Date, unit: ChartBucketUnit, range: ChartRange) => {
  if (unit === "day") return date.toLocaleDateString("en-IN", { weekday: "short" });
  if (unit === "week") return date.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
  if (unit === "year") return String(date.getFullYear());
  if (range === "all") return date.toLocaleDateString("en-IN", { month: "short", year: "2-digit" });
  return date.toLocaleDateString("en-IN", { month: "short" });
};

const stepChartCursor = (date: Date, unit: ChartBucketUnit) => {
  if (unit === "year") date.setFullYear(date.getFullYear() + 1);
  else if (unit === "month") date.setMonth(date.getMonth() + 1);
  else if (unit === "week") date.setDate(date.getDate() + 7);
  else date.setDate(date.getDate() + 1);
};

function buildSpendingChart(expenses: ExpenseRow[], userId: string, range: ChartRange) {
  const start = getRangeStart(range, expenses);
  const end = new Date();
  const unit: ChartBucketUnit = range === "all" && monthSpan(start, end) > 18 ? "year" : chartBucketUnit(range);
  const buckets = new Map<string, { label: string; value: number; date: Date; unit: ChartBucketUnit }>();
  const cursor = unit === "week" ? startOfWeek(start) : new Date(start);
  if (unit === "year") cursor.setMonth(0, 1);
  if (unit === "month") cursor.setDate(1);
  cursor.setHours(0, 0, 0, 0);
  while (cursor <= end) {
    const key = bucketKey(cursor, unit);
    buckets.set(key, { label: bucketLabel(cursor, unit, range), value: 0, date: new Date(cursor), unit });
    stepChartCursor(cursor, unit);
  }
  expenses.forEach((expense) => {
    if (!expense.created_at) return;
    const date = new Date(expense.created_at);
    if (date < start || date > end) return;
    const key = bucketKey(date, unit);
    const existing = buckets.get(key) || { label: bucketLabel(date, unit, range), value: 0, date, unit };
    existing.value += expenseImpactForUser(expense, userId);
    buckets.set(key, existing);
  });
  return [...buckets.values()].sort((a, b) => a.date.getTime() - b.date.getTime());
}

function niceChartMax(value: number) {
  if (value <= 0) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const normalized = value / magnitude;
  const nice = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  return nice * magnitude;
}

function compactRupee(value: number) {
  if (value >= 100000) return `₹${Number((value / 100000).toFixed(value % 100000 === 0 ? 0 : 1))}L`;
  if (value >= 1000) return `₹${Number((value / 1000).toFixed(value % 1000 === 0 ? 0 : 1))}k`;
  return `₹${Math.round(value)}`;
}

function getSpendingAnalytics(expenses: ExpenseRow[], userId: string) {
  const totals = { personal: 0, split: 0, group: 0 };
  const byCategory: Record<string, number> = {};
  const byDay: Record<string, number> = {};
  const byMonth: Record<string, number> = {};
  let total = 0;
  expenses.forEach((expense) => {
    const impact = expenseImpactForUser(expense, userId);
    if (impact <= 0) return;
    const type = expenseSpendType(expense);
    totals[type] += impact;
    total += impact;
    const category = expense.category || type;
    byCategory[category] = (byCategory[category] || 0) + impact;
    const date = expense.created_at ? new Date(expense.created_at) : new Date();
    const dayKey = date.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
    const monthKey = date.toLocaleDateString("en-IN", { month: "short", year: "numeric" });
    byDay[dayKey] = (byDay[dayKey] || 0) + impact;
    byMonth[monthKey] = (byMonth[monthKey] || 0) + impact;
  });
  const topEntry = (items: Record<string, number>, dir: "high" | "low") => Object.entries(items).sort((a, b) => dir === "high" ? b[1] - a[1] : a[1] - b[1])[0];
  const days = Math.max(Object.keys(byDay).length, 1);
  const months = Math.max(Object.keys(byMonth).length, 1);
  const weekly = total / Math.max(days / 7, 1);
  const currentMonth = new Date();
  const previousMonth = new Date(currentMonth);
  previousMonth.setMonth(currentMonth.getMonth() - 1);
  const currentMonthTotal = expenses.filter((expense) => expense.created_at && new Date(expense.created_at).getMonth() === currentMonth.getMonth() && new Date(expense.created_at).getFullYear() === currentMonth.getFullYear()).reduce((sum, expense) => sum + expenseImpactForUser(expense, userId), 0);
  const previousMonthTotal = expenses.filter((expense) => expense.created_at && new Date(expense.created_at).getMonth() === previousMonth.getMonth() && new Date(expense.created_at).getFullYear() === previousMonth.getFullYear()).reduce((sum, expense) => sum + expenseImpactForUser(expense, userId), 0);
  const trend = previousMonthTotal > 0 ? ((currentMonthTotal - previousMonthTotal) / previousMonthTotal) * 100 : currentMonthTotal > 0 ? 100 : 0;
  return { total, totals, highestCategory: topEntry(byCategory, "high"), lowestCategory: topEntry(byCategory, "low"), averageDaily: total / days, averageWeekly: weekly, averageMonthly: total / months, topDay: topEntry(byDay, "high"), topMonth: topEntry(byMonth, "high"), trend };
}

function computeGroupBalances(expenses: ExpenseRow[], settlements: SplitSettlementRow[], group: GroupRow, currentUserId?: string, overrideSimplify?: boolean) {
  const enabled = overrideSimplify !== undefined ? overrideSimplify : isGroupSimplifyEnabled(group.id, group.simplify_debts);
  const balances = buildDebtBalances(expenses, settlements, { currentUserId, groupId: group.id, simplifyDebts: enabled });
  const memberNames = Object.fromEntries(group.group_members.map((member) => [member.user_id, member.user_id === currentUserId ? "You" : displayName(member.profiles)]));
  return balances.map((balance) => ({ ...balance, fromName: memberNames[balance.fromUserId] || balance.fromName, toName: memberNames[balance.toUserId] || balance.toName }));
}

const HomeView = ({ expenses, settlements, categories, groups = [], userId, setTab, openModal }: { expenses: ExpenseRow[]; settlements: SplitSettlementRow[]; categories: ExpenseCategoryRow[]; groups?: GroupRow[]; userId: string; setTab: (tab: TabKey) => void; openModal: (type: ModalType, item?: string) => void }) => {
  const [range, setRange] = useState<DateFilter>("month");
  const [rangeStart, setRangeStart] = useState("");
  const [rangeEnd, setRangeEnd] = useState("");
  const [status, setStatus] = useState<"all" | "pending" | "cleared">("all");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [chartFiltersOpen, setChartFiltersOpen] = useState(false);
  const [chartRange, setChartRange] = useState<ChartRange>("7d");
  const [draftChartRange, setDraftChartRange] = useState<ChartRange>("7d");
  const [activeBar, setActiveBar] = useState<string | null>(null);
  const clear = () => { setRange("month"); setRangeStart(""); setRangeEnd(""); setStatus("all"); };
  const activeFilterCount = (range !== "month" ? 1 : 0) + (rangeStart ? 1 : 0) + (rangeEnd ? 1 : 0) + (status !== "all" ? 1 : 0);
  const rangedExpenses = expenses.filter((expense) => filterByDate(expense.created_at, range, rangeStart, rangeEnd));
  const filteredExpenses = rangedExpenses.filter((expense) => status === "all" || expense.status === status);
  const groupSimplifyMap = useMemo(() => {
    const map: Record<string, boolean> = {};
    groups.forEach((g) => {
      map[g.id] = isGroupSimplifyEnabled(g.id, g.simplify_debts);
    });
    return map;
  }, [groups]);
  const summary = getSummary(filteredExpenses, userId, settlements, groupSimplifyMap);
  const allTimeSummary = getSummary(expenses, userId, settlements, groupSimplifyMap);
  const { toast } = useToast();
  const [balanceDetail, setBalanceDetail] = useState<"owe" | "get" | null>(null);

  useEffect(() => {
    if (!balanceDetail && !filtersOpen && !chartFiltersOpen) return;
    return registerBackHandler(() => {
      if (balanceDetail) {
        setBalanceDetail(null);
        return true;
      }
      if (filtersOpen) {
        setFiltersOpen(false);
        return true;
      }
      if (chartFiltersOpen) {
        setChartFiltersOpen(false);
        return true;
      }
      return false;
    });
  }, [balanceDetail, filtersOpen, chartFiltersOpen]);
  const allTimeBalances = useMemo(
    () => buildDebtBalances(expenses, settlements, { currentUserId: userId, groupSimplifyMap }),
    [expenses, settlements, userId, groupSimplifyMap]
  );
  const groupNames = useMemo(() => {
    const map: Record<string, string> = {};
    groups.forEach((g) => {
      map[g.id] = g.name;
    });
    return map;
  }, [groups]);
  const aggregatedDebts = useMemo(
    () => aggregateDebtsByUser(allTimeBalances, userId, groupNames),
    [allTimeBalances, userId, groupNames]
  );
  const youOweRows = aggregatedDebts.youOweRows;
  const youGetRows = aggregatedDebts.youGetRows;
  const youOweTotal = aggregatedDebts.totalOwed;
  const youGetTotal = aggregatedDebts.totalLent;
  const youOweAmountClass = youOweTotal > 0.009 ? "text-warning" : "text-muted-foreground";
  const youGetAmountClass = youGetTotal > 0.009 ? "text-success" : "text-muted-foreground";
  const openBalanceDetail = (type: "owe" | "get") => {
    const total = type === "owe" ? youOweTotal : youGetTotal;
    if (total <= 0.009) {
      toast({ title: type === "owe" ? "You currently don't owe anyone." : "Nobody owes you any money right now." });
      return;
    }
    setBalanceDetail(type);
  };
  const detailRows = balanceDetail === "owe" ? youOweRows : youGetRows;
  const detailTotal = balanceDetail === "owe" ? youOweTotal : youGetTotal;
  const recent = filteredExpenses.slice(0, 4);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const isSameDay = (value: string | null | undefined, date: Date) => {
    if (!value) return false;
    const itemDate = new Date(value);
    return itemDate.getFullYear() === date.getFullYear() && itemDate.getMonth() === date.getMonth() && itemDate.getDate() === date.getDate();
  };
  const daySpend = (date: Date) => expenses
    .filter((expense) => isSameDay(expense.created_at, date))
    .reduce((sum, expense) => sum + getExpenseShare(expense, userId), 0);
  const todayTotalSpend = daySpend(today);
  const yesterdayTotalSpend = daySpend(yesterday);
  const rawTrend = yesterdayTotalSpend > 0 ? ((todayTotalSpend - yesterdayTotalSpend) / yesterdayTotalSpend) * 100 : todayTotalSpend > 0 ? 100 : 0;
  const trendDirection = yesterdayTotalSpend === 0 && todayTotalSpend > 0 ? "up" : rawTrend > 0 ? "up" : rawTrend < 0 ? "down" : "flat";
  const trendLabel = `${rawTrend > 0 ? "+" : ""}${Number(rawTrend.toFixed(1)).toString().replace(".0", "")}%`;
  const TrendIcon = trendDirection === "up" ? TrendingUp : trendDirection === "down" ? TrendingDown : ArrowRight;
  const trendClass = trendDirection === "up" ? "bg-warning/15 text-warning" : trendDirection === "down" ? "bg-success/15 text-success" : "bg-muted text-muted-foreground";
  const chartData = useMemo(() => buildSpendingChart(expenses, userId, chartRange), [expenses, userId, chartRange]);
  const chartMax = niceChartMax(Math.max(...chartData.map((item) => item.value), 1));
  const chartTicks = [chartMax, chartMax * 0.75, chartMax * 0.5, chartMax * 0.25, 0];
  const { total: chartTotal, average: chartAverage } = getSpendingChartSummary(chartData);
  const hasChartData = chartTotal > 0;
  const chartLabels = getSpendingChartAxisLabels(chartData);
  const chartAverageLabel = getSpendingChartAverageLabel(chartData[0]?.unit);
  const chartRanges = ["7d", "30d", "3m", "6m", "this_year", "all"] as const;
  const chartPointCount = chartData.length;
  const chartColumnMinWidth = chartPointCount <= 4 ? 48 : chartPointCount <= 7 ? 40 : chartPointCount <= 12 ? 36 : 32;
  const chartInnerMinWidth = chartPointCount > 0 ? `${chartPointCount * chartColumnMinWidth}px` : "0px";
  const rotateChartLabels = chartPointCount > 12;
  const chartLabelHeight = rotateChartLabels ? "h-9" : chartPointCount > 7 ? "h-6" : "h-5";
  const chartLabelText = chartPointCount <= 7 ? "text-[10px] sm:text-[11px]" : "text-[9px] sm:text-[10px]";
  const openChartFilters = () => {
    setDraftChartRange(chartRange);
    setChartFiltersOpen(true);
  };
  const applyChartFilters = () => {
    setChartRange(draftChartRange);
    setActiveBar(null);
    setChartFiltersOpen(false);
  };

  return (
    <>
      <main className="space-y-6 pb-28">
        <section className="rounded-[1.4rem] bg-card p-5 shadow-panel sm:p-6">
          <div>
            <div className="flex items-start justify-between gap-3">
              <p className="pt-0.5 text-sm font-semibold text-muted-foreground">Net balance</p>
              <button
                type="button"
                onClick={() => openModal("chart-details")}
                title="Compared with yesterday · View spending details"
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-sm font-bold cursor-pointer transition-opacity hover:opacity-80 active:scale-95 ${trendClass}`}
                aria-label={`${trendLabel} compared with yesterday`}
              >
                <TrendIcon className="size-3.5" />
                {trendLabel}
              </button>
            </div>
            <p className="mt-2 text-4xl font-black leading-tight tracking-tight text-foreground sm:text-5xl">{money(Math.abs(allTimeSummary.net))}</p>
            <p className="mt-1 max-w-[18rem] text-sm font-medium leading-5 text-muted-foreground sm:max-w-none">Across personal expenses and shared balances</p>
          </div>
          <div className="mt-5 grid grid-cols-2 items-start gap-4">
            <button type="button" onClick={() => openBalanceDetail("get")} className="group flex min-h-[46px] min-w-0 cursor-pointer flex-col items-start justify-start gap-1 rounded-2xl px-2 py-1.5 text-left transition-colors hover:bg-elevated/60 active:bg-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <span className="flex max-w-full items-center gap-1 text-xs font-semibold leading-4 text-muted-foreground">
                <span>You Get</span>
                <ChevronRight className="size-3 opacity-60 transition-transform group-hover:translate-x-0.5" />
              </span>
              <span className={`spendova-money-value block max-w-full text-sm font-bold leading-5 min-[380px]:text-[15px] ${youGetAmountClass}`}>{money(youGetTotal)}</span>
            </button>
            <button type="button" onClick={() => openBalanceDetail("owe")} className="group flex min-h-[46px] min-w-0 cursor-pointer flex-col items-end justify-start gap-1 rounded-2xl px-2 py-1.5 text-right transition-colors hover:bg-elevated/60 active:bg-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <span className="inline-flex max-w-full flex-col items-start gap-1 text-left">
                <span className="flex max-w-full items-center gap-1 text-xs font-semibold leading-4 text-muted-foreground">
                  <span>You Owe</span>
                  <ChevronRight className="size-3 opacity-60 transition-transform group-hover:translate-x-0.5" />
                </span>
                <span className={`spendova-money-value block max-w-full text-sm font-bold leading-5 min-[380px]:text-[15px] ${youOweAmountClass}`}>{money(youOweTotal)}</span>
              </span>
            </button>
          </div>
        </section>

        <section>
          <SectionHeader title="Quick action" />
          <Button onClick={() => openModal("add-expense")} className="h-16 w-full justify-start gap-4 rounded-[1.25rem] px-5 text-left shadow-primary-action"><span className="grid size-10 place-items-center rounded-full bg-primary-foreground/15"><Plus className="size-5" /></span><span><span className="block text-base font-black">Add Expense</span><span className="block text-xs font-semibold opacity-85">Track a new expense</span></span></Button>
        </section>

        <section className="rounded-[1.25rem] bg-card p-4 shadow-panel sm:p-5">
          <div className="mb-4 flex items-start justify-between gap-3">
            <div className="min-w-0"><h2 className="text-base font-black tracking-tight text-foreground">Spending chart</h2><p className="mt-1 text-sm font-medium text-muted-foreground">{chartRangeLabels[chartRange]}</p></div>
            <div className="flex shrink-0 items-center gap-2"><button type="button" onClick={openChartFilters} className="inline-flex items-center gap-1.5 rounded-full bg-elevated px-3 py-2 text-xs font-bold text-primary sm:hidden"><Filter className="size-3.5" />Filter</button><button type="button" onClick={() => openModal("chart-details")} className="hidden text-sm font-bold text-primary sm:inline">Details</button></div>
          </div>
          <div className="mb-4 hidden gap-2 sm:flex sm:flex-wrap">{chartRanges.map((value) => <button key={value} type="button" onClick={() => { setChartRange(value); setActiveBar(null); }} className={`rounded-full px-3 py-2 text-xs font-bold ${chartRange === value ? "bg-primary text-primary-foreground shadow-primary-action" : "bg-elevated text-muted-foreground"}`}>{chartRangeLabels[value]}</button>)}</div>
          {!hasChartData ? (
            <div className="rounded-[1.25rem] bg-elevated p-6 text-center shadow-soft"><div className="mx-auto grid size-14 place-items-center rounded-full bg-primary/15 text-primary"><CircleDollarSign className="size-7" /></div><p className="mt-4 text-base font-black text-foreground">No spending yet</p><p className="mt-1 text-sm font-medium text-muted-foreground">Add an expense to see your chart here.</p><Button onClick={() => openModal("add-expense")} variant="quiet" className="mt-4"><Plus />Add Expense</Button></div>
          ) : (
            <>
              <div className="relative w-full max-w-full rounded-[1.25rem] bg-elevated px-1 py-4 shadow-soft sm:p-4">
                <div className="grid w-full max-w-full grid-cols-[1.55rem_minmax(0,1fr)] gap-1 sm:grid-cols-[2.4rem_minmax(0,1fr)] sm:gap-2">
                  <div className="relative h-40 sm:h-36">
                    {chartTicks.map((tick, index) => (
                      <span key={`${tick}-${index}`} className="absolute right-0 -translate-y-1/2 text-[8.5px] font-bold leading-none text-muted-foreground/80 sm:text-[10px]" style={{ top: `${(index / (chartTicks.length - 1)) * 100}%` }}>{compactRupee(tick)}</span>
                    ))}
                  </div>
                  <div className="min-w-0 overflow-x-auto overflow-y-visible pb-1">
                    <div className="min-w-full" style={{ minWidth: chartInnerMinWidth }}>
                      <div className="relative h-40 sm:h-36">
                        <div className="pointer-events-none absolute inset-0">
                          {chartTicks.map((tick, index) => (
                            <span key={`${tick}-${index}`} className="absolute left-0 h-px w-full bg-border/60" style={{ top: `${(index / (chartTicks.length - 1)) * 100}%` }} />
                          ))}
                        </div>
                        <div className="relative m-0 grid h-full w-full max-w-full items-end gap-1 sm:gap-2" style={{ gridTemplateColumns: `repeat(${chartData.length}, minmax(0, 1fr))` }}>
                          {chartData.map((item) => {
                            const key = `${item.label}-${item.date.toISOString()}`;
                            const selected = activeBar === key;
                            return <button key={key} type="button" onClick={() => setActiveBar(selected ? null : key)} className="group flex h-full min-w-0 items-end justify-center" aria-label={`${item.label}: ${money(item.value)}`}><span className={`block w-full max-w-10 rounded-t-full transition-all sm:max-w-8 ${selected ? "bg-primary" : item.value > 0 ? "bg-primary/75 group-hover:bg-primary" : "bg-primary/15"}`} style={{ height: item.value > 0 ? `${Math.max(12, (Number(item.value) / chartMax) * 100)}%` : "4px" }} />{selected ? <span className="absolute left-1/2 top-3 max-w-[calc(100%-0.5rem)] -translate-x-1/2 whitespace-nowrap rounded-xl bg-foreground px-2.5 py-1 text-center text-[11px] font-bold leading-tight text-background shadow-panel sm:text-xs"><span className="block">{item.date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</span><span className="mt-0.5 block">{money(item.value)}</span></span> : null}</button>;
                          })}
                        </div>
                      </div>
                      <div className={`mt-3 grid w-full max-w-full items-start gap-1 font-bold text-muted-foreground sm:gap-2 ${chartLabelHeight} ${chartLabelText}`} style={{ gridTemplateColumns: `repeat(${chartData.length}, minmax(0, 1fr))` }}>
                        {chartLabels.map((item) => <span key={`${item.index}-${item.label}`} className="flex min-w-0 justify-center overflow-visible"><span className={`block max-w-full leading-tight ${rotateChartLabels ? "origin-top -rotate-45 whitespace-nowrap" : "truncate text-center"}`}>{item.label}</span></span>)}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3"><div className="rounded-2xl bg-elevated p-4 shadow-soft"><p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Total Spending</p><p className="mt-2 text-lg font-black text-foreground">{money(chartTotal)}</p></div><div className="rounded-2xl bg-elevated p-4 shadow-soft"><p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">{chartAverageLabel}</p><p className="mt-2 text-lg font-black text-foreground">{money(chartAverage)}</p></div></div>
              <p className="mt-3 text-sm font-medium text-muted-foreground">Keep tracking your expenses for better insights.</p>
            </>
          )}
        </section>

        <section>
          <div className="mb-3 flex items-center justify-between gap-3"><div><h2 className="text-base font-black tracking-tight text-foreground">Recent activity</h2><p className="mt-0.5 text-xs font-medium text-muted-foreground">Latest spending and split updates</p></div><FilterTrigger count={activeFilterCount} onClick={() => setFiltersOpen(true)} /></div>
          <div className="space-y-3">{recent.length === 0 ? (expenses.length === 0 ? <EmptyCard text="No activity yet." /> : <FilterEmptyState onClear={clear} isDefault={range === "month"} onViewAll={() => setRange("all")} />) : recent.map((expense) => { const share = getExpenseShare(expense, userId); return <div key={expense.id} className="flex items-center justify-between gap-3 rounded-2xl bg-card p-4 shadow-soft"><div className="min-w-0"><h3 className="truncate font-bold text-foreground">{expense.category || "Expense"}</h3><CategoryBadge label={categoryLabel(expense, categories)} /><p className="mt-1 text-sm text-muted-foreground">{dateLabel(expense.created_at)}</p></div><div className="shrink-0 text-right"><p className="font-black text-foreground">{money(share)}</p></div></div>; })}</div>
        </section>

        <Drawer open={chartFiltersOpen} onOpenChange={setChartFiltersOpen}>
          <DrawerContent className="mx-auto flex max-h-[calc(100svh_-_env(safe-area-inset-top)_-_0.75rem)] max-h-[calc(100dvh_-_env(safe-area-inset-top)_-_0.75rem)] w-full max-w-3xl flex-col overflow-hidden rounded-t-3xl border-border bg-card px-4 pb-[calc(env(safe-area-inset-bottom)+1rem)]">
            <DrawerHeader className="shrink-0 px-0 pb-2 text-left"><DrawerTitle>Chart range</DrawerTitle><DrawerDescription>Choose how much spending history to show.</DrawerDescription></DrawerHeader>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1">
              <div className="space-y-2 pb-3">{chartRanges.map((value) => <button key={value} type="button" onClick={() => setDraftChartRange(value)} className={`flex w-full items-center justify-between rounded-2xl border px-4 py-3 text-left transition-colors ${draftChartRange === value ? "border-primary bg-primary/10 text-foreground shadow-soft" : "border-border bg-elevated text-foreground"}`}><span><span className="block text-sm font-black">{chartRangeLabels[value]}</span><span className="mt-0.5 block text-xs font-semibold text-muted-foreground">{chartRangeHelpers[value]}</span></span>{draftChartRange === value ? <Check className="size-4 text-primary" /> : null}</button>)}</div>
            </div>
            <div className="shrink-0 flex gap-2 border-t border-border/60 bg-card pt-3"><Button type="button" variant="quiet" className="flex-1" onClick={() => setChartFiltersOpen(false)}>Cancel</Button><Button type="button" className="flex-1 shadow-primary-action" onClick={applyChartFilters}>Apply</Button></div>
          </DrawerContent>
        </Drawer>

        <FilterSheet open={filtersOpen} onOpenChange={setFiltersOpen} title="Overview activity filters" onClear={clear}>
          <DateFilterControls value={range} start={rangeStart} end={rangeEnd} onDateChange={(value) => setRange(value as DateFilter)} onStartChange={setRangeStart} onEndChange={setRangeEnd} />
          <FilterField label="Status" value={status} onChange={(value) => setStatus(value as "all" | "pending" | "cleared")} options={[{ value: "all", label: "All" }, { value: "pending", label: "Pending" }, { value: "cleared", label: "Cleared" }]} />
        </FilterSheet>

        <section>
          <SectionHeader title="Shortcuts" />
          <div className="space-y-3">{[{ title: "Split", value: money(summary.totalLent + summary.totalOwed), icon: Split, tab: "split" as TabKey }, { title: "Personal", value: money(summary.personal), icon: WalletCards, tab: "personal" as TabKey }].map((item) => <button key={item.title} onClick={() => setTab(item.tab)} className="flex w-full items-center justify-between rounded-2xl bg-card p-4 text-left shadow-soft transition-shadow hover:shadow-panel"><span className="flex min-w-0 items-center gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-full bg-elevated text-primary"><item.icon className="size-4" /></span><span className="min-w-0"><span className="block font-bold text-foreground">{item.title}</span><span className="text-sm text-muted-foreground">Current data</span></span></span><span className="flex shrink-0 items-center gap-2 font-bold text-foreground">{item.value}<ChevronRight className="size-4 text-muted-foreground" /></span></button>)}</div>
        </section>
      </main>
      <BalanceDetailDrawer
        balanceDetail={balanceDetail}
        onClose={() => setBalanceDetail(null)}
        detailRows={detailRows}
        detailTotal={detailTotal}
        onSettle={(settleId) => {
          setBalanceDetail(null);
          setTimeout(() => openModal("settle-up", settleId), 150);
        }}
      />
    </>
  );
};

const BalanceDetailDrawer = ({
  balanceDetail,
  onClose,
  detailRows,
  detailTotal,
  onSettle,
}: {
  balanceDetail: "owe" | "get" | null;
  onClose: () => void;
  detailRows: ReturnType<typeof aggregateDebtsByUser>["youOweRows"];
  detailTotal: number;
  onSettle: (settleId: string) => void;
}) => {
  const { toast } = useToast();
  const [remindingId, setRemindingId] = useState<string | null>(null);
  const [remindedIds, setRemindedIds] = useState<Record<string, boolean>>({});

  const sendPaymentReminder = async (row: ReturnType<typeof aggregateDebtsByUser>["youOweRows"][number]) => {
    if (remindingId === row.settleId || remindedIds[row.settleId]) return;
    setRemindingId(row.settleId);
    try {
      const { error } = await supabase.functions.invoke("send-shared-notification", {
        body: {
          type: "payment_reminder",
          recipients: [row.settleId],
          title: "Payment Reminder",
          message: `{actor} reminded you to settle ${money(row.amount)}.`,
          entity_type: "payment_reminder",
          entity_id: null,
          amount: row.amount,
        },
      });
      if (error) throw error;
      setRemindedIds((prev) => ({ ...prev, [row.settleId]: true }));
      toast({
        title: "Reminder sent",
        description: `${row.name} was notified about ${money(row.amount)}.`,
      });
    } catch (err: any) {
      console.error("Could not send reminder:", err);
      toast({
        title: "Could not send reminder",
        description: getFriendlyErrorMessage(err, "friend"),
        variant: "destructive",
      });
    } finally {
      setRemindingId(null);
    }
  };

  const sendWhatsAppReminder = async (row: ReturnType<typeof aggregateDebtsByUser>["youOweRows"][number]) => {
    const message = `Hi ${row.name}, gentle reminder to settle ${money(row.amount)} on Spendova.`;
    try {
      const { data } = await supabase
        .from("profiles")
        .select("phone")
        .eq("user_id", row.settleId)
        .maybeSingle();
      if (data?.phone) {
        window.open(buildWhatsAppUrl(data.phone, message), "_blank", "noopener,noreferrer");
        return;
      }
    } catch {
      // Fallback to generic WhatsApp share if phone lookup fails
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, "_blank", "noopener,noreferrer");
  };

  return (
    <Drawer open={Boolean(balanceDetail)} onOpenChange={(open) => !open && onClose()}>
      <DrawerContent className="mx-auto max-h-[calc(100svh_-_env(safe-area-inset-top)_-_0.75rem)] max-h-[calc(100dvh_-_env(safe-area-inset-top)_-_0.75rem)] max-w-3xl overflow-hidden rounded-t-3xl border-border bg-card px-4 pb-[calc(env(safe-area-inset-bottom)+1rem)]">
        <DrawerHeader className="px-0 pb-2 text-left">
          <DrawerTitle>{balanceDetail === "owe" ? "You Owe" : "You Get"}</DrawerTitle>
          <DrawerDescription>{balanceDetail === "owe" ? "People you need to pay." : "People who need to pay you."}</DrawerDescription>
        </DrawerHeader>
        <div className="max-h-[55dvh] overflow-y-auto overscroll-contain rounded-2xl bg-elevated/70">
          {detailRows.map((row, index) => {
            const isReminded = Boolean(remindedIds[row.settleId]);
            const isReminding = remindingId === row.settleId;
            return (
              <div key={`${row.name}-${index}`} className={`flex items-center justify-between gap-2.5 px-4 py-3 text-sm ${index < detailRows.length - 1 ? "border-b border-border/60" : ""}`}>
                <div className="flex-1 min-w-0 mr-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate font-bold text-foreground">{row.name}</span>
                    <span className="spendova-money-value shrink-0 font-black text-foreground">{money(row.amount)}</span>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {balanceDetail === "get" && (
                    <>
                      <Button
                        type="button"
                        onClick={() => sendPaymentReminder(row)}
                        disabled={isReminding || isReminded}
                        size="sm"
                        variant="outline"
                        aria-label={`Send payment reminder to ${row.name}`}
                        title={isReminded ? "Reminder sent" : "Send payment reminder"}
                        className="h-7 w-7 p-0 shrink-0 rounded-lg bg-background"
                      >
                        {isReminded ? <Check className="size-3.5 text-success" /> : <Bell className="size-3.5 text-primary" />}
                      </Button>
                      <Button
                        type="button"
                        onClick={() => sendWhatsAppReminder(row)}
                        size="sm"
                        variant="outline"
                        aria-label={`Remind ${row.name} on WhatsApp`}
                        title="Remind on WhatsApp"
                        className="h-7 w-7 p-0 shrink-0 rounded-lg bg-background"
                      >
                        <Share2 className="size-3.5 text-muted-foreground" />
                      </Button>
                    </>
                  )}
                  <Button
                    onClick={() => onSettle(row.settleId)}
                    size="sm"
                    variant="outline"
                    className="h-7 px-3 text-xs font-bold shrink-0 rounded-lg bg-background"
                  >
                    Settle
                  </Button>
                </div>
              </div>
            );
          })}
          <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-3 text-sm">
            <span className="font-black text-foreground">Total</span>
            <span className={`spendova-money-value shrink-0 font-black ${balanceDetail === "owe" ? "text-warning" : "text-success"}`}>{money(detailTotal)}</span>
          </div>
        </div>
      </DrawerContent>
    </Drawer>
  );
};

const EmptyCard = ({ text }: { text: string }) => <div className="rounded-2xl border border-dashed border-border bg-card p-6 text-center text-sm font-medium text-muted-foreground">{text}</div>;

const DashboardLoadingFallback = () => {
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    const id = window.setTimeout(() => setSlow(true), 5000);
    return () => window.clearTimeout(id);
  }, []);

  return (
    <AppLoader
      message={slow ? "Taking longer than expected..." : "Preparing your workspace..."}
      showFallbackActions={slow}
      onRetry={() => window.location.reload()}
      onGoToLogin={() => window.location.assign("/login")}
    />
  );
};

const PersonalView = ({ expenses, settlements, summary, categories, currentUserId, groups, friends, openModal }: { expenses: ExpenseRow[]; settlements: SplitSettlementRow[]; summary: ReturnType<typeof getSummary>; categories: ExpenseCategoryRow[]; currentUserId: string; groups: GroupRow[]; friends: FriendProfile[]; openModal: (type: ModalType, item?: string) => void }) => {
  const { toast } = useToast();
  const defaultFilters = { status: "all", date: "month", dateStart: "", dateEnd: "", sort: "newest", category: "all" };
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [balanceDetail, setBalanceDetail] = useState<"owe" | "get" | null>(null);
  const [filters, setFilters] = useState(defaultFilters);

  useEffect(() => {
    if (!balanceDetail && !filtersOpen) return;
    return registerBackHandler(() => {
      if (balanceDetail) {
        setBalanceDetail(null);
        return true;
      }
      if (filtersOpen) {
        setFiltersOpen(false);
        return true;
      }
      return false;
    });
  }, [balanceDetail, filtersOpen]);
  const personalExpenses = expenses.filter((expense) => expense.paid_by === currentUserId || expense.expense_splits?.some((split) => split.user_id === currentUserId));
  const personalCategories = scopedCategories(categories, "personal", currentUserId);
  const activeFilterCount = Object.entries(filters).filter(([key, value]) => value !== defaultFilters[key as keyof typeof defaultFilters]).length;
  const clearFilters = () => setFilters(defaultFilters);
  const visibleExpenses = sortByDateOrAmount(
    personalExpenses.filter((expense) => {
      const display = getPersonalExpenseDisplay(expense, currentUserId, groups, friends, expenses, settlements);
      const expenseStatus = display.status;
      if (filters.status !== "all" && expenseStatus !== filters.status) return false;
      if (filters.category === UNCATEGORIZED_CATEGORY && categoryLabel(expense, categories) !== "Uncategorized") return false;
      if (filters.category !== "all" && filters.category !== UNCATEGORIZED_CATEGORY && expense.category_id !== filters.category) return false;
      return filterByDate(expense.created_at, filters.date as DateFilter, filters.dateStart, filters.dateEnd);
    }),
    filters.sort as AmountSort,
    (expense) => expense.created_at,
    (expense) => Number(getPersonalExpenseDisplay(expense, currentUserId, groups, friends, expenses, settlements).amount || 0),
  );
  const filteredPersonalSummary = getSummary(visibleExpenses, currentUserId, settlements);
  const groupNames = useMemo(() => {
    const map: Record<string, string> = {};
    groups.forEach((g) => {
      map[g.id] = g.name;
    });
    return map;
  }, [groups]);
  const groupSimplifyMap = useMemo(() => {
    const map: Record<string, boolean> = {};
    groups.forEach((g) => {
      map[g.id] = isGroupSimplifyEnabled(g.id, g.simplify_debts);
    });
    return map;
  }, [groups]);
  const allTimePersonalBalances = useMemo(
    () => buildDebtBalances(expenses, settlements, { currentUserId, groupSimplifyMap }),
    [expenses, settlements, currentUserId, groupSimplifyMap]
  );
  const aggregatedDebts = useMemo(
    () => aggregateDebtsByUser(allTimePersonalBalances, currentUserId, groupNames),
    [allTimePersonalBalances, currentUserId, groupNames]
  );
  const youOweRows = aggregatedDebts.youOweRows;
  const youGetRows = aggregatedDebts.youGetRows;
  const youOweTotal = aggregatedDebts.totalOwed;
  const youGetTotal = aggregatedDebts.totalLent;
  const youOweAmountClass = youOweTotal > 0.009 ? "text-warning" : "text-muted-foreground";
  const youGetAmountClass = youGetTotal > 0.009 ? "text-success" : "text-muted-foreground";
  const openBalanceDetail = (type: "owe" | "get") => {
    const total = type === "owe" ? youOweTotal : youGetTotal;
    if (total <= 0.009) {
      toast({ title: type === "owe" ? "You currently don't owe anyone." : "Nobody owes you any money right now." });
      return;
    }
    setBalanceDetail(type);
  };
  const detailRows = balanceDetail === "owe" ? youOweRows : youGetRows;
  const detailTotal = balanceDetail === "owe" ? youOweTotal : youGetTotal;
  return (
    <>
      <main className="space-y-6">
        <section className="rounded-[1.25rem] bg-card p-5 shadow-panel">
          <p className="text-sm font-medium text-muted-foreground">Personal spend</p>
          <p className="mt-1 text-3xl font-bold tracking-tight text-foreground">{money(filteredPersonalSummary.personal)}</p>
          <div className="mt-5 grid grid-cols-2 items-start gap-4">
            <button type="button" onClick={() => openBalanceDetail("get")} className="group flex min-h-[46px] min-w-0 cursor-pointer flex-col items-start justify-start gap-1 rounded-2xl px-2 py-1.5 text-left transition-colors hover:bg-elevated/60 active:bg-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <span className="flex max-w-full items-center gap-1 text-xs font-semibold leading-4 text-muted-foreground">
                <span>You Get</span>
                <ChevronRight className="size-3 opacity-60 transition-transform group-hover:translate-x-0.5" />
              </span>
              <span className={`spendova-money-value block max-w-full text-sm font-bold leading-5 min-[380px]:text-[15px] ${youGetAmountClass}`}>{money(youGetTotal)}</span>
            </button>
            <button type="button" onClick={() => openBalanceDetail("owe")} className="group flex min-h-[46px] min-w-0 cursor-pointer flex-col items-end justify-start gap-1 rounded-2xl px-2 py-1.5 text-right transition-colors hover:bg-elevated/60 active:bg-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <span className="inline-flex max-w-full flex-col items-start gap-1 text-left">
                <span className="flex max-w-full items-center gap-1 text-xs font-semibold leading-4 text-muted-foreground">
                  <span>You Owe</span>
                  <ChevronRight className="size-3 opacity-60 transition-transform group-hover:translate-x-0.5" />
                </span>
                <span className={`spendova-money-value block max-w-full text-sm font-bold leading-5 min-[380px]:text-[15px] ${youOweAmountClass}`}>{money(youOweTotal)}</span>
              </span>
            </button>
          </div>
        </section>
        <section className="pb-16">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-bold tracking-tight text-foreground">Personal expenses</h2>
            <FilterTrigger count={activeFilterCount} onClick={() => setFiltersOpen(true)} />
          </div>
          <div className="space-y-3">
            {personalExpenses.length === 0 ? (
              <BeautifulEmptyState
                icon={Receipt}
                title="No personal expenses"
                subtitle="Track your daily un-split expenses here."
                actionLabel="Add Expense"
                onAction={() => openModal("add-expense")}
              />
            ) : visibleExpenses.length === 0 ? <FilterEmptyState onClear={clearFilters} isDefault={activeFilterCount === 0} onViewAll={() => setFilters((current) => ({ ...current, date: "all" }))} /> : visibleExpenses.map((expense) => {
              const display = getPersonalExpenseDisplay(expense, currentUserId, groups, friends, expenses, settlements);
              return (
                <article
                  key={expense.id}
                  onClick={() => openModal("expense-summary", expense.id)}
                  className="cursor-pointer rounded-2xl bg-card p-4 shadow-soft transition hover:bg-elevated/40 active:scale-[0.995]"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="font-bold text-foreground">{expense.category || "Expense"}</h3>
                      <CategoryBadge label={categoryLabel(expense, categories)} />
                      {display.context ? <p className="mt-1 text-sm font-medium text-muted-foreground">{display.context}</p> : null}
                      <p className="mt-1 text-sm text-muted-foreground">{dateLabel(expense.created_at)}</p>
                    </div>
                    <div className="text-right"><p className="font-bold text-foreground">{money(display.amount)}</p></div>
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2" onClick={(e) => e.stopPropagation()}>
                    <Button onClick={() => openModal("edit-expense", expense.id)} variant="quiet" size="sm"><Pencil />Edit</Button>
                    <Button onClick={() => openModal("delete-expense", expense.id)} variant="quiet" size="sm"><Trash2 />Delete</Button>
                    {display.canClear && <Button onClick={() => openModal("clear-expense", expense.id)} variant="quiet" size="sm"><Check />Clear</Button>}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
        <FilterSheet open={filtersOpen} onOpenChange={setFiltersOpen} title="Personal expense filters" onClear={clearFilters}>
          <FilterField label="Status" value={filters.status} onChange={(status) => setFilters((current) => ({ ...current, status }))} options={[{ value: "all", label: "All" }, { value: "pending", label: "Pending" }, { value: "cleared", label: "Cleared" }]} />
          <DateFilterControls value={filters.date} start={filters.dateStart} end={filters.dateEnd} onDateChange={(date) => setFilters((current) => ({ ...current, date }))} onStartChange={(dateStart) => setFilters((current) => ({ ...current, dateStart }))} onEndChange={(dateEnd) => setFilters((current) => ({ ...current, dateEnd }))} />
          <FilterField label="Sort" value={filters.sort} onChange={(sort) => setFilters((current) => ({ ...current, sort }))} options={[{ value: "newest", label: "Newest first" }, { value: "oldest", label: "Oldest first" }, { value: "amount-desc", label: "Amount high to low" }, { value: "amount-asc", label: "Amount low to high" }]} />
          <FilterField label="Category" value={filters.category} onChange={(category) => setFilters((current) => ({ ...current, category }))} options={[{ value: "all", label: "All categories" }, { value: UNCATEGORIZED_CATEGORY, label: "Uncategorized" }, ...personalCategories.map((category) => ({ value: category.id, label: category.name }))]} />
        </FilterSheet>
        <button onClick={() => openModal("add-expense")} className="fixed bottom-28 right-4 z-20 inline-flex items-center gap-2 rounded-full bg-primary px-5 py-3 text-sm font-bold text-primary-foreground shadow-primary-action sm:right-8">
          <Plus className="size-4" />Add expense
        </button>
      </main>
      <BalanceDetailDrawer
        balanceDetail={balanceDetail}
        onClose={() => setBalanceDetail(null)}
        detailRows={detailRows}
        detailTotal={detailTotal}
        onSettle={(settleId) => {
          setBalanceDetail(null);
          setTimeout(() => openModal("settle-up", settleId), 150);
        }}
      />
    </>
  );
};

const SplitView = ({ data, currentUserId, openModal }: { data: AppData; currentUserId: string; openModal: (type: ModalType, item?: string) => void }) => {
  const navigate = useNavigate();
  type SplitSubTab = "all" | "groups" | "friends";
  const [subTab, setSubTab] = useState<SplitSubTab>("all");
  const seenRequestIdsStorageKey = `spendova-seen-friend-requests-${currentUserId}`;
  const [seenRequestIds, setSeenRequestIds] = useState<string[]>(() => {
    try {
      const stored = JSON.parse(safeStorage.getItem(seenRequestIdsStorageKey) || "[]");
      return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === "string") : [];
    } catch {
      return [];
    }
  });
  const [query, setQuery] = useState("");
  const defaultFilters = { balance: "all", sort: "highest" };
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [filters, setFilters] = useState(defaultFilters);

  useEffect(() => {
    if (subTab === "all" && !filtersOpen) return;
    return registerBackHandler(() => {
      if (filtersOpen) {
        setFiltersOpen(false);
        return true;
      }
      if (subTab !== "all") {
        setSubTab("all");
        return true;
      }
      return false;
    });
  }, [subTab, filtersOpen]);
  const pendingRequestIds = [...data.incomingRequests, ...data.outgoingRequests].map((request) => request.id);
  const requestCount = pendingRequestIds.filter((id) => !seenRequestIds.includes(id)).length;
  const activeFilterCount = Object.entries(filters).filter(([key, value]) => value !== defaultFilters[key as keyof typeof defaultFilters]).length;
  const clearFilters = () => setFilters(defaultFilters);
  const matchesBalanceFilter = (net: number) => {
    if (filters.balance === "owed") return net > 0.009;
    if (filters.balance === "owe") return net < -0.009;
    if (filters.balance === "settled") return Math.abs(net) <= 0.009;
    return true;
  };
  const friendItems = data.friends.map((friend) => {
    const balances = buildDebtBalances(data.expenses, data.settlements, { currentUserId, friendId: friend.user_id, groupId: null });
    const owedToMe = balances.filter((balance) => balance.toUserId === currentUserId).reduce((sum, balance) => sum + balance.amount, 0);
    const iOwe = balances.filter((balance) => balance.fromUserId === currentUserId).reduce((sum, balance) => sum + balance.amount, 0);
    const latest = data.expenses.filter((expense) => !expense.group_id && (expense.paid_by === friend.user_id || expense.expense_splits?.some((split) => split.user_id === friend.user_id))).reduce((max, expense) => Math.max(max, new Date(expense.created_at || 0).getTime()), 0);
    return { friend, net: owedToMe - iOwe, latest };
  });
  const groupItems = data.groups.map((group) => {
    const balances = computeGroupBalances(data.expenses, data.settlements, group, currentUserId);
    const owedToMe = balances.filter((balance) => balance.toUserId === currentUserId).reduce((sum, balance) => sum + balance.amount, 0);
    const iOwe = balances.filter((balance) => balance.fromUserId === currentUserId).reduce((sum, balance) => sum + balance.amount, 0);
    const latest = data.expenses.filter((expense) => expense.group_id === group.id).reduce((max, expense) => Math.max(max, new Date(expense.created_at || 0).getTime()), 0);
    return { group, net: owedToMe - iOwe, latest };
  });
  const sortSplitItems = <T extends { net: number; latest: number }>(items: T[], getName: (item: T) => string) => [...items].sort((a, b) => {
    if (filters.sort === "lowest") return Math.abs(a.net) - Math.abs(b.net);
    if (filters.sort === "az") return getName(a).localeCompare(getName(b));
    if (filters.sort === "recent") return b.latest - a.latest;
    return Math.abs(b.net) - Math.abs(a.net);
  });
  const filteredFriends = sortSplitItems(
    friendItems.filter(({ friend, net }) => (displayName(friend).toLowerCase().includes(query.toLowerCase()) || (friend.username || "").toLowerCase().includes(query.toLowerCase())) && matchesBalanceFilter(net)),
    ({ friend }) => displayName(friend),
  );
  const filteredGroups = sortSplitItems(
    groupItems.filter(({ group, net }) => group.name.toLowerCase().includes(query.toLowerCase()) && matchesBalanceFilter(net)),
    ({ group }) => group.name,
  );
  const activeSplitItems = subTab === "friends" ? filteredFriends : subTab === "groups" ? filteredGroups : [...filteredGroups, ...filteredFriends];
  const openDetail = (kind: "friend" | "group", id: string) => {
    safeStorage.setItem("spendova-split-scroll", String(window.scrollY));
    navigate(`/split/${kind}/${id}`);
  };
  const openFriendRequests = () => {
    safeStorage.setItem(seenRequestIdsStorageKey, JSON.stringify(pendingRequestIds));
    setSeenRequestIds(pendingRequestIds);
    openModal("friend-requests");
  };
  useEffect(() => {
    try {
      const stored = JSON.parse(safeStorage.getItem(seenRequestIdsStorageKey) || "[]");
      setSeenRequestIds(Array.isArray(stored) ? stored.filter((id): id is string => typeof id === "string") : []);
    } catch {
      setSeenRequestIds([]);
    }
  }, [seenRequestIdsStorageKey]);
  useEffect(() => {
    const saved = Number(safeStorage.getItem("spendova-split-scroll") || 0);
    if (saved > 0) {
      window.requestAnimationFrame(() => window.scrollTo({ top: saved }));
      safeStorage.removeItem("spendova-split-scroll");
    }
  }, []);

  return (
    <main className="space-y-6">
      <section className="rounded-[1.25rem] bg-card p-4 shadow-panel">
        <div className="flex rounded-full bg-elevated p-1">
          {(["all", "groups", "friends"] as const).map((key) => (
            <button
              key={key}
              onClick={() => setSubTab(key)}
              className={`flex-1 rounded-full px-3 py-2 text-xs sm:text-sm font-bold capitalize transition-colors ${subTab === key ? "bg-primary text-primary-foreground shadow-primary-action" : "text-muted-foreground"}`}
            >
              {key === "all" ? "All" : key === "groups" ? `Groups (${filteredGroups.length})` : `Friends (${filteredFriends.length})`}
            </button>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex flex-1 min-w-0 items-center gap-2 rounded-full border border-input bg-background px-3.5 py-2.5 sm:px-4 sm:py-3 shadow-soft">
            <Search className="size-4 shrink-0 text-muted-foreground" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="min-w-0 flex-1 bg-transparent text-sm outline-none"
              placeholder="Search groups or friends"
            />
            {query ? (
              <button type="button" onClick={() => setQuery("")} className="shrink-0 text-muted-foreground hover:text-foreground">
                <X className="size-4" />
              </button>
            ) : null}
          </div>
          <FilterTrigger count={activeFilterCount} onClick={() => setFiltersOpen(true)} />
        </div>

        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <Button
            onClick={() => openModal("create-group")}
            variant="outline"
            className="h-10 sm:h-11 flex-1 min-w-0 rounded-full border-border/80 bg-card px-2.5 text-[11px] font-bold text-foreground shadow-soft hover:bg-elevated sm:px-4 sm:text-sm whitespace-nowrap"
          >
            <Plus className="mr-1 size-3.5 sm:size-4 shrink-0 text-primary" />
            <span>New Group</span>
          </Button>
          <Button
            onClick={() => openModal("add-friend")}
            variant="outline"
            className="h-10 sm:h-11 flex-1 min-w-0 rounded-full border-border/80 bg-card px-2.5 text-[11px] font-bold text-foreground shadow-soft hover:bg-elevated sm:px-4 sm:text-sm whitespace-nowrap"
          >
            <UserPlus className="mr-1 size-3.5 sm:size-4 shrink-0 text-primary" />
            <span>Add Friend</span>
          </Button>
          <Button
            onClick={openFriendRequests}
            variant="quiet"
            className="relative h-10 sm:h-11 shrink-0 rounded-full border border-border/60 bg-card px-2.5 sm:px-3 text-[11px] sm:text-xs font-bold shadow-soft whitespace-nowrap"
          >
            <Inbox className="mr-1 size-3.5 sm:size-4 shrink-0" />
            <span>Requests</span>
            <CountBadge count={requestCount} className="ring-background" />
          </Button>
        </div>
      </section>

      {(subTab === "all" || subTab === "groups") && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold tracking-tight text-foreground">Groups</h2>
            <span className="text-xs font-medium text-muted-foreground">{filteredGroups.length} {filteredGroups.length === 1 ? "group" : "groups"}</span>
          </div>
          <div className="space-y-3">
            {filteredGroups.length === 0 ? (
              data.groups.length === 0 ? (
                <BeautifulEmptyState
                  icon={Home}
                  title="No groups yet"
                  subtitle="Create a group to split shared expenses with friends or family."
                  actionLabel="Create Group"
                  onAction={() => openModal("create-group")}
                />
              ) : (
                <FilterEmptyState onClear={clearFilters} isDefault={activeFilterCount === 0} onViewAll={() => setFilters((current) => ({ ...current, date: "all" }))} />
              )
            ) : (
              filteredGroups.map(({ group, net }) => (
                <button
                  key={group.id}
                  onClick={() => openDetail("group", group.id)}
                  className="flex w-full items-center justify-between gap-3 rounded-2xl bg-card p-4 text-left shadow-soft transition-shadow hover:shadow-panel"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="grid size-11 place-items-center rounded-full bg-elevated text-xl shrink-0">{group.emoji || "🏠"}</span>
                    <div className="min-w-0">
                      <h3 className="truncate font-bold text-foreground">{group.name}</h3>
                      <p className="text-sm text-muted-foreground">{group.group_members.length} members</p>
                    </div>
                  </div>
                  <div className="max-w-[48%] shrink-0 text-right">
                    <p className={`text-sm font-bold ${net > 0 ? "text-success" : net < 0 ? "text-warning" : "text-muted-foreground"}`}>
                      {net > 0 ? `You are owed ${money(net)}` : net < 0 ? `You owe ${money(Math.abs(net))}` : "Settled"}
                    </p>
                    <ChevronRight className="ml-auto mt-1 size-4 text-muted-foreground" />
                  </div>
                </button>
              ))
            )}
          </div>
        </section>
      )}

      {(subTab === "all" || subTab === "friends") && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold tracking-tight text-foreground">Friends</h2>
            <span className="text-xs font-medium text-muted-foreground">{filteredFriends.length} {filteredFriends.length === 1 ? "friend" : "friends"}</span>
          </div>
          <div className="space-y-3">
            {filteredFriends.length === 0 ? (
              data.friends.length === 0 ? (
                <BeautifulEmptyState
                  icon={Users}
                  title="No friends yet"
                  subtitle="Add friends to start splitting expenses easily."
                  actionLabel="Add Friend"
                  onAction={() => openModal("add-friend")}
                />
              ) : (
                <FilterEmptyState onClear={clearFilters} isDefault={activeFilterCount === 0} onViewAll={() => setFilters((current) => ({ ...current, date: "all" }))} />
              )
            ) : (
              filteredFriends.map(({ friend, net }) => (
                <button
                  key={friend.user_id}
                  onClick={() => openDetail("friend", friend.user_id)}
                  className="flex w-full items-center justify-between gap-3 rounded-2xl bg-card p-4 text-left shadow-soft transition-shadow hover:shadow-panel"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="grid size-11 place-items-center rounded-full bg-elevated font-bold text-primary shrink-0">
                      {displayName(friend).charAt(0).toUpperCase()}
                    </span>
                    <div className="min-w-0">
                      <h3 className="truncate font-bold text-foreground">{displayName(friend)}</h3>
                      <p className="truncate text-sm text-muted-foreground">@{friend.username || "user"}</p>
                    </div>
                  </div>
                  <div className="max-w-[48%] shrink-0 text-right">
                    <p className={`text-sm font-bold ${net > 0 ? "text-success" : net < 0 ? "text-warning" : "text-muted-foreground"}`}>
                      {net > 0 ? `You are owed ${money(net)}` : net < 0 ? `You owe ${money(Math.abs(net))}` : "Settled"}
                    </p>
                    <ChevronRight className="ml-auto mt-1 size-4 text-muted-foreground" />
                  </div>
                </button>
              ))
            )}
          </div>
        </section>
      )}
      <FilterSheet open={filtersOpen} onOpenChange={setFiltersOpen} title="Split filters" onClear={clearFilters}>
        <FilterField label="Balance" value={filters.balance} onChange={(balance) => setFilters((current) => ({ ...current, balance }))} options={[{ value: "all", label: "All" }, { value: "owe", label: "You owe" }, { value: "owed", label: "You are owed" }, { value: "settled", label: "Settled" }]} />
        <FilterField label="Sort" value={filters.sort} onChange={(sort) => setFilters((current) => ({ ...current, sort }))} options={[{ value: "highest", label: "Highest balance first" }, { value: "lowest", label: "Lowest balance first" }, { value: "az", label: "A to Z" }, { value: "recent", label: "Recently active" }]} />
      </FilterSheet>
    </main>
  );
};

const GroupSummaryCard = ({ group, expenses, currentUserId, openModal }: { group: GroupRow; expenses: ExpenseRow[]; currentUserId: string; openModal: (type: ModalType, item?: string) => void }) => {
  const balances = computeGroupBalances(expenses, [], group, currentUserId);
  const groupExpenses = expenses.filter((expense) => expense.group_id === group.id);
  const mine = balances.filter((balance) => balance.toUserId === currentUserId);
  const owed = mine.reduce((sum, balance) => sum + balance.amount, 0);
  return (
    <section className="rounded-[1.25rem] bg-card p-5 shadow-panel">
      <SectionHeader title={`${group.name} summary`} action="Settle up" onAction={() => openModal("settle-up", group.id)} />
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl bg-elevated p-4 shadow-soft"><p className="text-xs text-muted-foreground">Balance</p><p className="mt-1 font-bold text-success">You get {money(owed)}</p></div>
        <div className="rounded-2xl bg-elevated p-4 shadow-soft"><p className="text-xs text-muted-foreground">Latest</p><p className="mt-1 font-bold text-foreground">{groupExpenses[0]?.category || "No expenses"}</p></div>
      </div>
      <div className="mt-4 space-y-2 rounded-2xl bg-elevated p-4 shadow-soft">
        {balances.length === 0 ? <p className="text-sm text-muted-foreground">All settled.</p> : balances.slice(0, 3).map((balance) => (
          <div key={`${balance.fromUserId}-${balance.toUserId}`} className="flex items-center justify-between text-sm"><span className="font-semibold text-foreground">{balance.fromName} to {balance.toName}</span><span className="font-bold text-success">{money(balance.amount)}</span></div>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button onClick={() => openModal("group-expense", group.id)} className="h-11 flex-1 shadow-primary-action"><Plus />Add group expense</Button>
        <Button onClick={() => openModal("invite-members", group.id)} variant="quiet" className="h-11"><LinkIcon />Invite</Button>
        <Button onClick={() => openModal("settle-up", group.id)} variant="quiet" className="h-11"><ArrowRight />Settle</Button>
      </div>
    </section>
  );
};

type HistoryItem = { id: string; created_at: string | null; kind: "expense" | "settlement"; title: string; detail: string; amount: number };
type FriendActivityStatus = "pending" | "partial" | "paid";
type FriendActivityItem = HistoryItem & { impact: number; remainingImpact: number; status: FriendActivityStatus; paidById: string; icon: typeof CircleDollarSign };
type GroupActivityItem = { kind: "expense"; expense: ExpenseRow; created_at: string | null; amount: number } | { kind: "settlement"; settlement: SplitSettlementRow; created_at: string | null; amount: number };
type SettlementPayload = { from_user_id: string; to_user_id: string; amount: number; group_id?: string | null; note?: string | null; created_at?: string; settlementId?: string };
const isSettlementParticipant = (settlement: SplitSettlementRow, userId: string) => settlement.from_user_id === userId || settlement.to_user_id === userId;

const BalanceLabel = ({ amount }: { amount: number }) => (
  <p className={`text-sm font-bold ${amount > 0 ? "text-success" : amount < 0 ? "text-warning" : "text-muted-foreground"}`}>
    {amount > 0 ? `You are owed ${money(amount)}` : amount < 0 ? `You owe ${money(Math.abs(amount))}` : "Settled"}
  </p>
);

const DetailHeader = ({ title, subtitle, balance, onBack }: { title: string; subtitle: string; balance: number; onBack: () => void }) => (
  <section className="rounded-[1.25rem] bg-card p-4 shadow-panel">
    <button onClick={onBack} className="mb-4 inline-flex items-center gap-2 text-sm font-bold text-primary"><ArrowLeft className="size-4" />Back to Split</button>
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        <h2 className="truncate text-2xl font-bold tracking-tight text-foreground">{title}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>
      </div>
      <div className="shrink-0 text-right"><BalanceLabel amount={balance} /></div>
    </div>
  </section>
);

const getFriendActivityIcon = (item: { kind: "expense" | "settlement"; title: string }) => {
  if (item.kind === "settlement") return Check;
  const title = item.title.toLowerCase();
  if (title.includes("taxi") || title.includes("cab") || title.includes("ride")) return Car;
  if (title.includes("coffee") || title.includes("tea")) return Coffee;
  if (title.includes("dinner") || title.includes("lunch") || title.includes("food")) return UtensilsCrossed;
  return CircleDollarSign;
};

const FriendDetailView = ({ friend, data, currentUserId, theme, unreadCount, onThemeToggle, openModal, onBack, refresh }: { friend: FriendProfile; data: AppData; currentUserId: string; theme: Theme; unreadCount: number; onThemeToggle: () => void; openModal: (type: ModalType, item?: string) => void; onBack: () => void; refresh: () => Promise<void> }) => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [actionItem, setActionItem] = useState<FriendActivityItem | null>(null);
  const [quickSettleItem, setQuickSettleItem] = useState<FriendActivityItem | null>(null);
  const [quickSettling, setQuickSettling] = useState(false);
  const defaultFilters = { type: "all", status: "all", date: "month", dateStart: "", dateEnd: "", sort: "newest", paidBy: "anyone" };
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [filters, setFilters] = useState(defaultFilters);

  useEffect(() => {
    if (!filtersOpen) return;
    return registerBackHandler(() => {
      if (filtersOpen) {
        setFiltersOpen(false);
        return true;
      }
      return false;
    });
  }, [filtersOpen]);
  const balances = buildDebtBalances(data.expenses, data.settlements, { currentUserId, friendId: friend.user_id, groupId: null });
  const owedToMe = balances.filter((balance) => balance.toUserId === currentUserId).reduce((sum, balance) => sum + balance.amount, 0);
  const iOwe = balances.filter((balance) => balance.fromUserId === currentUserId).reduce((sum, balance) => sum + balance.amount, 0);
  const net = owedToMe - iOwe;
  const expenses = data.expenses.filter((expense) => !expense.group_id && (expense.paid_by === friend.user_id || expense.paid_by === currentUserId) && expense.expense_splits?.some((split) => split.user_id === friend.user_id || split.user_id === currentUserId));
  const settlements = data.settlements.filter((settlement) => !settlement.group_id && [settlement.from_user_id, settlement.to_user_id].includes(friend.user_id) && [settlement.from_user_id, settlement.to_user_id].includes(currentUserId));
  const activity: FriendActivityItem[] = [
    ...expenses.map((expense) => {
      const friendShare = expense.expense_splits?.find((split) => split.user_id === friend.user_id)?.amount_owed || 0;
      const myShare = expense.expense_splits?.find((split) => split.user_id === currentUserId)?.amount_owed || 0;
      const impact = expense.paid_by === currentUserId ? Number(friendShare) : -Number(myShare);
      const targetSplit = expense.paid_by === currentUserId
        ? expense.expense_splits?.find((split) => split.user_id === friend.user_id)
        : expense.expense_splits?.find((split) => split.user_id === currentUserId);
      const paidAmount = Number(targetSplit?.amount_paid || (targetSplit?.has_paid ? targetSplit.amount_owed : 0) || 0);
      const remaining = Math.max(Number(targetSplit?.amount_owed || 0) - paidAmount, 0);
      const remainingImpact = impact < 0 ? -remaining : remaining;
      const status: FriendActivityStatus = remaining <= 0.009 ? "paid" : paidAmount > 0 ? "partial" : "pending";
      const item = {
        id: expense.id,
        created_at: getExpenseTimelineCreatedAt(expense),
        kind: "expense" as const,
        title: expense.category || "Expense",
        detail: `${expense.paid_by === currentUserId ? "You" : displayName(friend)} paid ${money(expense.amount)}${expense.split_type ? ` • ${expense.split_type} split` : ""}`,
        amount: expense.amount,
        impact,
        remainingImpact: Number(remainingImpact.toFixed(2)),
        status,
        paidById: expense.paid_by,
      };
      return { ...item, icon: getFriendActivityIcon(item) };
    }),
    ...settlements.map((settlement) => {
      const item = {
        id: settlement.id,
        created_at: settlement.created_at,
        kind: "settlement" as const,
        title: "Settlement",
        detail: `${settlement.from_user_id === currentUserId ? "You" : displayName(friend)} paid ${settlement.to_user_id === currentUserId ? "you" : displayName(friend)} ${money(settlement.amount)}${settlement.note ? ` • ${settlement.note}` : ""}`,
        amount: settlement.amount,
        impact: settlement.from_user_id === currentUserId ? Number(settlement.amount) : -Number(settlement.amount),
        remainingImpact: 0,
        status: "paid" as const,
        paidById: settlement.from_user_id,
      };
      return { ...item, icon: getFriendActivityIcon(item) };
    }),
  ];
  const activeFilterCount = Object.entries(filters).filter(([key, value]) => value !== defaultFilters[key as keyof typeof defaultFilters]).length;
  const clearFilters = () => setFilters(defaultFilters);
  const filteredActivity = sortTimelineByCreatedAt(
    activity.filter((item) => {
      if (filters.type !== "all" && item.kind !== (filters.type === "expenses" ? "expense" : "settlement")) return false;
      if (filters.status !== "all" && item.status !== filters.status) return false;
      if (filters.paidBy === "me" && item.paidById !== currentUserId) return false;
      if (filters.paidBy === "friend" && item.paidById !== friend.user_id) return false;
      return filterByDate(item.created_at, filters.date as DateFilter, filters.dateStart, filters.dateEnd);
    }),
    (item) => item.created_at,
    filters.sort === "oldest" ? "oldest" : "newest",
  );
  const filteredNet = filteredActivity.reduce((sum, item) => sum + item.impact, 0);
  const filteredBalanceText = filteredNet > 0 ? `You are owed ${money(filteredNet)}` : filteredNet < 0 ? `You owe ${money(Math.abs(filteredNet))}` : "Settled";
  const filteredBalanceClass = filteredNet > 0 ? "text-success" : filteredNet < 0 ? "text-warning" : "text-muted-foreground";
  const openActivity = (item: FriendActivityItem) => {
    navigate(item.kind === "settlement" ? `/split/settlement/${item.id}` : `/split/expense/${item.id}`);
  };
  const closeActions = () => setActionItem(null);
  const openActionMenu = (event: React.MouseEvent, item: FriendActivityItem) => {
    event.stopPropagation();
    setActionItem(item);
  };
  const handleActivityKeyDown = (event: React.KeyboardEvent, item: FriendActivityItem) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    openActivity(item);
  };
  const selectedExpense = actionItem?.kind === "expense" ? data.expenses.find((expense) => expense.id === actionItem.id) : undefined;
  const selectedSettlement = actionItem?.kind === "settlement" ? data.settlements.find((settlement) => settlement.id === actionItem.id) : undefined;
  const selectedExpenseRemaining = actionItem?.kind === "expense" ? Math.abs(actionItem.remainingImpact) : 0;
  const runAction = (action: () => void) => {
    closeActions();
    action();
  };
  const confirmQuickSettle = async (proofFile?: File | null) => {
    if (!quickSettleItem || quickSettling) return;
    const amount = Number(Math.abs(quickSettleItem.remainingImpact).toFixed(2));
    if (amount <= 0) return;
    const expense = data.expenses.find((item) => item.id === quickSettleItem.id);
    const split = expense?.paid_by === currentUserId
      ? expense.expense_splits?.find((item) => item.user_id === friend.user_id)
      : expense?.expense_splits?.find((item) => item.user_id === currentUserId);
    if (!expense || !split) {
      toast({ title: "Could not settle expense", description: "No unpaid split was found for this activity.", variant: "destructive" });
      return;
    }
    let proofPath: string | null = null;
    let proofUploaded = false;
    setQuickSettling(true);
    try {
      if (proofFile) {
        proofPath = await uploadPaymentProof(currentUserId, expense.id, proofFile);
        proofUploaded = true;
      }
      const fromUserId = quickSettleItem.impact > 0 ? friend.user_id : currentUserId;
      const toUserId = quickSettleItem.impact > 0 ? currentUserId : friend.user_id;
      const { data: settlementId, error } = await supabase.rpc("record_split_settlement" as never, {
        p_from_user_id: fromUserId,
        p_to_user_id: toUserId,
        p_amount: amount,
        p_group_id: null,
        p_expense_id: expense.id,
        p_note: `Settled ${quickSettleItem.title}`,
      } as never);
      if (error) {
        await removeUploadedPaymentProof(proofPath);
        proofPath = null;
        throw error;
      }
      if (proofPath) {
        try {
          await attachPaymentProofToSettlement(settlementId, proofPath);
        } catch (proofError) {
          await removeUploadedPaymentProof(proofPath);
          proofPath = null;
          toast({ title: "Proof was not saved", description: getPaymentProofErrorMessage(proofError), variant: "destructive" });
        }
      }
    } catch (error) {
      if (proofPath) await removeUploadedPaymentProof(proofPath);
      const isProofError = proofFile && !proofUploaded;
      toast({ title: isProofError ? "Proof upload failed" : "Settlement failed", description: isProofError ? getPaymentProofErrorMessage(error) : getFriendlyErrorMessage(error, "settlement"), variant: "destructive" });
      throw error;
    } finally {
      setQuickSettling(false);
    }
    notifySharedAction({
      type: "split_expense_paid",
      recipients: [friend.user_id, currentUserId],
      title: "Split payment recorded",
      message: `{actor} recorded ${money(amount)} paid for ${quickSettleItem.title}.`,
      entity_type: "expense",
      entity_id: expense.id,
      amount,
      expense_name: quickSettleItem.title,
    });
    toast({ title: "Expense marked settled", description: `${money(amount)} was settled for ${quickSettleItem.title}.` });
    setQuickSettleItem(null);
    await refresh();
  };

  return (
    <>
      <main className="space-y-5 pt-4">
        <header className="flex items-center justify-between">
          <button onClick={onBack} className="inline-flex items-center gap-1.5 text-sm font-bold text-primary"><ArrowLeft className="size-4" />Back to Split</button>
          <div className="flex items-center gap-2">
            <BellButton count={unreadCount} onClick={() => openModal("notifications")} size="sm" />
            <button onClick={onThemeToggle} className="grid size-9 place-items-center rounded-full bg-card text-foreground shadow-soft" aria-label="Toggle theme">
              {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </button>
          </div>
        </header>

        <section className="flex items-center gap-4">
          <div className="grid size-14 shrink-0 place-items-center rounded-full bg-primary text-xl font-bold text-primary-foreground shadow-primary-action">
            {displayName(friend).charAt(0).toUpperCase()}
          </div>
          <div className="min-w-0">
            <h2 className="truncate text-xl font-bold tracking-tight text-foreground">{displayName(friend)}</h2>
            <p className="text-sm font-medium text-muted-foreground">@{friend.username || "user"}</p>
            <p className={`mt-1 text-sm font-bold ${filteredBalanceClass}`}>{filteredBalanceText}</p>
          </div>
        </section>

        <section className="grid grid-cols-2 gap-3">
          <Button onClick={() => openModal("add-expense", friend.user_id)} className="h-11 rounded-2xl shadow-primary-action"><Plus />Add Expense</Button>
          <Button onClick={() => filteredNet !== 0 && openModal("settle-up", friend.user_id)} disabled={filteredNet === 0} variant="outline" className="h-11 rounded-2xl border-primary bg-transparent text-primary hover:bg-primary/10 hover:text-primary">
            <Check />{filteredNet === 0 ? "Settled" : `Settle ${money(Math.abs(filteredNet))}`}
          </Button>
        </section>

        <section>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-bold text-foreground">Activity</h2>
            <FilterTrigger count={activeFilterCount} onClick={() => setFiltersOpen(true)} />
          </div>
          <div className="overflow-hidden rounded-2xl bg-card shadow-soft">
            {activity.length === 0 ? (
              <div className="grid min-h-44 place-items-center px-4 py-8 text-center">
                <div>
                  <p className="font-bold text-foreground">No activity yet</p>
                  <p className="mt-1 text-sm text-muted-foreground">Add your first expense</p>
                  <Button onClick={() => openModal("add-expense", friend.user_id)} className="mt-4 h-10 rounded-2xl shadow-primary-action"><Plus />Add Expense</Button>
                </div>
              </div>
            ) : (
              <div className="relative">
                <span className="absolute left-9 top-8 bottom-8 w-px bg-border/70" aria-hidden="true" />
                {filteredActivity.length === 0 ? (
                  <div className="p-4"><FilterEmptyState onClear={clearFilters} isDefault={activeFilterCount === 0} onViewAll={() => setFilters((current) => ({ ...current, date: "all" }))} /></div>
                ) : filteredActivity.map((item, index) => {
                  const Icon = item.icon;
                  const isPositiveDisplay = item.kind === "settlement" ? item.paidById !== currentUserId : item.impact > 0;
                  const impactClass = isPositiveDisplay ? "text-success" : (item.impact < 0 || item.kind === "settlement") ? "text-foreground" : "text-muted-foreground";
                  const statusLabel = item.status === "paid" ? "Paid" : item.status === "partial" ? "Partial" : "Pending";
                  const statusClass = item.status === "paid" ? "bg-success/15 text-success" : item.status === "partial" ? "bg-primary/10 text-primary" : "bg-warning/15 text-warning";
                  const iconBgClass = item.kind === "settlement" ? "bg-success/15" : !isPositiveDisplay ? "bg-warning/15" : "bg-primary/10";
                  const iconTextClass = item.kind === "settlement" ? "text-success" : !isPositiveDisplay ? "text-warning" : "text-primary";
                  return (
                    <div
                      key={`${item.kind}-${item.id}`}
                      role="button"
                      tabIndex={0}
                      aria-label="Open activity details"
                      onClick={() => openActivity(item)}
                      onKeyDown={(event) => handleActivityKeyDown(event, item)}
                      className={`relative flex w-full cursor-pointer items-center gap-3 px-4 py-4 text-left transition-colors hover:bg-elevated/70 active:bg-elevated ${index < activity.length - 1 ? "border-b border-border/60" : ""}`}
                    >
                      <span className={`relative z-10 grid size-10 shrink-0 place-items-center rounded-full bg-card ${iconTextClass}`}>
                        <span className={`absolute inset-0 rounded-full ${iconBgClass}`} />
                        <Icon className="relative size-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <h3 className="truncate text-sm font-bold text-foreground">{item.title}</h3>
                        <p className="mt-0.5 truncate text-xs font-medium text-muted-foreground">{item.detail}</p>
                        <p className="mt-1 text-xs font-medium text-muted-foreground">{dateLabel(item.created_at)}</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <div className="text-right">
                          <p className={`text-sm font-bold ${impactClass}`}>{isPositiveDisplay ? "+" : ""}{money(Math.abs(item.impact))}</p>
                          {item.kind === "expense" ? (
                            <div className="mt-1 flex flex-col items-end gap-1">
                              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${statusClass}`}>{statusLabel}</span>
                              {item.status === "partial" ? <span className="text-[10px] font-semibold text-muted-foreground">{money(Math.abs(item.remainingImpact))} pending</span> : null}
                            </div>
                          ) : null}
                        </div>
                        <button
                          type="button"
                          aria-label="Open activity actions"
                          onClick={(event) => openActionMenu(event, item)}
                          onKeyDown={(event) => event.stopPropagation()}
                          className="grid size-8 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-primary/10 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <MoreVertical className="pointer-events-none size-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        <button onClick={() => openModal("remove-friend", friend.user_id)} className="flex w-full items-center gap-3 rounded-2xl bg-card p-4 text-left shadow-soft">
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-destructive/10 text-destructive"><AlertTriangle className="size-4" /></span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-bold text-destructive">Remove Friend</span>
            <span className="mt-0.5 block text-xs font-medium text-muted-foreground">This will not delete any existing expenses.</span>
          </span>
          <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
        </button>
      </main>

      <FilterSheet open={filtersOpen} onOpenChange={setFiltersOpen} title="Activity filters" onClear={clearFilters}>
        <FilterField label="Type" value={filters.type} onChange={(type) => setFilters((current) => ({ ...current, type }))} options={[{ value: "all", label: "All" }, { value: "expenses", label: "Expenses" }, { value: "settlements", label: "Settlements" }]} />
        <FilterField label="Status" value={filters.status} onChange={(status) => setFilters((current) => ({ ...current, status }))} options={[{ value: "all", label: "All" }, { value: "pending", label: "Pending" }, { value: "partial", label: "Partial" }, { value: "paid", label: "Paid / Settled" }]} />
        <DateFilterControls value={filters.date} start={filters.dateStart} end={filters.dateEnd} onDateChange={(date) => setFilters((current) => ({ ...current, date }))} onStartChange={(dateStart) => setFilters((current) => ({ ...current, dateStart }))} onEndChange={(dateEnd) => setFilters((current) => ({ ...current, dateEnd }))} />
        <FilterField label="Sort" value={filters.sort} onChange={(sort) => setFilters((current) => ({ ...current, sort }))} options={[{ value: "newest", label: "Newest first" }, { value: "oldest", label: "Oldest first" }, { value: "amount-desc", label: "Amount high to low" }, { value: "amount-asc", label: "Amount low to high" }]} />
        <FilterField label="Paid by" value={filters.paidBy} onChange={(paidBy) => setFilters((current) => ({ ...current, paidBy }))} options={[{ value: "anyone", label: "Anyone" }, { value: "me", label: "Me" }, { value: "friend", label: displayName(friend) }]} />
      </FilterSheet>

      <Drawer open={Boolean(actionItem)} onOpenChange={(open) => !open && closeActions()}>
        <DrawerContent className="mx-auto max-h-[calc(100svh_-_env(safe-area-inset-top)_-_0.75rem)] max-h-[calc(100dvh_-_env(safe-area-inset-top)_-_0.75rem)] max-w-3xl overflow-y-auto overscroll-contain rounded-t-3xl border-border bg-card px-4 pb-[calc(env(safe-area-inset-bottom)+1rem)]">
          <DrawerHeader className="px-0 pb-2 text-left">
            <DrawerTitle>{actionItem?.kind === "settlement" ? "Settlement actions" : "Expense actions"}</DrawerTitle>
            <DrawerDescription>{actionItem?.title || "Activity"}</DrawerDescription>
          </DrawerHeader>
          <div className="overflow-hidden rounded-2xl bg-elevated/70">
            <button type="button" className="flex w-full items-center justify-between border-b border-border/60 px-4 py-3 text-left text-sm font-bold text-foreground hover:bg-background/70" onClick={() => actionItem && runAction(() => openActivity(actionItem))}>
              View details
              <ArrowRight className="size-4 text-muted-foreground" />
            </button>
            {actionItem?.kind === "expense" && selectedExpense ? (
              <>
                <button type="button" className="flex w-full items-center justify-between border-b border-border/60 px-4 py-3 text-left text-sm font-bold text-foreground hover:bg-background/70" onClick={() => runAction(() => openModal("edit-expense", selectedExpense.id))}>
                  Edit expense
                  <Pencil className="size-4 text-muted-foreground" />
                </button>
                {selectedExpenseRemaining > 0.009 ? (
                  <button type="button" className="flex w-full items-center justify-between border-b border-border/60 px-4 py-3 text-left text-sm font-bold text-foreground hover:bg-background/70" onClick={() => runAction(() => setQuickSettleItem(actionItem))}>
                    {actionItem.status === "partial" ? `Settle remaining ${money(selectedExpenseRemaining)}` : "Mark this expense as settled"}
                    <Check className="size-4 text-muted-foreground" />
                  </button>
                ) : actionItem?.kind === "expense" ? (
                  <div className="flex w-full items-center justify-between border-b border-border/60 px-4 py-3 text-sm font-bold text-muted-foreground">
                    Already settled
                    <Check className="size-4" />
                  </div>
                ) : null}
                <button type="button" className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-bold text-destructive hover:bg-destructive/10" onClick={() => runAction(() => openModal("delete-expense", selectedExpense.id))}>
                  Delete expense
                  <Trash2 className="size-4" />
                </button>
              </>
            ) : null}
          </div>
        </DrawerContent>
      </Drawer>

      <PaymentProofPrompt
        open={Boolean(quickSettleItem)}
        description={quickSettleItem ? `${money(Math.abs(quickSettleItem.remainingImpact))} for ${quickSettleItem.title}` : ""}
        submitting={quickSettling}
        onCancel={() => setQuickSettleItem(null)}
        onContinue={confirmQuickSettle}
      />
    </>
  );
};

const DetailRow = ({ label, value }: { label: string; value: React.ReactNode }) => (
  <div className="flex items-start justify-between gap-4 border-b border-border/60 py-3 last:border-b-0">
    <span className="text-sm font-medium text-muted-foreground">{label}</span>
    <span className="max-w-[62%] text-right text-sm font-bold text-foreground">{value}</span>
  </div>
);

const PaymentProofPrompt = ({
  open,
  title = "Upload payment proof?",
  description = "",
  submitting = false,
  onCancel,
  onContinue,
}: {
  open: boolean;
  title?: string;
  description?: string;
  submitting?: boolean;
  onCancel: () => void;
  onContinue: (file: File | null) => Promise<void>;
}) => {
  const { toast } = useToast();
  const [mode, setMode] = useState<"choice" | "upload">("choice");
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [internalSubmitting, setInternalSubmitting] = useState(false);
  const busy = submitting || internalSubmitting;

  useEffect(() => {
    if (!open) {
      setMode("choice");
      setProofFile(null);
      setInternalSubmitting(false);
    }
  }, [open]);

  const runContinue = async (file: File | null) => {
    if (busy) return;
    setInternalSubmitting(true);
    try {
      await onContinue(file);
    } catch {
      setInternalSubmitting(false);
    }
  };

  const selectProof = (file?: File) => {
    if (!file) {
      setProofFile(null);
      return;
    }
    if (!PAYMENT_PROOF_MIME_TYPES.has(file.type)) {
      toast({ title: "Invalid proof file", description: "Please upload a JPEG, PNG, or WebP image.", variant: "destructive" });
      setProofFile(null);
      return;
    }
    if (file.size > MAX_PAYMENT_PROOF_SOURCE_SIZE) {
      toast({ title: "Proof image too large", description: "Please choose an image under 10 MB.", variant: "destructive" });
      setProofFile(null);
      return;
    }
    setProofFile(file);
  };

  const continueWithoutProof = async () => {
    if (mode === "upload" && !window.confirm("Continue without payment proof?")) return;
    await runContinue(null);
  };

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => !nextOpen && !busy && onCancel()}>
      <DialogContent className="w-[calc(100vw-1.5rem)] max-w-[22rem] rounded-[1.25rem] border-border bg-card px-5 pb-5 pt-5 shadow-panel sm:px-6 sm:pb-6">
        <DialogHeader className="mx-auto max-w-[17rem] space-y-1.5 text-center">
          <DialogTitle className="text-lg leading-6 text-foreground">{mode === "upload" ? "Select proof" : title}</DialogTitle>
          {description ? <DialogDescription className="text-sm leading-5">{description}</DialogDescription> : null}
        </DialogHeader>
        {mode === "choice" ? (
          <div className="space-y-2.5 pt-3">
            <Button type="button" className="h-11 w-full rounded-2xl shadow-primary-action" onClick={() => setMode("upload")} disabled={busy}>
              <Upload className="size-4" />Yes, upload proof
            </Button>
            <Button type="button" variant="outline" className="h-11 w-full rounded-2xl" onClick={continueWithoutProof} disabled={busy}>
              {busy ? "Saving..." : "Continue without proof"}
            </Button>
            <Button type="button" variant="quiet" className="h-11 w-full rounded-2xl" onClick={onCancel} disabled={busy}>Cancel</Button>
          </div>
        ) : (
          <div className="space-y-2.5 pt-3">
            <label className="flex min-h-[92px] flex-col items-center justify-center rounded-2xl border border-dashed border-primary/40 bg-primary/5 px-4 py-4 text-center text-sm font-bold text-primary">
              <Upload className="mb-2 size-5 shrink-0" />
              <span className="block max-w-full truncate leading-5">{proofFile ? proofFile.name : "Choose image"}</span>
              <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(event) => selectProof(event.target.files?.[0])} disabled={busy} />
            </label>
            <div className="flex gap-2.5 pt-0.5">
              <Button type="button" variant="quiet" className="h-11 flex-1 rounded-2xl" onClick={() => setMode("choice")} disabled={busy}>Back</Button>
              <Button type="button" className="h-11 flex-1 rounded-2xl" onClick={() => runContinue(proofFile)} disabled={!proofFile || busy}>{busy ? "Uploading..." : "Continue"}</Button>
            </div>
            <Button type="button" variant="outline" className="h-11 w-full rounded-2xl" onClick={continueWithoutProof} disabled={busy}>Continue without proof</Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};

const PaymentProofLink = ({ path }: { path?: string | null }) => {
  const { toast } = useToast();
  const [opening, setOpening] = useState(false);
  const openProof = async (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    if (!path) return;
    if (opening) return;
    setOpening(true);
    const { data: signedProof, error: signedProofError } = await supabase.storage.from("payment-proofs").createSignedUrl(path, 60 * 5);
    setOpening(false);
    const signedUrl = signedProof?.signedUrl;
    if (signedProofError || !signedUrl) {
      toast({ title: "Could not open proof", description: getPaymentProofErrorMessage(signedProofError), variant: "destructive" });
      return;
    }
    window.open(signedUrl, "_blank", "noopener,noreferrer");
  };
  if (!path) return null;
  return (
    <button type="button" onClick={openProof} className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-1 text-[11px] font-bold text-primary hover:bg-primary/15">
      <Upload className="size-3" />{opening ? "Opening..." : "View proof"}
    </button>
  );
};

const PaymentProofDisplay = ({ path, deletedAt }: { path?: string | null; deletedAt?: string | null }) => {
  if (path) return <PaymentProofLink path={path} />;
  if (!deletedAt) return null;
  return (
    <span className="block max-w-[12rem] text-xs font-medium leading-5 text-muted-foreground">
      Payment proof was deleted because it was older than 90 days.
    </span>
  );
};

const ExpenseDetailView = ({ expense, settlements, categories, currentUserId, openModal, onBack, refresh }: { expense: ExpenseRow; settlements: SplitSettlementRow[]; categories: ExpenseCategoryRow[]; currentUserId: string; openModal: (type: ModalType, item?: string) => void; onBack: () => void; refresh: () => Promise<void> }) => {
  const { toast } = useToast();
  const [settling, setSettling] = useState(false);
  const [proofPromptOpen, setProofPromptOpen] = useState(false);
  const isPayer = expense.paid_by === currentUserId;
  const mySplit = expense.expense_splits?.find((split) => split.user_id === currentUserId);
  const expenseSettlements = settlements.filter((settlement) => settlement.expense_id === expense.id && isSettlementParticipant(settlement, currentUserId));
  const paidBy = isPayer ? "You" : displayName(expense.payer_profile || expense.profiles);
  const totalOwed = expense.expense_splits?.reduce((sum, split) => sum + Number(split.amount_owed || 0), 0) || 0;
  const totalPaid = expense.expense_splits?.reduce((sum, split) => sum + Number(split.amount_paid || (split.has_paid ? split.amount_owed : 0) || 0), 0) || 0;
  const remainingUnpaid = Math.max(totalOwed - totalPaid, 0);
  const expenseStatus = remainingUnpaid <= 0 ? "Paid" : totalPaid > 0 ? "Partial" : "Pending";
  const myRemaining = mySplit ? Math.max(Number(mySplit.amount_owed || 0) - Number(mySplit.amount_paid || (mySplit.has_paid ? mySplit.amount_owed : 0) || 0), 0) : 0;
  const balanceImpact = isPayer
    ? totalOwed
    : -Number(mySplit?.amount_owed || 0);
  const participants = [
    { id: expense.paid_by, name: paidBy, amount: expense.amount, role: "Paid" },
    ...(expense.expense_splits || [])
      .filter((split) => Number(split.amount_owed || 0) > 0)
      .map((split) => ({
        id: split.user_id,
        name: split.user_id === currentUserId ? "You" : displayName(split.profiles),
        amount: Number(split.amount_owed || 0),
        role: Number(split.amount_paid || (split.has_paid ? split.amount_owed : 0) || 0) >= Number(split.amount_owed || 0) ? "Settled share" : "Share",
      })),
  ];
  const settleMyShare = async (proofFile?: File | null) => {
    if (!mySplit || myRemaining <= 0 || settling) return;
    let proofPath: string | null = null;
    let proofUploaded = false;
    setSettling(true);
    try {
      if (proofFile) {
        proofPath = await uploadPaymentProof(currentUserId, expense.id, proofFile);
        proofUploaded = true;
      }
      const { data: settlementId, error } = await supabase.rpc("record_split_settlement" as never, {
        p_from_user_id: currentUserId,
        p_to_user_id: expense.paid_by,
        p_amount: myRemaining,
        p_group_id: expense.group_id,
        p_expense_id: expense.id,
        p_note: `Settled ${expense.category || "expense"}`,
      } as never);
      if (error) {
        await removeUploadedPaymentProof(proofPath);
        proofPath = null;
        throw error;
      }
      if (proofPath) {
        try {
          await attachPaymentProofToSettlement(settlementId, proofPath);
        } catch (proofError) {
          await removeUploadedPaymentProof(proofPath);
          proofPath = null;
          toast({ title: "Proof was not saved", description: getPaymentProofErrorMessage(proofError), variant: "destructive" });
        }
      }
    } catch (error) {
      if (proofPath) await removeUploadedPaymentProof(proofPath);
      const isProofError = proofFile && !proofUploaded;
      toast({ title: isProofError ? "Proof upload failed" : "Settlement failed", description: isProofError ? getPaymentProofErrorMessage(error) : getFriendlyErrorMessage(error, "settlement"), variant: "destructive" });
      throw error;
    } finally {
      setSettling(false);
    }
    notifySharedAction({
      type: expense.group_id ? "group_expense_paid" : "split_expense_paid",
      recipients: [expense.paid_by],
      title: expense.group_id ? "Group payment recorded" : "Split payment recorded",
      message: `{actor} recorded ${money(myRemaining)} paid for ${expense.category || "expense"}.`,
      entity_type: "expense",
      entity_id: expense.id,
      amount: myRemaining,
      expense_name: expense.category || "Expense",
    });
    toast({ title: "Expense settled", description: "Your share and balances were updated." });
    setProofPromptOpen(false);
    await refresh();
  };

  return (
    <>
      <main className="space-y-5 pt-4">
        <button onClick={onBack} className="inline-flex items-center gap-1.5 text-sm font-bold text-primary"><ArrowLeft className="size-4" />Back to Split</button>
        <section className="rounded-2xl bg-card p-4 shadow-soft">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase text-muted-foreground">Expense Detail</p>
              <h1 className="mt-1 truncate text-2xl font-bold text-foreground">{expense.category || "Expense"}</h1>
              {expense.note ? <p className="mt-1 text-sm text-muted-foreground">{expense.note}</p> : null}
            </div>
            <p className="shrink-0 text-xl font-bold text-foreground">{money(expense.amount)}</p>
          </div>
        </section>

        <section className="rounded-2xl bg-card px-4 shadow-soft">
          <DetailRow label="Description" value={expense.note || expense.category || "Expense"} />
          <DetailRow label="Category" value={categoryLabel(expense, categories)} />
          <DetailRow label="Amount" value={money(expense.amount)} />
          <DetailRow label="Paid by" value={paidBy} />
          <DetailRow label="Split type" value={expense.split_type || "none"} />
          <DetailRow label="Date" value={dateLabel(expense.created_at)} />
          <DetailRow label="Status" value={<StatusPill status={expenseStatus} />} />
          <DetailRow label="Remaining unpaid" value={money(remainingUnpaid)} />
          <DetailRow label="Balance impact" value={<span className={balanceImpact > 0 ? "text-success" : balanceImpact < 0 ? "text-destructive" : "text-muted-foreground"}>{balanceImpact > 0 ? "+" : balanceImpact < 0 ? "-" : ""}{money(Math.abs(balanceImpact))}</span>} />
        </section>

        <section>
          <h2 className="mb-2 text-sm font-bold text-foreground">Participants</h2>
          <div className="overflow-hidden rounded-2xl bg-card shadow-soft">
            {participants.map((participant, index) => (
              <div key={`${participant.id}-${participant.role}-${index}`} className={`flex items-center justify-between gap-3 px-4 py-3 ${index < participants.length - 1 ? "border-b border-border/60" : ""}`}>
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-foreground">{participant.name}</p>
                  <p className="text-xs font-medium text-muted-foreground">{participant.role}</p>
                </div>
                <p className="text-sm font-bold text-foreground">{money(participant.amount)}</p>
              </div>
            ))}
          </div>
        </section>

        <section>
          <h2 className="mb-2 text-sm font-bold text-foreground">Settlement history</h2>
          <div className="overflow-hidden rounded-2xl bg-card shadow-soft">
            {expenseSettlements.length === 0 ? (
              <div className="px-4 py-5 text-sm font-medium text-muted-foreground">No settlements recorded for this expense.</div>
            ) : expenseSettlements.map((settlement, index) => (
              <div key={settlement.id} className={`flex items-center justify-between gap-3 px-4 py-3 ${index < expenseSettlements.length - 1 ? "border-b border-border/60" : ""}`}>
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-foreground">{settlement.from_user_id === currentUserId ? "You" : displayName(settlement.from_profile)} paid {settlement.to_user_id === currentUserId ? "you" : displayName(settlement.to_profile)}</p>
                  <p className="text-xs font-medium text-muted-foreground">{dateLabel(settlement.created_at)}{settlement.note ? ` - ${settlement.note}` : ""}</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-sm font-bold text-success">{money(settlement.amount)}</p>
                  <div className="mt-1"><PaymentProofDisplay path={settlement.payment_proof_path} deletedAt={settlement.payment_proof_deleted_at} /></div>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="grid grid-cols-2 gap-3">
          {myRemaining > 0 ? <Button onClick={() => setProofPromptOpen(true)} className="col-span-2 h-11 rounded-2xl shadow-primary-action" disabled={settling}><Check />{settling ? "Saving..." : `Settle this expense (${money(myRemaining)})`}</Button> : null}
          <Button onClick={() => openModal("edit-expense", expense.id)} className="h-11 rounded-2xl shadow-primary-action"><Pencil />Edit expense</Button>
          <Button onClick={() => openModal("delete-expense", expense.id)} variant="destructive" className="h-11 rounded-2xl"><Trash2 />Delete expense</Button>
        </section>
      </main>
      <PaymentProofPrompt
        open={proofPromptOpen}
        submitting={settling}
        onCancel={() => setProofPromptOpen(false)}
        onContinue={settleMyShare}
      />
    </>
  );
};

const SettlementDetailView = ({ settlement, currentUserId, onBack, onDelete }: { settlement: SplitSettlementRow; currentUserId: string; onBack: () => void; onDelete: (settlementId: string) => Promise<void> }) => {
  const paidBy = settlement.from_user_id === currentUserId ? "You" : displayName(settlement.from_profile);
  const paidTo = settlement.to_user_id === currentUserId ? "you" : displayName(settlement.to_profile);
  return (
    <main className="space-y-5 pt-4">
      <button onClick={onBack} className="inline-flex items-center gap-1.5 text-sm font-bold text-primary"><ArrowLeft className="size-4" />Back to Split</button>
      <section className="rounded-2xl bg-card p-4 shadow-soft">
        <p className="text-xs font-bold uppercase text-muted-foreground">Settlement Detail</p>
        <h1 className="mt-1 text-2xl font-bold text-foreground">{money(settlement.amount)}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{paidBy} paid {paidTo}</p>
      </section>
      <section className="rounded-2xl bg-card px-4 shadow-soft">
        <DetailRow label="Amount" value={money(settlement.amount)} />
        <DetailRow label="Paid by" value={paidBy} />
        <DetailRow label="Paid to" value={paidTo} />
        <DetailRow label="Date" value={dateLabel(settlement.created_at)} />
        <DetailRow label="Linked expense" value={settlement.expense_id ? "Specific expense" : "Balance settlement"} />
        {settlement.payment_proof_path || settlement.payment_proof_deleted_at ? <DetailRow label="Payment proof" value={<PaymentProofDisplay path={settlement.payment_proof_path} deletedAt={settlement.payment_proof_deleted_at} />} /> : null}
        {settlement.note ? <DetailRow label="Note" value={settlement.note} /> : null}
      </section>
      <Button onClick={() => onDelete(settlement.id)} variant="destructive" className="h-11 w-full rounded-2xl"><Trash2 />Delete settlement</Button>
    </main>
  );
};

const NotificationsList = ({ data, currentUserId, openModal }: { data: AppData; currentUserId: string; openModal: (type: ModalType, id?: string | null) => void }) => {
  const navigate = useNavigate();
  const items = data.notifications.slice(0, 10);
  if (!items.length) return <EmptyCard text="No notifications yet." />;

  const handleNotificationClick = (item: NotificationRow) => {
    if (item.type === "friend_request_received" && data.incomingRequests.some(req => req.id === item.entity_id)) {
      openModal("friend-requests");
      return;
    }

    if (item.entity_type === "expense" && item.entity_id) {
      navigate(`/split/expense/${item.entity_id}`);
      openModal(null);
    } else if (item.entity_type === "settlement" && item.entity_id) {
      navigate(`/split/settlement/${item.entity_id}`);
      openModal(null);
    } else if (item.entity_type === "group" && item.entity_id) {
      navigate(`/split/group/${item.entity_id}`);
      openModal(null);
    } else if (item.entity_type === "ledger" && item.entity_id) {
      navigate(`/ledger/${item.entity_id}`);
      openModal(null);
    }
  };

  return (
    <div className="overflow-hidden rounded-2xl bg-elevated/70">
      {items.map((item, index) => (
        <div key={item.id} onClick={() => handleNotificationClick(item)} className={`flex cursor-pointer gap-3 px-4 py-3 text-sm transition-colors hover:bg-background/50 ${index < items.length - 1 ? "border-b border-border/60" : ""}`}>
          <span className={`mt-1 size-2 shrink-0 rounded-full ${item.is_read ? "bg-muted-foreground/30" : "bg-primary shadow-primary-action"}`} />
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-3">
              <p className="min-w-0 font-bold text-foreground">{item.title}</p>
              <p className="shrink-0 text-[11px] font-bold text-muted-foreground">{timeAgo(item.created_at)}</p>
            </div>
            <p className="mt-1 text-xs font-medium leading-5 text-muted-foreground">{item.message}</p>
            {item.type === "friend_request_received" && data.incomingRequests.some(req => req.id === item.entity_id) && (
              <Button onClick={(e) => { e.stopPropagation(); openModal("friend-requests"); }} variant="outline" size="sm" className="mt-3 h-8 w-full rounded-xl text-[11px] font-bold">
                Review Request
              </Button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
};

const SpendingDetails = ({ expenses, currentUserId }: { expenses: ExpenseRow[]; currentUserId: string }) => {
  const analytics = useMemo(() => getSpendingAnalytics(expenses, currentUserId), [expenses, currentUserId]);
  if (analytics.total <= 0) return <EmptyCard text="No spending data available" />;
  const trendUp = analytics.trend >= 0;
  const rows = [
    ["Highest spending category", analytics.highestCategory ? `${analytics.highestCategory[0]} · ${money(analytics.highestCategory[1])}` : "None"],
    ["Lowest spending category", analytics.lowestCategory ? `${analytics.lowestCategory[0]} · ${money(analytics.lowestCategory[1])}` : "None"],
    ["Average daily spend", money(analytics.averageDaily)],
    ["Average weekly spend", money(analytics.averageWeekly)],
    ["Average monthly spend", money(analytics.averageMonthly)],
    ["Total personal", money(analytics.totals.personal)],
    ["Total split", money(analytics.totals.split)],
    ["Total group", money(analytics.totals.group)],
    ["Top spending day", analytics.topDay ? `${analytics.topDay[0]} · ${money(analytics.topDay[1])}` : "None"],
    ["Top spending month", analytics.topMonth ? `${analytics.topMonth[0]} · ${money(analytics.topMonth[1])}` : "None"],
  ];
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between rounded-2xl bg-elevated p-4">
        <span className="text-sm font-bold text-foreground">Spending trend</span>
        <span className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-sm font-bold ${trendUp ? "bg-success/15 text-success" : "bg-destructive/15 text-destructive"}`}>
          {trendUp ? <TrendingUp className="size-4" /> : <TrendingDown className="size-4" />}{trendUp ? "+" : ""}{Number(analytics.trend.toFixed(1)).toString().replace(".0", "")}%
        </span>
      </div>
      <div className="overflow-hidden rounded-2xl bg-elevated/70">
        {rows.map(([label, value], index) => (
          <div key={label} className={`flex items-center justify-between gap-4 px-4 py-3 text-sm ${index < rows.length - 1 ? "border-b border-border/60" : ""}`}>
            <span className="text-muted-foreground">{label}</span>
            <span className="text-right font-bold text-foreground">{value}</span>
          </div>
        ))}
      </div>
    </div>
  );
};

const SimplifiedBreakdownList = ({
  expenses,
  currentUserId,
  groupId,
}: {
  expenses: ExpenseRow[];
  currentUserId: string;
  groupId: string;
}) => {
  const items: Array<{ id: string; title: string; subtitle: string; amount: number }> = [];
  for (const exp of expenses) {
    if (exp.group_id !== groupId) continue;
    const payerName = exp.paid_by === currentUserId ? "You" : displayName(exp.payer_profile || exp.profiles);
    for (const sp of exp.expense_splits || []) {
      if (sp.has_paid || sp.user_id === exp.paid_by) continue;
      const rem = Math.round((Number(sp.amount_owed || 0) - Number(sp.amount_paid || 0)) * 100) / 100;
      if (rem <= 0.009) continue;
      if (sp.user_id === currentUserId) {
        items.push({
          id: sp.id,
          title: exp.category || "Expense",
          subtitle: `Paid by ${payerName} · ${dateLabel(exp.created_at)}`,
          amount: -rem,
        });
      } else if (exp.paid_by === currentUserId) {
        items.push({
          id: sp.id,
          title: exp.category || "Expense",
          subtitle: `Owed by ${displayName(sp.profiles)} · ${dateLabel(exp.created_at)}`,
          amount: rem,
        });
      }
    }
  }
  const net = Math.round(items.reduce((sum, item) => sum + item.amount, 0) * 100) / 100;

  return (
    <div className="mt-3 rounded-xl bg-background/70 border border-border/50 p-3 space-y-2 text-xs">
      <p className="text-[11px] font-medium text-muted-foreground">
        Simplified across group members so you settle your net in fewer payments.
      </p>
      {items.length === 0 ? (
        <p className="font-semibold text-muted-foreground">No open expenses involving you in this group.</p>
      ) : (
        <div className="divide-y divide-border/50">
          {items.map((item) => (
            <div key={item.id} className="flex items-center justify-between gap-2 py-1.5">
              <div className="min-w-0">
                <p className="truncate font-bold text-foreground">{item.title}</p>
                <p className="truncate text-[11px] text-muted-foreground">{item.subtitle}</p>
              </div>
              <span className={`shrink-0 font-bold ${item.amount >= 0 ? "text-success" : "text-warning"}`}>
                {item.amount >= 0 ? `+${money(item.amount)}` : `-${money(Math.abs(item.amount))}`}
              </span>
            </div>
          ))}
          <div className="flex items-center justify-between gap-2 pt-2 font-black text-foreground">
            <span>Your Net in Group</span>
            <span className={net >= 0 ? "text-success" : "text-primary"}>
              {net >= 0 ? `+${money(net)}` : `-${money(Math.abs(net))}`}
            </span>
          </div>
        </div>
      )}
    </div>
  );
};

const GroupDetailView = ({ group, data, currentUserId, openModal, onBack, refresh }: { group: GroupRow; data: AppData; currentUserId: string; openModal: (type: ModalType, item?: string) => void; onBack: () => void; refresh: () => Promise<void> }) => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [expandedExpenseId, setExpandedExpenseId] = useState<string | null>(null);
  const [actionExpense, setActionExpense] = useState<ExpenseRow | null>(null);
  const [proofExpense, setProofExpense] = useState<ExpenseRow | null>(null);
  const [settlingExpenseId, setSettlingExpenseId] = useState<string | null>(null);
  const [participantsExpense, setParticipantsExpense] = useState<ExpenseRow | null>(null);
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  const defaultFilters = { status: "all", paidBy: "anyone", date: "month", dateStart: "", dateEnd: "", sort: "newest", splitType: "all", category: "all" };
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [filters, setFilters] = useState(defaultFilters);

  useEffect(() => {
    if (!filtersOpen) return;
    return registerBackHandler(() => {
      if (filtersOpen) {
        setFiltersOpen(false);
        return true;
      }
      return false;
    });
  }, [filtersOpen]);
  const [simplifiedState, setSimplifiedState] = useState<boolean>(() => isGroupSimplifyEnabled(group.id, group.simplify_debts));
  const [showBreakdown, setShowBreakdown] = useState(false);
  const isSimplified = simplifiedState;

  useEffect(() => {
    const isEn = isGroupSimplifyEnabled(group.id, group.simplify_debts);
    setSimplifiedState(isEn);
    setGroupSimplifyEnabled(group.id, isEn);
  }, [group.id, group.simplify_debts]);

  const handleToggleSimplifyDebts = async (enabled: boolean) => {
    setSimplifiedState(enabled);
    setGroupSimplifyEnabled(group.id, enabled);
    try {
      const { error } = await supabase
        .from("groups")
        .update({ simplify_debts: enabled } as never)
        .eq("id", group.id);
      if (error) {
        console.error("Failed to sync simplify_debts to group:", error);
        setSimplifiedState(isGroupSimplifyEnabled(group.id, group.simplify_debts));
        setGroupSimplifyEnabled(group.id, isGroupSimplifyEnabled(group.id, group.simplify_debts));
        toast({
          title: "Update failed",
          description: "Could not save setting to group: " + error.message,
          variant: "destructive",
        });
        return;
      }
      toast({
        title: enabled ? "Simplify Debts Enabled" : "Simplify Debts Disabled",
        description: enabled
          ? "Group debts are now optimized into the fewest possible payments for all members."
          : "Showing direct, pairwise debts between group members for all members.",
      });
      await refresh();
    } catch (err: any) {
      console.error("Error in handleToggleSimplifyDebts:", err);
    }
  };
  const allGroupExpenses = sortTimelineByCreatedAt(data.expenses.filter((expense) => expense.group_id === group.id), getExpenseTimelineCreatedAt);
  const groupExpenses = allGroupExpenses.filter((expense) => isUserInExpenseSplit(expense, currentUserId));
  const groupCategories = scopedCategories(data.categories, "group", currentUserId, group.id);
  const allGroupSettlements = data.settlements.filter((settlement) => settlement.group_id === group.id);
  const groupSettlements = allGroupSettlements.filter((settlement) => isSettlementParticipant(settlement, currentUserId));
  const getExpenseParticipants = (exp: ExpenseRow) => {
    const splits = (exp.expense_splits || []).filter((s) => Number(s.amount_owed || 0) > 0);
    const participantUserIds = new Set<string>();
    if (exp.paid_by) participantUserIds.add(exp.paid_by);
    splits.forEach((s) => participantUserIds.add(s.user_id));
    return group.group_members.filter((member) => participantUserIds.has(member.user_id));
  };
  // Balances calculation moved down to use filtered data
  const isOwner = group.created_by === currentUserId;
  const memberMap = Object.fromEntries(group.group_members.map((member) => [member.user_id, member]));
  const getExpenseStatus = (expense: ExpenseRow) => {
    const splits = expense.expense_splits || [];
    if (splits.length === 0) return expense.status === "cleared" ? "settled" as const : "pending" as const;
    if (splits.every((split) => Number(split.amount_paid || 0) >= Number(split.amount_owed || 0) || split.has_paid)) return "settled" as const;
    if (splits.some((split) => Number(split.amount_paid || 0) > 0 || split.has_paid)) return "partial" as const;
    return "pending" as const;
  };
  const getRemaining = (expense: ExpenseRow) => (expense.expense_splits || []).reduce((sum, split) => sum + Math.max(Number(split.amount_owed || 0) - Number(split.amount_paid || (split.has_paid ? split.amount_owed : 0) || 0), 0), 0);
  const settleExpense = async (expense: ExpenseRow, proofFile?: File | null) => {
    const unpaidSplits = (expense.expense_splits || [])
      .map((split) => ({ ...split, remaining: Math.max(Number(split.amount_owed || 0) - Number(split.amount_paid || (split.has_paid ? split.amount_owed : 0) || 0), 0) }))
      .filter((split) => split.remaining > 0 && (currentUserId === expense.paid_by || split.user_id === currentUserId));
    if (!unpaidSplits.length) return;
    let proofPath: string | null = null;
    let proofUploaded = false;
    setSettlingExpenseId(expense.id);
    try {
      if (proofFile) {
        proofPath = await uploadPaymentProof(currentUserId, expense.id, proofFile);
        proofUploaded = true;
      }
      const results = await Promise.all(unpaidSplits.map((split) => supabase.rpc("record_split_settlement" as never, {
        p_from_user_id: split.user_id,
        p_to_user_id: expense.paid_by,
        p_amount: split.remaining,
        p_group_id: group.id,
        p_expense_id: expense.id,
        p_note: `Settled ${expense.category || "expense"}`,
      } as never)));
      const error = results.find((result) => result.error)?.error;
      if (error) {
        await removeUploadedPaymentProof(proofPath);
        proofPath = null;
        throw error;
      }
      if (proofPath) {
        try {
          await Promise.all(results.map((result) => attachPaymentProofToSettlement(result.data, proofPath)));
        } catch (proofError) {
          await removeUploadedPaymentProof(proofPath);
          proofPath = null;
          toast({ title: "Proof was not saved", description: getPaymentProofErrorMessage(proofError), variant: "destructive" });
        }
      }
    } catch (error) {
      if (proofPath) await removeUploadedPaymentProof(proofPath);
      const isProofError = proofFile && !proofUploaded;
      toast({ title: isProofError ? "Proof upload failed" : "Settlement failed", description: isProofError ? getPaymentProofErrorMessage(error) : getFriendlyErrorMessage(error, "settlement"), variant: "destructive" });
      throw error;
    } finally {
      setSettlingExpenseId(null);
    }
    toast({ title: "Expense settled", description: "Group balances were updated." });
    setActionExpense(null);
    setProofExpense(null);
    await refresh();
  };
  const actionStatus = actionExpense ? getExpenseStatus(actionExpense) : "pending";
  const getSettleableRemaining = (expense: ExpenseRow) => (expense.expense_splits || []).reduce((sum, split) => {
    const canSettle = currentUserId === expense.paid_by || split.user_id === currentUserId;
    if (!canSettle) return sum;
    return sum + Math.max(Number(split.amount_owed || 0) - Number(split.amount_paid || (split.has_paid ? split.amount_owed : 0) || 0), 0);
  }, 0);
  const actionRemaining = actionExpense ? getSettleableRemaining(actionExpense) : 0;
  const getPayerShare = (expense: ExpenseRow) => Math.max(Number(expense.amount || 0) - (expense.expense_splits || []).reduce((sum, item) => sum + Number(item.amount_owed || 0), 0), 0);
  const getUserShare = (expense: ExpenseRow, userId: string) => expense.paid_by === userId ? getPayerShare(expense) : Number(expense.expense_splits?.find((split) => split.user_id === userId)?.amount_owed || 0);
  const getUserPaid = (expense: ExpenseRow, userId: string) => {
    const split = expense.expense_splits?.find((item) => item.user_id === userId);
    return expense.paid_by === userId || Boolean(split?.has_paid) || Number(split?.amount_paid || 0) >= Number(split?.amount_owed || 0);
  };
  const activeFilterCount = Object.entries(filters).filter(([key, value]) => value !== defaultFilters[key as keyof typeof defaultFilters]).length;
  const clearFilters = () => setFilters(defaultFilters);
  const groupActivity: GroupActivityItem[] = [
    ...groupExpenses.map((expense) => ({ kind: "expense" as const, expense, created_at: getExpenseTimelineCreatedAt(expense), amount: Number(expense.amount || 0) })),
    ...groupSettlements.map((settlement) => ({ kind: "settlement" as const, settlement, created_at: settlement.created_at, amount: Number(settlement.amount || 0) })),
  ];
  const filteredGroupActivity = sortTimelineByCreatedAt(
    groupActivity.filter((item) => {
      if (item.kind === "settlement") {
        if (filters.category !== "all") return false;
        if (filters.status !== "all" && filters.status !== "settled") return false;
        if (filters.paidBy === "me" && item.settlement.from_user_id !== currentUserId) return false;
        if (filters.paidBy !== "anyone" && filters.paidBy !== "me" && item.settlement.from_user_id !== filters.paidBy) return false;
        if (filters.splitType !== "all") return false;
        return filterByDate(item.created_at, filters.date as DateFilter, filters.dateStart, filters.dateEnd);
      }
      const expense = item.expense;
      const status = getExpenseStatus(expense);
      if (filters.status !== "all" && status !== filters.status) return false;
      if (filters.paidBy === "me" && expense.paid_by !== currentUserId) return false;
      if (filters.paidBy !== "anyone" && filters.paidBy !== "me" && expense.paid_by !== filters.paidBy) return false;
      if (filters.splitType !== "all" && (expense.split_type || "equal") !== filters.splitType) return false;
      if (filters.category === UNCATEGORIZED_CATEGORY && categoryLabel(expense, data.categories) !== "Uncategorized") return false;
      if (filters.category !== "all" && filters.category !== UNCATEGORIZED_CATEGORY && expense.category_id !== filters.category) return false;
      return filterByDate(expense.created_at, filters.date as DateFilter, filters.dateStart, filters.dateEnd);
    }),
    (item) => item.created_at,
    filters.sort === "oldest" ? "oldest" : "newest",
  );
  const filteredGroupExpenses = filteredGroupActivity.filter((item): item is Extract<GroupActivityItem, { kind: "expense" }> => item.kind === "expense").map((item) => item.expense);
  const filteredGroupSettlements = filteredGroupActivity.filter((item): item is Extract<GroupActivityItem, { kind: "settlement" }> => item.kind === "settlement").map((item) => item.settlement);
  const filteredTotalSpent = filteredGroupExpenses.reduce((sum, expense) => sum + Number(expense.amount || 0), 0);

  const balances = computeGroupBalances(allGroupExpenses, allGroupSettlements, group, currentUserId, isSimplified);
  const owedToMe = balances.filter((balance) => balance.toUserId === currentUserId).reduce((sum, balance) => sum + balance.amount, 0);
  const iOwe = balances.filter((balance) => balance.fromUserId === currentUserId).reduce((sum, balance) => sum + balance.amount, 0);
  const net = owedToMe - iOwe;
  const balanceChipText = net > 0 ? `You are owed ${money(net)}` : net < 0 ? `You owe ${money(Math.abs(net))}` : "Settled";
  const balanceChipClass = net > 0 ? "bg-success/15 text-success" : net < 0 ? "bg-warning/15 text-warning" : "bg-muted text-muted-foreground";

  return (
    <>
      <main className="space-y-5 pt-4 pb-32">
        <header className="flex items-center gap-2 sm:gap-3">
          <button onClick={onBack} className="grid size-9 shrink-0 place-items-center rounded-full text-primary hover:bg-primary/10" aria-label="Back to Split">
            <ArrowLeft className="size-4" />
          </button>
          <div className="grid size-12 shrink-0 place-items-center rounded-2xl bg-elevated text-2xl shadow-soft">{group.emoji || "🏠"}</div>
          <div className="min-w-0 flex-1 pr-1">
            <h1 className="truncate text-xl font-bold text-foreground">{group.name}</h1>
            <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <p className="shrink-0 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{group.group_members.length} members</p>
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${balanceChipClass}`}>{balanceChipText}</span>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button onClick={() => openModal("invite-members", group.id)} className="grid size-9 place-items-center rounded-full text-primary hover:bg-primary/10" aria-label="Invite members"><UserPlus className="size-4" /></button>
            {isOwner ? <button onClick={() => openModal("edit-group", group.id)} className="grid size-9 place-items-center rounded-full text-primary hover:bg-primary/10" aria-label="Manage group"><Pencil className="size-4" /></button> : null}
            <button onClick={() => openModal("leave-group", group.id)} className="grid size-9 place-items-center rounded-full text-destructive hover:bg-destructive/10" aria-label="Leave group"><LogOut className="size-4" /></button>
          </div>
        </header>

        <section className="grid grid-cols-1 gap-3 min-[380px]:grid-cols-2">
          <div className="flex min-h-[104px] flex-col justify-between rounded-[20px] border border-border/70 bg-card p-4">
            <p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">Total spent</p>
            <p className="spendova-money-value mt-2 text-xl font-black text-foreground sm:text-2xl">{money(filteredTotalSpent)}</p>
          </div>
          <div className="flex min-h-[104px] flex-col justify-between rounded-[20px] border border-border/70 bg-card p-4">
            <p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">Expenses</p>
            <p className="mt-2 text-2xl font-black text-foreground">{filteredGroupExpenses.length}</p>
          </div>
        </section>

        <section className="overflow-visible rounded-[20px] border border-border/70 bg-card p-4">
          <h2 className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">Members</h2>
          <div className="mt-4 flex flex-wrap gap-x-4 gap-y-4 overflow-visible pb-1">
            {group.group_members.map((member) => {
              const name = member.user_id === currentUserId ? "You" : displayName(member.profiles).split(" ")[0];
              const isOtherMember = member.user_id !== currentUserId;
              const openMemberActions = () => {
                if (isOtherMember) {
                  openModal("remove-group-member", `${group.id}:${member.user_id}`);
                }
              };

              return (
                <div key={member.user_id} className="w-16 shrink-0 overflow-visible text-center">
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={openMemberActions}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        openMemberActions();
                      }
                    }}
                    className="relative z-0 mx-auto grid size-11 overflow-visible place-items-center rounded-2xl bg-primary text-base font-bold text-primary-foreground shadow-primary-action hover:scale-105 transition-transform"
                    aria-label={isOtherMember ? `Manage ${name}` : name}
                  >
                    {displayName(member.profiles).charAt(0).toUpperCase()}
                    {member.user_id === group.created_by ? <span className="absolute -right-1 -top-1 z-10 grid size-4 place-items-center rounded-full bg-warning text-primary-foreground"><Crown className="size-2.5" /></span> : null}
                  </div>
                  <p className="mt-1.5 truncate text-center text-xs font-bold text-foreground">{name}</p>
                </div>
              );
            })}
          </div>
        </section>

        <section className="flex gap-3">
          <Button onClick={() => openModal("group-expense", group.id)} className="h-[52px] flex-1 rounded-2xl shadow-primary-action px-2"><Plus />Add Expense</Button>
          <Button onClick={() => openModal("settle-up", group.id)} variant="outline" className="h-[52px] flex-1 rounded-2xl border-primary bg-transparent text-primary hover:bg-primary/10 hover:text-primary px-2"><Check />Settle Up</Button>
        </section>

        <section className="rounded-[20px] border border-border/70 bg-card p-4">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <Split className="size-4 text-primary shrink-0" />
                <h2 className="text-xs font-bold uppercase tracking-wide text-foreground">
                  Simplify Group Debts
                </h2>
              </div>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {isSimplified
                  ? "Debts are automatically minimized into the fewest payments"
                  : "Showing direct, unsimplified debts between members"}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Switch
                id="simplify-debts-switch"
                checked={isSimplified}
                onCheckedChange={handleToggleSimplifyDebts}
                aria-label="Toggle Simplify Group Debts"
              />
            </div>
          </div>
          {isSimplified && (
            <div className="mt-2.5">
              <button
                type="button"
                onClick={() => setShowBreakdown((v) => !v)}
                className="text-xs font-bold text-primary hover:underline"
              >
                {showBreakdown ? "Hide expense breakdown" : "View expense breakdown"}
              </button>
              {showBreakdown && (
                <SimplifiedBreakdownList
                  expenses={groupExpenses}
                  currentUserId={currentUserId}
                  groupId={group.id}
                />
              )}
            </div>
          )}
        </section>
        <section className="pt-2">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wide text-foreground">Expense History</h2>
            <FilterTrigger count={activeFilterCount} onClick={() => setFiltersOpen(true)} />
          </div>
          <div className="space-y-3">
            {groupActivity.length === 0 ? <EmptyCard text="No group expenses yet. Add your first expense" /> : filteredGroupActivity.length === 0 ? <FilterEmptyState onClear={clearFilters} isDefault={activeFilterCount === 0} onViewAll={() => setFilters((current) => ({ ...current, date: "all" }))} /> : filteredGroupActivity.map((item) => {
              if (item.kind === "settlement") {
                const settlement = item.settlement;
                const fromName = settlement.from_user_id === currentUserId ? "You" : displayName(settlement.from_profile || memberMap[settlement.from_user_id]?.profiles);
                const toName = settlement.to_user_id === currentUserId ? "you" : displayName(settlement.to_profile || memberMap[settlement.to_user_id]?.profiles);
                return (
                  <article key={`settlement-${settlement.id}`} className="overflow-hidden rounded-[20px] border border-border/70 bg-card transition-colors">
                    <button type="button" onClick={() => navigate(`/split/settlement/${settlement.id}`)} className="flex w-full items-center gap-3 p-3 text-left hover:bg-elevated/60">
                      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-success/15 text-success"><Check className="size-4" /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-bold text-foreground">Settlement</span>
                        <span className="mt-1 block truncate text-xs font-medium text-muted-foreground">{fromName} paid {toName} · {dateLabel(settlement.created_at)}</span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block text-sm font-black text-success">{money(settlement.amount)}</span>
                        <span className="mt-1 inline-flex rounded-full bg-success/15 px-2 py-0.5 text-[10px] font-bold text-success">Paid</span>
                      </span>
                      <ChevronRight className="size-4 shrink-0 text-primary" />
                    </button>
                  </article>
                );
              }
              const expense = item.expense;
              const status = getExpenseStatus(expense);
              const expanded = expandedExpenseId === expense.id;
              const payerName = expense.paid_by === currentUserId ? "You" : displayName(expense.payer_profile || memberMap[expense.paid_by]?.profiles);
              const statusClass = status === "settled" ? "bg-success/15 text-success" : status === "partial" ? "bg-primary/10 text-primary" : "bg-warning/15 text-warning";
              const statusLabel = status === "settled" ? "Paid" : status === "partial" ? "Partial" : "Pending";
              const yourShare = getUserShare(expense, currentUserId);
              const yourPaid = getUserPaid(expense, currentUserId);
              return (
                <article key={expense.id} className="overflow-hidden rounded-[20px] border border-border/70 bg-card transition-colors">
                  <button type="button" onClick={() => setExpandedExpenseId(expanded ? null : expense.id)} className="flex w-full items-center gap-3 p-3 text-left hover:bg-elevated/60">
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-warning/15 text-warning"><CircleDollarSign className="size-4" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold text-foreground">{expense.category || "Expense"}</span>
                      <CategoryBadge label={categoryLabel(expense, data.categories)} />
                      <span className="mt-1 block truncate text-xs font-medium text-muted-foreground">Paid by {payerName} · {dateLabel(expense.created_at)}</span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block text-sm font-black text-foreground">{money(expense.amount)}</span>
                      <span className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${statusClass}`}>{statusLabel}</span>
                    </span>
                    <span
                      role="button"
                      tabIndex={0}
                      aria-label="Open expense actions"
                      onClick={(event) => { event.stopPropagation(); setActionExpense(expense); }}
                      onKeyDown={(event) => { event.stopPropagation(); if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setActionExpense(expense); } }}
                      className="grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-primary/10 hover:text-primary"
                    >
                      <MoreVertical className="pointer-events-none size-4" />
                    </span>
                    <ChevronRight className={`size-4 shrink-0 text-primary transition-transform duration-200 ${expanded ? "-rotate-90" : "rotate-90"}`} />
                  </button>
                  <div className={`grid transition-[grid-template-rows] duration-200 ease-out ${expanded ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
                    <div className="overflow-hidden">
                      <div className="border-t border-border/60 px-4 py-3">
                        <div className="space-y-2 text-xs">
                          <div className="flex justify-between gap-3"><span className="font-bold text-foreground">Your share</span><span className="font-bold text-foreground">{money(yourShare)}</span></div>
                          <div className="flex justify-between gap-3"><span className="text-muted-foreground">Status</span><span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${yourPaid ? "bg-success/15 text-success" : "bg-warning/15 text-warning"}`}>{yourPaid ? "Paid" : "Pending"}</span></div>
                          <div className="flex justify-between gap-3"><span className="text-muted-foreground">Split type</span><span className="font-bold capitalize text-foreground">{expense.split_type || "equal"} split</span></div>
                          <button type="button" onClick={(event) => { event.stopPropagation(); setParticipantsExpense(expense); }} className="mt-2 flex w-full items-center justify-between border-t border-border/60 pt-3 text-left font-bold text-primary">
                            <span>View participants ({getExpenseParticipants(expense).length})</span>
                            <ChevronRight className="size-4 text-muted-foreground" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      </main>

      <FilterSheet open={filtersOpen} onOpenChange={setFiltersOpen} title="Group expense filters" onClear={clearFilters}>
        <FilterField label="Status" value={filters.status} onChange={(status) => setFilters((current) => ({ ...current, status }))} options={[{ value: "all", label: "All" }, { value: "pending", label: "Pending" }, { value: "partial", label: "Partial" }, { value: "settled", label: "Settled" }]} />
        <FilterField label="Paid by" value={filters.paidBy} onChange={(paidBy) => setFilters((current) => ({ ...current, paidBy }))} options={[{ value: "anyone", label: "Anyone" }, { value: "me", label: "Me" }, ...group.group_members.filter((member) => member.user_id !== currentUserId).map((member) => ({ value: member.user_id, label: displayName(member.profiles) }))]} />
        <DateFilterControls value={filters.date} start={filters.dateStart} end={filters.dateEnd} onDateChange={(date) => setFilters((current) => ({ ...current, date }))} onStartChange={(dateStart) => setFilters((current) => ({ ...current, dateStart }))} onEndChange={(dateEnd) => setFilters((current) => ({ ...current, dateEnd }))} />
        <FilterField label="Sort" value={filters.sort} onChange={(sort) => setFilters((current) => ({ ...current, sort }))} options={[{ value: "newest", label: "Newest first" }, { value: "oldest", label: "Oldest first" }, { value: "amount-desc", label: "Amount high to low" }, { value: "amount-asc", label: "Amount low to high" }]} />
        <FilterField label="Category" value={filters.category} onChange={(category) => setFilters((current) => ({ ...current, category }))} options={[{ value: "all", label: "All categories" }, { value: UNCATEGORIZED_CATEGORY, label: "Uncategorized" }, ...groupCategories.map((category) => ({ value: category.id, label: category.name }))]} />
        <FilterField label="Split type" value={filters.splitType} onChange={(splitType) => setFilters((current) => ({ ...current, splitType }))} options={[{ value: "all", label: "All" }, { value: "equal", label: "Equal split" }, { value: "exact", label: "Exact split" }, { value: "percentage", label: "Percentage" }, { value: "shares", label: "Share split" }]} />
      </FilterSheet>

      <Drawer open={Boolean(actionExpense)} onOpenChange={(open) => !open && setActionExpense(null)}>
        <DrawerContent className="mx-auto max-h-[calc(100svh_-_env(safe-area-inset-top)_-_0.75rem)] max-h-[calc(100dvh_-_env(safe-area-inset-top)_-_0.75rem)] max-w-3xl overflow-y-auto overscroll-contain rounded-t-3xl border-border bg-card px-4 pb-[calc(env(safe-area-inset-bottom)+1rem)]">
          <DrawerHeader className="px-0 pb-2 text-left">
            <DrawerTitle>Expense actions</DrawerTitle>
            <DrawerDescription>{actionExpense?.category || "Expense"}</DrawerDescription>
          </DrawerHeader>
          <div className="overflow-hidden rounded-2xl bg-elevated/70">
            <button type="button" className="flex w-full items-center justify-between border-b border-border/60 px-4 py-3 text-left text-sm font-bold text-foreground hover:bg-background/70" onClick={() => actionExpense && navigate(`/split/expense/${actionExpense.id}`)}>View details<ArrowRight className="size-4 text-muted-foreground" /></button>
            <button type="button" className="flex w-full items-center justify-between border-b border-border/60 px-4 py-3 text-left text-sm font-bold text-foreground hover:bg-background/70" onClick={() => actionExpense && openModal("edit-expense", actionExpense.id)}>Edit expense<Pencil className="size-4 text-muted-foreground" /></button>
            {actionExpense && actionStatus !== "settled" && actionRemaining > 0 ? <button type="button" className="flex w-full items-center justify-between border-b border-border/60 px-4 py-3 text-left text-sm font-bold text-foreground hover:bg-background/70" onClick={() => { if (actionExpense) { setProofExpense(actionExpense); setActionExpense(null); } }}>{actionStatus === "partial" ? `Settle remaining ${money(actionRemaining)}` : "Mark as settled"}<Check className="size-4 text-muted-foreground" /></button> : null}
            <button type="button" className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-bold text-destructive hover:bg-destructive/10" onClick={() => actionExpense && openModal("delete-expense", actionExpense.id)}>Delete expense<Trash2 className="size-4" /></button>
          </div>
        </DrawerContent>
      </Drawer>

      <PaymentProofPrompt
        open={Boolean(proofExpense)}
        description={proofExpense?.category || "Group expense"}
        submitting={Boolean(proofExpense && settlingExpenseId === proofExpense.id)}
        onCancel={() => setProofExpense(null)}
        onContinue={async (file) => {
          if (proofExpense) await settleExpense(proofExpense, file);
        }}
      />

      <Drawer open={Boolean(participantsExpense)} onOpenChange={(open) => !open && setParticipantsExpense(null)}>
        <DrawerContent className="mx-auto max-h-[calc(100svh_-_env(safe-area-inset-top)_-_0.75rem)] max-h-[calc(100dvh_-_env(safe-area-inset-top)_-_0.75rem)] max-w-3xl overflow-y-auto overscroll-contain rounded-t-3xl border-border bg-card px-4 pb-[calc(env(safe-area-inset-bottom)+1rem)]">
          <DrawerHeader className="px-0 pb-2 text-left">
            <DrawerTitle>Participants</DrawerTitle>
            <DrawerDescription>{participantsExpense?.category || "Expense"}</DrawerDescription>
          </DrawerHeader>
          {participantsExpense ? (
            <div className="overflow-hidden rounded-2xl bg-elevated/70">
              {(() => {
                const activeMembers = getExpenseParticipants(participantsExpense);
                return activeMembers.map((member, index) => {
                  const split = participantsExpense.expense_splits?.find((item) => item.user_id === member.user_id);
                  const isPayer = participantsExpense.paid_by === member.user_id;
                  const share = split ? Number(split.amount_owed || 0) : isPayer ? Number(participantsExpense.amount || 0) : 0;
                  const paid = isPayer || Boolean(split?.has_paid);
                  const name = member.user_id === currentUserId ? "You" : displayName(member.profiles);
                  return (
                    <div key={member.user_id} className={`flex items-center gap-3 px-4 py-3 text-sm ${index < activeMembers.length - 1 ? "border-b border-border/60" : ""}`}>
                      <span className={`grid size-7 place-items-center rounded-full ${paid ? "bg-success/15 text-success" : "bg-warning/15 text-warning"}`}>{paid ? <Check className="size-4" /> : <CircleDollarSign className="size-4" />}</span>
                      <span className="min-w-0 flex-1 truncate font-bold text-foreground">{name}</span>
                      <span className="font-semibold text-muted-foreground">{isPayer ? "paid" : "owes"} {money(share)}</span>
                    </div>
                  );
                });
              })()}
            </div>
          ) : null}
        </DrawerContent>
      </Drawer>
    </>
  );
};

const sessionReasonLabel = (reason?: string | null) => {
  if (reason === "new_device_login") return "Replaced by another device";
  if (reason === "password_reset") return "Revoked after password reset";
  if (reason === "user_logout") return "Signed out";
  if (reason === "user_requested") return "Revoked by user";
  return "Inactive";
};

const ProfileView = ({ userId, profile, email, createdAt, theme, onThemeToggle, onSave, openModal }: { userId: string; profile: Profile | null; email?: string; createdAt?: string; theme: Theme; onThemeToggle: () => void; onSave: (fullName: string, username: string) => Promise<void>; openModal: (type: ModalType, item?: string) => void }) => {
  const { toast } = useToast();
  const [fullName, setFullName] = useState(profile?.full_name || "");
  const [username, setUsername] = useState(profile?.username || "");
  const [deviceSessions, setDeviceSessions] = useState<DeviceSession[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [biometricEnabled, setBiometricEnabled] = useState(() => isBiometricLockEnabled(userId));
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [biometricBusy, setBiometricBusy] = useState(false);
  const [biometricError, setBiometricError] = useState("");
  const currentDeviceId = useMemo(() => getDeviceId(), []);

  useEffect(() => {
    setFullName(profile?.full_name || "");
    setUsername(profile?.username || "");
  }, [profile?.full_name, profile?.username]);

  useEffect(() => {
    let active = true;
    const loadSessions = async () => {
      setSessionsLoading(true);
      try {
        const sessions = await listDeviceSessions();
        if (active) setDeviceSessions(sessions);
      } catch (error) {
        console.error("Failed to load device sessions", error);
      } finally {
        if (active) setSessionsLoading(false);
      }
    };
    loadSessions();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    canUsePlatformBiometrics()
      .then((available) => {
        if (active) setBiometricAvailable(available);
      })
      .catch(() => {
        if (active) setBiometricAvailable(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const toggleBiometricLock = async () => {
    setBiometricBusy(true);
    setBiometricError("");
    try {
      if (biometricEnabled) {
        disableBiometricLock(userId);
        setBiometricEnabled(false);
      } else {
        await enableBiometricLock(userId, email, fullName || username);
        setBiometricEnabled(true);
      }
    } catch (error) {
      console.error("Biometric lock update failed", error);
      const message = getFriendlyErrorMessage(error, "device");
      setBiometricError(message);
      toast({ title: "Fingerprint lock failed", description: message, variant: "destructive" });
    } finally {
      setBiometricBusy(false);
    }
  };

  const [pushPermission, setPushPermission] = useState<"granted" | "denied" | "default" | "unsupported">("unsupported");
  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);

  useEffect(() => {
    let active = true;
    const checkStatus = async () => {
      if (Capacitor.isNativePlatform()) {
        try {
          const { PushNotifications } = await import("@capacitor/push-notifications");
          const perm = await PushNotifications.checkPermissions();
          if (active) {
            if (perm.receive === "granted") setPushPermission("granted");
            else if (perm.receive === "denied") setPushPermission("denied");
            else setPushPermission("default");
          }
        } catch (e) {
          if (active) setPushPermission("unsupported");
        }
      } else if (typeof window !== "undefined" && "Notification" in window) {
        if (active) setPushPermission(Notification.permission as any);
      } else {
        if (active) setPushPermission("unsupported");
      }

      if (userId) {
        const { checkPushEnabled } = await import("@/lib/notifications");
        const isEnabled = await checkPushEnabled(userId);
        if (active) setPushEnabled(isEnabled);
      }
    };
    checkStatus();
    window.addEventListener("focus", checkStatus);
    return () => {
      active = false;
      window.removeEventListener("focus", checkStatus);
    };
  }, [userId]);

  const [showUnblockGuide, setShowUnblockGuide] = useState(false);

  const handlePushToggle = async () => {
    if (!userId) return;
    setPushBusy(true);
    try {
      const { initializeNotifications, disableNotifications } = await import("@/lib/notifications");

      if (pushEnabled) {
        await disableNotifications(userId);
        setPushEnabled(false);
        toast({
          title: "Push Notifications Disabled",
          description: "Push notifications are now turned off for this account.",
        });
      } else {
        if (pushPermission === "denied") {
          if (Capacitor.isNativePlatform()) {
            try {
              const { NativeSettings, AndroidSettings, IOSSettings } = await import("capacitor-native-settings");
              await NativeSettings.open({
                optionAndroid: AndroidSettings.AppNotification,
                optionIOS: IOSSettings.App,
              });
              return;
            } catch (e) {
              console.warn("Failed to open native settings automatically", e);
            }
          }
          setShowUnblockGuide(true);
          return;
        }

        await initializeNotifications(userId, true);

        if (Capacitor.isNativePlatform()) {
          try {
            const { PushNotifications } = await import("@capacitor/push-notifications");
            const perm = await PushNotifications.checkPermissions();
            setPushPermission(perm.receive as any);
            if (perm.receive === "granted") {
              setPushEnabled(true);
              toast({ title: "Notifications Enabled", description: "You will now receive instant push alerts!" });
            } else if (perm.receive === "denied") {
              setPushEnabled(false);
              try {
                const { NativeSettings, AndroidSettings, IOSSettings } = await import("capacitor-native-settings");
                await NativeSettings.open({
                  optionAndroid: AndroidSettings.AppNotification,
                  optionIOS: IOSSettings.App,
                });
                return;
              } catch (e) {
                console.warn(e);
              }
              setShowUnblockGuide(true);
            }
          } catch (e) {
            console.error("Native push error", e);
            setPushEnabled(true); // Fallback to optimistic update if check fails but initialize succeeded
          }
        } else if (typeof window !== "undefined" && "Notification" in window) {
          const res = Notification.permission;
          setPushPermission(res);
          if (res === "granted") {
            setPushEnabled(true);
            toast({ title: "Notifications Enabled", description: "You will now receive instant push alerts!" });
          } else if (res === "denied") {
            setPushEnabled(false);
            setShowUnblockGuide(true);
          }
        } else {
          setPushEnabled(true);
        }
      }
    } catch (err) {
      console.error("Error toggling push notifications", err);
    } finally {
      setPushBusy(false);
    }
  };

  return (
    <main className="space-y-6">
      <section className="rounded-[1.25rem] bg-card p-5 shadow-panel">
        <div className="mb-5 flex items-center gap-4"><div className="grid size-16 place-items-center rounded-full bg-primary text-xl font-bold text-primary-foreground shadow-primary-action">{(fullName || email || "S").charAt(0).toUpperCase()}</div><div><h2 className="text-xl font-bold text-foreground">{fullName || email?.split("@")[0] || "Spendova User"}</h2><p className="text-sm text-muted-foreground">@{username || "spendova"}</p></div></div>
        <div className="space-y-3">
          <Field label="Full name" value={fullName} onChange={setFullName} placeholder="Your full name" />
          <Field label="Username" value={username} onChange={(value) => setUsername(value.toLowerCase().replace(/[^a-z0-9_]/g, ""))} placeholder="username" hint="Lowercase letters, numbers, and underscores" />
          <Button onClick={() => onSave(fullName, username)} className="h-11 w-full shadow-primary-action">Save profile</Button>
        </div>
      </section>
      <section className="rounded-[1.25rem] bg-card p-5 shadow-panel">
        <div className="space-y-5 text-sm">
          <div className="space-y-3 rounded-2xl bg-elevated p-4 shadow-soft">
            <div className="flex justify-between gap-4"><span className="text-muted-foreground">Email</span><span className="text-right font-semibold text-foreground">{email}</span></div>
            <div className="flex justify-between gap-4"><span className="text-muted-foreground">Member since</span><span className="font-semibold text-foreground">{dateLabel(createdAt)}</span></div>
          </div>
          <button onClick={onThemeToggle} className="flex w-full items-center justify-between rounded-2xl bg-elevated p-4 font-bold text-foreground shadow-soft"><span>Theme</span><span className="flex items-center gap-2 text-primary">{theme === "dark" ? "Dark" : "Light"}{theme === "dark" ? <Moon className="size-4" /> : <Sun className="size-4" />}</span></button>
          <div className="flex w-full items-center justify-between gap-3 rounded-2xl bg-elevated p-4 text-left font-bold text-foreground shadow-soft">
            <span className="flex items-center gap-3">
              <span className="grid size-10 place-items-center rounded-full bg-primary/10 text-primary"><Bell className="size-5" /></span>
              <span>
                <span className="block">Push Notifications</span>
                <span className="mt-0.5 block text-xs font-medium text-muted-foreground">
                  {pushPermission === "denied"
                    ? "Blocked in browser settings (Tap for help)"
                    : pushPermission === "unsupported"
                      ? "Not supported on this browser"
                      : pushEnabled
                        ? "Active for this account"
                        : "Disabled for this account"}
                </span>
              </span>
            </span>
            <Switch
              checked={pushEnabled && pushPermission === "granted"}
              disabled={pushBusy || pushPermission === "unsupported"}
              onCheckedChange={handlePushToggle}
            />
          </div>

          <Dialog open={showUnblockGuide} onOpenChange={setShowUnblockGuide}>
            <DialogContent className="max-w-md rounded-3xl p-6">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-3 text-xl font-bold">
                  <span className="grid size-10 place-items-center rounded-full bg-amber-500/10 text-amber-500">
                    <AlertTriangle className="size-5" />
                  </span>
                  Enable Notifications
                </DialogTitle>
                <DialogDescription className="pt-2 text-sm leading-relaxed text-muted-foreground">
                  Notifications are blocked in your browser settings. Web security rules prevent sites from opening settings automatically, so follow these quick steps:
                </DialogDescription>
              </DialogHeader>

              <div className="my-4 space-y-3 rounded-2xl bg-elevated p-4 text-sm font-medium">
                <div className="flex items-start gap-3">
                  <span className="grid size-6 shrink-0 place-items-center rounded-full bg-primary/20 text-xs font-bold text-primary">1</span>
                  <span>Look at the top left of your address bar (next to the web address).</span>
                </div>
                <div className="flex items-start gap-3">
                  <span className="grid size-6 shrink-0 place-items-center rounded-full bg-primary/20 text-xs font-bold text-primary">2</span>
                  <span>Click the 🔒 <strong>Lock icon</strong> or <strong>Site Settings</strong> button.</span>
                </div>
                <div className="flex items-start gap-3">
                  <span className="grid size-6 shrink-0 place-items-center rounded-full bg-primary/20 text-xs font-bold text-primary">3</span>
                  <span>Change <strong>Notifications</strong> to <strong>Allow</strong>.</span>
                </div>
              </div>

              <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:justify-end">
                {Capacitor.isNativePlatform() && (
                  <Button
                    variant="secondary"
                    onClick={async () => {
                      try {
                        const { NativeSettings, AndroidSettings, IOSSettings } = await import("capacitor-native-settings");
                        await NativeSettings.open({
                          optionAndroid: AndroidSettings.AppNotification,
                          optionIOS: IOSSettings.App,
                        });
                      } catch (e) {
                        console.error("Failed to open native settings", e);
                      }
                    }}
                    className="rounded-xl font-semibold"
                  >
                    <Smartphone className="mr-2 size-4" /> Open Phone Settings
                  </Button>
                )}
                <Button variant="outline" onClick={() => setShowUnblockGuide(false)} className="rounded-xl">
                  Close
                </Button>
                <Button
                  onClick={async () => {
                    if (Capacitor.isNativePlatform()) {
                      try {
                        const { PushNotifications } = await import("@capacitor/push-notifications");
                        const perm = await PushNotifications.checkPermissions();
                        setPushPermission(perm.receive as any);
                        if (perm.receive === "granted") {
                          setShowUnblockGuide(false);
                          if (userId) {
                            const { initializeNotifications } = await import("@/lib/notifications");
                            await initializeNotifications(userId, true);
                            setPushEnabled(true);
                          }
                          toast({ title: "Notifications Active!", description: "Push notifications are now enabled." });
                        } else {
                          toast({
                            title: "Still Blocked",
                            description: "Please allow notifications in your device settings.",
                            variant: "destructive",
                          });
                        }
                      } catch (e) {
                        console.error(e);
                      }
                    } else if (typeof window !== "undefined" && "Notification" in window) {
                      const current = Notification.permission;
                      setPushPermission(current);
                      if (current === "granted") {
                        setShowUnblockGuide(false);
                        if (userId) {
                          const { initializeNotifications } = await import("@/lib/notifications");
                          await initializeNotifications(userId, true);
                          setPushEnabled(true);
                        }
                        toast({ title: "Notifications Active!", description: "Push notifications are now enabled." });
                      } else {
                        toast({
                          title: "Still Blocked",
                          description: "Browser permission is still set to blocked. Please allow notifications in address bar settings.",
                          variant: "destructive",
                        });
                      }
                    }
                  }}
                  className="rounded-xl shadow-primary-action"
                >
                  Check Permission Now
                </Button>
              </div>
            </DialogContent>
          </Dialog>
          <button
            onClick={toggleBiometricLock}
            disabled={biometricBusy || (!biometricAvailable && !biometricEnabled)}
            className="flex w-full items-center justify-between gap-3 rounded-2xl bg-elevated p-4 text-left font-bold text-foreground shadow-soft disabled:cursor-not-allowed disabled:opacity-60"
          >
            <span className="flex items-center gap-3">
              <span className="grid size-10 place-items-center rounded-full bg-primary/10 text-primary"><Fingerprint className="size-5" /></span>
              <span>
                <span className="block">Fingerprint lock</span>
                <span className="mt-0.5 block text-xs font-medium text-muted-foreground">
                  {biometricAvailable || biometricEnabled ? "Require device unlock when opening the app." : "Not available on this browser/device."}
                </span>
              </span>
            </span>
            <span className={`relative h-6 w-12 shrink-0 rounded-full transition-colors ${biometricEnabled ? "bg-primary" : "bg-muted-foreground/30"}`}>
              <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-md transition-transform ${biometricEnabled ? "translate-x-6" : "translate-x-0.5"}`} />
            </span>
          </button>
          {biometricError && <p className="rounded-2xl bg-destructive/10 px-4 py-3 text-sm font-semibold text-destructive">{biometricError}</p>}
          <button onClick={() => openModal("feedback-support")} className="flex w-full items-center justify-between rounded-2xl bg-elevated p-4 font-bold text-foreground shadow-soft">
            <span className="flex items-center gap-3">
              <span className="grid size-10 place-items-center rounded-full bg-primary/10 text-primary"><MessageSquare className="size-5" /></span>
              <span className="text-left">
                <span className="block">Feedback & Support</span>
                <span className="mt-0.5 block text-xs font-medium text-muted-foreground">Report bugs or send suggestions.</span>
              </span>
            </span>
            <ChevronRight className="size-4 text-muted-foreground" />
          </button>
          <div className="pt-1">
            <button onClick={() => openModal("logout")} className="w-full rounded-full bg-destructive/15 px-4 py-3 font-bold text-destructive">Logout</button>
          </div>
        </div>
      </section>
      {/* <section className="rounded-[1.25rem] bg-card p-5 shadow-panel">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-bold text-foreground">Device security</p>
            <p className="mt-1 text-sm text-muted-foreground">Only one device can stay active at a time.</p>
          </div>
          <div className="grid size-10 place-items-center rounded-full bg-success/15 text-success">
            <ShieldCheck className="size-5" />
          </div>
        </div>
        <div className="space-y-3">
          {sessionsLoading ? (
            <div className="rounded-2xl bg-elevated p-4 text-sm font-medium text-muted-foreground">Checking devices...</div>
          ) : deviceSessions.length === 0 ? (
            <div className="rounded-2xl bg-elevated p-4 text-sm font-medium text-muted-foreground">No device session found.</div>
          ) : deviceSessions.map((item) => {
            const isCurrent = item.device_id === currentDeviceId;
            const isActive = item.active && !item.revoked_at;
            return (
              <div key={item.id} className="flex items-start gap-3 rounded-2xl bg-elevated p-4 shadow-soft">
                <div className={`mt-0.5 grid size-9 shrink-0 place-items-center rounded-full ${isActive ? "bg-success/15 text-success" : "bg-muted text-muted-foreground"}`}>
                  <Smartphone className="size-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-3">
                    <p className="truncate text-sm font-bold text-foreground">{item.device_name}{isCurrent ? " (this device)" : ""}</p>
                    <span className={`shrink-0 rounded-full px-2 py-1 text-[11px] font-bold ${isActive ? "bg-success/15 text-success" : "bg-muted text-muted-foreground"}`}>
                      {isActive ? "Active" : "Revoked"}
                    </span>
                  </div>
                  <p className="mt-1 text-xs font-medium text-muted-foreground">{item.platform || item.device_type} - Last seen {dateLabel(item.last_seen_at)}</p>
                  {!isActive && <p className="mt-1 text-xs font-semibold text-muted-foreground">{sessionReasonLabel(item.revoked_reason)}</p>}
                </div>
              </div>
            );
          })}
        </div>
      </section> */}
      <section className="rounded-[1.25rem] border border-destructive/30 bg-card p-5 shadow-panel">
        <p className="text-sm font-bold text-foreground">Danger zone</p>
        <p className="mt-1 text-sm text-muted-foreground">Delete your account and related data permanently.</p>
        <button onClick={() => openModal("delete-account")} className="mt-4 w-full rounded-full bg-destructive/15 px-4 py-3 font-bold text-destructive">Delete Account</button>
      </section>
    </main>
  );
};

const FeedbackForm = ({ userId, onSubmit, onCancel }: { userId: string; onSubmit: (payload: { type: FeedbackReportRow["type"]; title: string; description: string; priority: FeedbackReportRow["priority"]; screenshot?: File | null }) => Promise<void>; onCancel: () => void }) => {
  const { toast } = useToast();
  const [type, setType] = useState<FeedbackReportRow["type"]>("bug_report");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [critical, setCritical] = useState(false);
  const [screenshot, setScreenshot] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [reports, setReports] = useState<FeedbackReportRow[]>([]);

  useEffect(() => {
    let active = true;
    const loadReports = async () => {
      const { data, error } = await supabase
        .from("feedback_reports" as never)
        .select("id,user_id,type,title,description,screenshot_url,priority,status,device_info,app_version,admin_notes,created_at,updated_at")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(5);
      if (active && !error) setReports((data || []) as unknown as FeedbackReportRow[]);
    };
    loadReports();
    const channel = supabase
      .channel(`feedback-user-${userId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "feedback_reports", filter: `user_id=eq.${userId}` }, loadReports)
      .subscribe();
    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [userId]);

  const handleFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] || null;
    if (!file) {
      setScreenshot(null);
      return;
    }
    if (!FEEDBACK_IMAGE_EXTENSIONS[file.type]) {
      toast({ title: "Unsupported file", description: "Please upload a JPEG, PNG, or WebP screenshot.", variant: "destructive" });
      event.target.value = "";
      return;
    }
    if (file.size > 6 * MAX_FEEDBACK_IMAGE_SIZE) {
      toast({ title: "Image too large", description: "Please choose a smaller screenshot.", variant: "destructive" });
      event.target.value = "";
      return;
    }
    setScreenshot(file);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!title.trim() || !description.trim()) return;
    setSubmitting(true);
    try {
      await onSubmit({
        type,
        title: title.trim(),
        description: description.trim(),
        priority: critical ? "critical" : "medium",
        screenshot,
      });
      setTitle("");
      setDescription("");
      setScreenshot(null);
      setCritical(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="space-y-2">
        <p className="text-sm font-semibold text-foreground">Type</p>
        <div className="grid grid-cols-2 gap-2">
          {feedbackTypeOptions.map((option) => (
            <button key={option.value} type="button" onClick={() => setType(option.value)} className={`rounded-full px-3 py-2 text-xs font-bold transition-colors ${type === option.value ? "bg-primary text-primary-foreground shadow-primary-action" : "bg-elevated text-foreground"}`}>
              {option.label}
            </button>
          ))}
        </div>
      </div>
      <Field label="Title" value={title} onChange={setTitle} placeholder="Short summary" />
      <label className="block text-sm font-semibold text-foreground">
        Description
        <textarea value={description} onChange={(event) => setDescription(event.target.value.slice(0, 2000))} rows={5} className="mt-2 w-full resize-none rounded-2xl border border-input bg-background px-4 py-3 text-sm font-normal outline-none focus:ring-2 focus:ring-inset focus:ring-ring" placeholder="Tell us what happened or what you would like to see." />
        <span className="mt-1 block text-right text-xs font-medium text-muted-foreground">{description.length}/2000</span>
      </label>
      <label className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl border border-dashed border-border bg-elevated p-4 text-sm font-semibold text-foreground">
        <span className="min-w-0">
          <span className="flex items-center gap-2"><Upload className="size-4 text-primary" /> Screenshot</span>
          <span className="mt-1 block truncate text-xs font-medium text-muted-foreground">{screenshot ? screenshot.name : "Optional image, max 1 MB after compression"}</span>
        </span>
        <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handleFile} className="hidden" />
      </label>
      <label className="flex items-center justify-between rounded-2xl bg-elevated p-4 text-sm font-bold text-foreground">
        Critical issue
        <input type="checkbox" checked={critical} onChange={(event) => setCritical(event.target.checked)} className="size-4 accent-primary" />
      </label>
      {reports.length > 0 && (
        <div className="space-y-2 rounded-2xl bg-elevated p-3">
          <p className="text-xs font-bold uppercase text-muted-foreground">Recent reports</p>
          {reports.map((report) => (
            <div key={report.id} className="flex items-center justify-between gap-3 rounded-xl bg-card px-3 py-2 text-sm">
              <span className="min-w-0 truncate font-semibold text-foreground">{report.title}</span>
              <span className="shrink-0 rounded-full bg-primary/10 px-2 py-1 text-[11px] font-bold text-primary">{feedbackStatusLabel(report.status)}</span>
            </div>
          ))}
        </div>
      )}
      <div className="flex gap-2 pt-2">
        <Button type="button" variant="quiet" className="flex-1" onClick={onCancel}>Cancel</Button>
        <Button type="submit" className="flex-1" disabled={submitting || !title.trim() || !description.trim()}>{submitting ? "Sending..." : "Submit"}</Button>
      </div>
    </form>
  );
};

const ExpenseForm = ({
  userId,
  friends,
  friend,
  initialSelectedFriendIds,
  group,
  expense,
  categories,
  onCreateCategory,
  onRenameCategory,
  onDeleteCategory,
  onSubmit,
  onCancel,
}: {
  userId: string;
  friends: FriendProfile[];
  friend?: FriendProfile;
  initialSelectedFriendIds?: string[];
  group?: GroupRow;
  expense?: ExpenseRow;
  categories: ExpenseCategoryRow[];
  onCreateCategory: (scope: "personal" | "group", name: string, groupId?: string | null) => Promise<ExpenseCategoryRow>;
  onRenameCategory: (categoryId: string, name: string) => Promise<void>;
  onDeleteCategory: (categoryId: string) => Promise<void>;
  onSubmit: (payload: { expense: ExpensePayload; splits: Array<{ user_id: string; amount_owed: number }>; expenseId?: string }) => Promise<void>;
  onCancel: () => void;
}) => {
  const isEdit = Boolean(expense);
  const { toast } = useToast();
  const { profile: currentAuthProfile } = useAuth();
  const getMemberUsername = (memberUserId: string, memberProfile?: Profile | null) => {
    if (memberUserId === userId) {
      return "You";
    }
    if (memberProfile?.username) {
      return memberProfile.username.trim().replace(/^@+/, "");
    }
    return (memberProfile?.full_name || "User").replace(/^@+/, "");
  };
  const baseMembers = group
    ? group.group_members.map((member) => ({
        user_id: member.user_id,
        name: member.user_id === userId ? "You" : displayName(member.profiles),
        username: getMemberUsername(member.user_id, member.profiles),
      }))
    : [
        {
          user_id: userId,
          name: "You",
          username: getMemberUsername(userId, currentAuthProfile),
        },
        ...friends.map((item) => ({
          user_id: item.user_id,
          name: displayName(item),
          username: getMemberUsername(item.user_id, item),
        })),
      ];
  const members = [...baseMembers];
  if (expense) {
    const existingProfiles = [
      expense.paid_by
        ? {
            user_id: expense.paid_by,
            name: expense.paid_by === userId ? "You" : displayName(expense.payer_profile),
            username: getMemberUsername(expense.paid_by, expense.payer_profile),
          }
        : null,
      ...(expense.expense_splits || []).map((split) => ({
        user_id: split.user_id,
        name: split.user_id === userId ? "You" : displayName(split.profiles),
        username: getMemberUsername(split.user_id, split.profiles),
      })),
    ].filter((member): member is { user_id: string; name: string; username: string } => Boolean(member?.user_id));
    existingProfiles.forEach((member) => {
      if (!members.some((item) => item.user_id === member.user_id)) members.push(member);
    });
  }
  const initialParticipantIds = (() => {
    if (expense && (expense.expense_splits?.length || expense.group_id)) {
      return [...new Set([expense.paid_by, ...(expense.expense_splits || []).map((split) => split.user_id)].filter(Boolean))];
    }
    if (initialSelectedFriendIds && initialSelectedFriendIds.length > 0) {
      return [userId, ...initialSelectedFriendIds];
    }
    if (friend) return [userId, friend.user_id];
    if (group) return members.map((member) => member.user_id);
    return [userId];
  })();
  const initialSplitValues = (() => {
    if (!expense || !["exact", "percentage", "shares", "share"].includes(expense.split_type || "")) return {};
    const values: Record<string, string> = {};
    if (["shares", "share"].includes(expense.split_type || "")) {
      initialParticipantIds.forEach((id) => {
        values[id] = "1";
      });
      return values;
    }
    const totalOwed = (expense.expense_splits || []).reduce((sum, split) => sum + Number(split.amount_owed || 0), 0);
    (expense.expense_splits || []).forEach((split) => {
      const owed = Number(split.amount_owed || 0);
      values[split.user_id] = expense.split_type === "percentage" && expense.amount ? String(Number(((owed / expense.amount) * 100).toFixed(2))) : String(owed);
    });
    if (expense.paid_by && initialParticipantIds.includes(expense.paid_by)) {
      const payerShare = Math.max(Number(expense.amount || 0) - totalOwed, 0);
      values[expense.paid_by] = expense.split_type === "percentage" && expense.amount ? String(Number(((payerShare / expense.amount) * 100).toFixed(2))) : String(payerShare);
    }
    return values;
  })();
  const [name, setName] = useState(expense?.category || "");
  const [categoryId, setCategoryId] = useState(expense?.category_id || "");
  const [date, setDate] = useState(expense?.created_at?.split("T")[0] || new Date().toISOString().split("T")[0]);
  const [amount, setAmount] = useState(expense ? String(expense.amount) : "");
  const [note, setNote] = useState(expense?.note || "");
  const initialSplitOn = Boolean(
    group || friend || (initialSelectedFriendIds && initialSelectedFriendIds.length > 0) || expense?.expense_splits?.length
  );
  const [status, setStatus] = useState<"pending" | "cleared">(
    initialSplitOn ? "cleared" : expense ? (expense.status === "pending" ? "pending" : "cleared") : "cleared"
  );
  const [splitOn, setSplitOn] = useState(initialSplitOn);
  const [strategy, setStrategy] = useState<SplitStrategy>(
    (expense?.split_type === "share" ? "shares" : (expense?.split_type as SplitStrategy)) || "equal"
  );
  const [participants, setParticipants] = useState<string[]>(initialParticipantIds);
  const [payer, setPayer] = useState(expense?.paid_by || userId);
  const [splitValues, setSplitValues] = useState<Record<string, string>>(initialSplitValues);
  const [submitting, setSubmitting] = useState(false);
  const [autoNameCategoryId, setAutoNameCategoryId] = useState<string | null>(null);
  const [participantSearch, setParticipantSearch] = useState("");

  const totalShares = useMemo(() => {
    if (strategy !== "shares") return 0;
    return participants.reduce((sum, id) => {
      const raw = splitValues[id];
      const val = raw !== undefined && raw !== "" ? Number(raw) : 1;
      return sum + (Number.isFinite(val) && val >= 0 ? val : 1);
    }, 0);
  }, [strategy, participants, splitValues]);

  const sortedMembers = useMemo(() => {
    return [...members].sort((a, b) => {
      if (a.user_id === userId) return -1;
      if (b.user_id === userId) return 1;
      return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
    });
  }, [members, userId]);

  const parsedAmount = Number(amount);
  const hasSettlementState = Boolean(expense?.expense_splits?.some((split) => Number(split.amount_paid || 0) > 0 || split.has_paid));
  const selectedMembers = sortedMembers.filter((member) => participants.includes(member.user_id));
  const debtors = selectedMembers.filter((member) => member.user_id !== payer);
  const equalShare = participants.length ? parsedAmount / participants.length : 0;
  const scope = categoryScope(group);
  const availableCategories = scopedCategories(categories, scope, userId, group?.id || null);
  const selectedCategory = availableCategories.find((category) => category.id === categoryId);

  const filteredMembers = useMemo(() => {
    const q = participantSearch.trim().toLowerCase();
    if (!q) return sortedMembers;
    return sortedMembers.filter((m) => m.name.toLowerCase().includes(q));
  }, [sortedMembers, participantSearch]);

  const listContainerRef = useRef<HTMLDivElement>(null);
  const [canScrollDown, setCanScrollDown] = useState(false);

  const checkScroll = useCallback(() => {
    const el = listContainerRef.current;
    if (!el) return;
    setCanScrollDown(el.scrollHeight - el.scrollTop - el.clientHeight > 15);
  }, []);

  useEffect(() => {
    const t = setTimeout(checkScroll, 100);
    return () => clearTimeout(t);
  }, [filteredMembers, checkScroll]);

  const toggleParticipant = (id: string) => {
    setParticipants((prev) => {
      if (!prev.includes(id)) {
        if (strategy === "shares" && (splitValues[id] === undefined || splitValues[id] === "")) {
          setSplitValues((sPrev) => ({ ...sPrev, [id]: "1" }));
        }
        return [...prev, id];
      }
      const next = prev.filter((item) => item !== id);
      if (!next.length) return prev;
      if (id === payer && next.length) setPayer(next[0]);
      return next;
    });
  };
  const handlePayerChange = (value: string) => {
    setPayer(value);
    setParticipants((prev) => prev.includes(value) ? prev : [...prev, value]);
  };
  const toggleSplit = () => {
    setSplitOn((value) => {
      const next = !value;
      setStatus(next ? "cleared" : "pending");
      return next;
    });
  };
  const handleNameChange = (value: string) => {
    setName(value);
    setAutoNameCategoryId(null);
  };
  const handleCategoryChange = (value: string) => {
    const picked = availableCategories.find((category) => category.id === value);
    const shouldAutoFillName = !name.trim() || Boolean(autoNameCategoryId);

    setCategoryId(value);
    if (picked && shouldAutoFillName) {
      setName(picked.name);
      setAutoNameCategoryId(picked.id);
    } else if (!picked && autoNameCategoryId) {
      setName("");
      setAutoNameCategoryId(null);
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const expenseName = name.trim() || selectedCategory?.name || "";
    if (!expenseName) {
      toast({
        title: "Name required",
        description: "Please enter an expense name or choose a category.",
        variant: "destructive",
      });
      return;
    }
    if (!parsedAmount || parsedAmount <= 0) {
      toast({
        title: "Valid amount required",
        description: "Please enter an expense amount greater than 0.",
        variant: "destructive",
      });
      return;
    }
    if (submitting) return;

    const splits: Array<{ user_id: string; amount_owed: number }> = [];
    if (splitOn) {
      if (participants.length < 2) {
        toast({
          title: "Select participants",
          description: "Please select at least 2 participants to split this expense.",
          variant: "destructive",
        });
        return;
      }
      if (strategy === "equal") {
        splits.push(...allocateEqualSplitDebts(parsedAmount, participants, payer));
      } else if (strategy === "exact") {
        for (const id of participants) {
          const val = Number(splitValues[id] || 0);
          if (isNaN(val) || val < 0) {
            toast({
              title: "Invalid amount",
              description: "Amounts cannot be negative. Please enter a valid number for each person.",
              variant: "destructive",
            });
            return;
          }
        }
        const total = participants.reduce((sum, id) => sum + Number(splitValues[id] || 0), 0);
        if (total > parsedAmount + 0.05) {
          toast({
            title: "Amount sum exceeds total",
            description: `The sum of exact amounts (${money(total)}) exceeds the total expense (${money(parsedAmount)}) by ${money(total - parsedAmount)}. Please adjust.`,
            variant: "destructive",
          });
          return;
        }
        if (total < parsedAmount - 0.05) {
          toast({
            title: "Amount not fully allocated",
            description: `Total allocated is ${money(total)}, but expense amount is ${money(parsedAmount)}. You have ${money(parsedAmount - total)} remaining to allocate.`,
            variant: "destructive",
          });
          return;
        }
        participants.forEach((id) => {
          const amountOwed = Number(splitValues[id] || 0);
          if (id !== payer && amountOwed > 0) splits.push({ user_id: id, amount_owed: amountOwed });
        });
      } else if (strategy === "percentage") {
        for (const id of participants) {
          const val = Number(splitValues[id] || 0);
          if (isNaN(val) || val < 0) {
            toast({
              title: "Invalid percentage",
              description: "Percentages cannot be negative. Please enter a valid percentage for each person.",
              variant: "destructive",
            });
            return;
          }
        }
        const total = participants.reduce((sum, id) => sum + Number(splitValues[id] || 0), 0);
        if (total > 100.1) {
          toast({
            title: "Percentage exceeds 100%",
            description: `Total percentage is ${Number(total.toFixed(2))}%, which exceeds 100% by ${Number((total - 100).toFixed(2))}%. Please adjust.`,
            variant: "destructive",
          });
          return;
        }
        if (total < 99.9) {
          toast({
            title: "Percentage must equal 100%",
            description: `Total percentage is ${Number(total.toFixed(2))}%. You have ${Number((100 - total).toFixed(2))}% remaining to allocate.`,
            variant: "destructive",
          });
          return;
        }
        participants.forEach((id) => {
          const pct = Number(splitValues[id] || 0);
          if (id !== payer && pct > 0) splits.push({ user_id: id, amount_owed: Number(((parsedAmount * pct) / 100).toFixed(2)) });
        });
      } else if (strategy === "shares") {
        for (const id of participants) {
          const raw = splitValues[id] ?? "1";
          const val = raw === "" ? 1 : Number(raw);
          if (isNaN(val) || val < 0) {
            toast({
              title: "Invalid share value",
              description: "Shares cannot be negative. Please enter a valid number of shares.",
              variant: "destructive",
            });
            return;
          }
        }
        if (totalShares <= 0) {
          toast({
            title: "Invalid shares",
            description: "Total shares must be at least 1. Please assign shares to participants.",
            variant: "destructive",
          });
          return;
        }
        splits.push(...allocateSharesSplitDebts(parsedAmount, participants, payer, splitValues));
      }
    }

    setSubmitting(true);
    try {
      await onSubmit({
        expenseId: expense?.id,
        expense: {
          user_id: expense?.user_id || userId,
          paid_by: splitOn ? payer : userId,
          category: expenseName,
          category_id: categoryId || null,
          amount: parsedAmount,
          note: note.trim() || null,
          status: splitOn ? "cleared" : status,
          split_type: splitOn ? strategy : "none",
          group_id: group?.id || expense?.group_id || null,
          created_at: new Date(date).toISOString(),
        },
        splits,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const minDate = new Date();
  minDate.setMonth(minDate.getMonth() - (new Date().getDate() > 3 ? 0 : 1));
  minDate.setDate(1);
  const minExpenseDate = minDate.toISOString().split("T")[0];

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <CategoryPicker
        categories={availableCategories}
        value={categoryId}
        onChange={handleCategoryChange}
        onCreate={(categoryName) => onCreateCategory(scope, categoryName, group?.id || null)}
        onRename={onRenameCategory}
        onDelete={onDeleteCategory}
      />
      <Field label="Expense name" placeholder="Dinner, groceries..." value={name} onChange={handleNameChange} hint="Selecting a category can fill this if you leave it blank." />
      <Field label="Amount" type="number" placeholder="0" value={amount} onChange={setAmount} />
      <Field label="Date" type="date" value={date} min={minExpenseDate} max={new Date().toISOString().split("T")[0]} onChange={setDate} />
      {splitOn && (
        <label className="block text-sm font-semibold text-foreground">
          Who paid
          <div className="mt-2">
            <AppSelect value={payer} onChange={handlePayerChange} options={members.map((member) => ({ value: member.user_id, label: member.name }))} />
          </div>
        </label>
      )}
      {isEdit && hasSettlementState ? (
        <div className="rounded-2xl border border-warning/30 bg-warning/10 p-3 text-xs font-semibold text-warning">
          This expense has settlements. Editing split details is blocked until those settlements are reversed.
        </div>
      ) : null}
      {!group && !friend && (
        <label className="flex min-h-11 items-center justify-between gap-3 py-3 text-sm font-semibold text-foreground">
          <span>Split with friends</span>
          <button type="button" onClick={toggleSplit} className={`relative h-6 w-11 rounded-full transition-colors ${splitOn ? "bg-primary" : "bg-muted"}`}>
            <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-background shadow transition-all ${splitOn ? "left-5" : "left-0.5"}`} />
          </button>
        </label>
      )}
      {splitOn && (
        <div className="space-y-3 rounded-2xl border border-border bg-elevated/40 p-3.5">
          <div>
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Participants
                </p>
                <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-bold text-primary">
                  {participants.length} of {members.length}
                </span>
              </div>
            </div>

            {/* Selected Participants oval pills */}
            {selectedMembers.length > 0 && (
              <div className="mb-2.5 flex flex-wrap gap-1.5">
                {selectedMembers.map((member) => (
                  <div
                    key={member.user_id}
                    className="inline-flex items-center gap-1.5 rounded-full bg-primary/15 border border-primary/20 px-3 py-1 text-xs font-semibold text-primary"
                  >
                    <span>{member.name}</span>
                    {member.user_id !== payer && (
                      <button
                        type="button"
                        onClick={() => toggleParticipant(member.user_id)}
                        className="rounded-full p-0.5 text-primary/70 hover:bg-primary/20 hover:text-primary transition-colors"
                        title={`Remove ${member.name}`}
                      >
                        <X className="size-3" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {members.length > 5 && (
              <div className="relative mb-2">
                <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="text"
                  value={participantSearch}
                  onChange={(e) => setParticipantSearch(e.target.value)}
                  placeholder="Search friends..."
                  className="w-full rounded-xl border border-input/60 bg-background/80 py-1.5 pl-8 pr-7 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
                />
                {participantSearch && (
                  <button
                    type="button"
                    onClick={() => setParticipantSearch("")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    <X className="size-3" />
                  </button>
                )}
              </div>
            )}

            {/* WhatsApp-style Contact List (Alphabetical, Vertical Scroll) */}
            <div className="relative rounded-xl border border-input/60 bg-background/80 shadow-sm overflow-hidden">
              <div
                ref={listContainerRef}
                onScroll={checkScroll}
                className="max-h-48 overflow-y-auto overscroll-contain divide-y divide-border/40 [scrollbar-width:thin] [scrollbar-color:hsl(var(--primary)/0.35)_transparent]"
              >
                {filteredMembers.map((member) => {
                  const active = participants.includes(member.user_id);
                  return (
                    <button
                      key={member.user_id}
                      type="button"
                      onClick={() => toggleParticipant(member.user_id)}
                      className="flex w-full items-center justify-between px-3 py-2.5 text-left transition-colors hover:bg-elevated/70 active:bg-elevated"
                    >
                      <span className="truncate text-sm font-semibold text-foreground">
                        {member.name}
                      </span>
                      <div
                        className={`flex size-5 shrink-0 items-center justify-center rounded-full border transition-all ${
                          active
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-muted-foreground/40 bg-card/80"
                        }`}
                      >
                        {active && <Check className="size-3 stroke-[2.5]" />}
                      </div>
                    </button>
                  );
                })}
                {filteredMembers.length === 0 && (
                  <p className="w-full p-3 text-center text-xs text-muted-foreground">
                    No friends match &ldquo;{participantSearch}&rdquo;
                  </p>
                )}
              </div>

              {canScrollDown && (
                <div className="pointer-events-none absolute bottom-0 inset-x-0 h-8 bg-gradient-to-t from-background via-background/80 to-transparent flex items-end justify-center pb-1">
                  <span className="inline-flex items-center gap-1 rounded-full bg-card/95 px-2.5 py-0.5 text-[10px] font-semibold text-primary border border-border/40 shadow-xs backdrop-blur-xs">
                    <ChevronDown className="size-3 animate-bounce" />
                    <span>Scroll for more</span>
                  </span>
                </div>
              )}
            </div>
          </div>

          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">Strategy</p>
            <div className="grid grid-cols-2 gap-1 rounded-2xl bg-background p-1 sm:grid-cols-4 sm:rounded-full">
              {(["equal", "exact", "percentage", "shares"] as const).map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => {
                    if (strategy !== item) {
                      setStrategy(item);
                      if (item === "shares") {
                        const defaultShares: Record<string, string> = {};
                        participants.forEach((id) => {
                          defaultShares[id] = "1";
                        });
                        setSplitValues(defaultShares);
                      } else {
                        setSplitValues({});
                      }
                    }
                  }}
                  className={`rounded-xl sm:rounded-full px-2.5 py-2 text-xs font-bold capitalize transition-colors whitespace-nowrap ${
                    strategy === item
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {item === "shares" ? "Share" : item}
                </button>
              ))}
            </div>
          </div>

          {strategy === "equal" && (
            <div className="rounded-xl bg-background/80 p-3 text-xs">
              <p className="font-semibold text-foreground">
                Each pays {money(Number(equalShare || 0))}
              </p>
              <p className="mt-1 text-muted-foreground">Payer does not receive a debt row.</p>
            </div>
          )}

          {strategy === "shares" && (
            <div className="rounded-xl bg-background/80 p-3 text-xs">
              <p className="font-semibold text-foreground">
                Total: {totalShares} {totalShares === 1 ? "share" : "shares"}
                {totalShares > 0 && parsedAmount > 0 ? ` (${money(parsedAmount / totalShares)} / share)` : ""}
              </p>
              
            </div>
          )}

          {strategy === "exact" && (() => {
            const exactTotal = participants.reduce((sum, id) => sum + (Number(splitValues[id]) || 0), 0);
            const exactDiff = parsedAmount - exactTotal;
            const isOver = exactDiff < -0.05;
            const isMatched = Math.abs(exactDiff) <= 0.05;

            return (
              <div className="rounded-xl bg-background/80 p-3 text-xs">
                <div className="flex items-center justify-between">
                  <p className="font-semibold text-foreground">
                    {parsedAmount > 0 ? (
                      <>
                        Total: {money(exactTotal)} of {money(parsedAmount)}
                      </>
                    ) : (
                      "Specify exact amount for each person"
                    )}
                  </p>
                  {parsedAmount > 0 && (
                    <span
                      className={`text-[11px] font-bold ${
                        isOver
                          ? "text-destructive"
                          : isMatched
                          ? "text-foreground"
                          : "text-muted-foreground"
                      }`}
                    >
                      {isOver
                        ? `${money(-exactDiff)} over`
                        : isMatched
                        ? "Fully allocated"
                        : `${money(exactDiff)} left`}
                    </span>
                  )}
                </div>
              </div>
            );
          })()}

          {strategy === "exact" && (
            <div className="max-h-48 space-y-2 overflow-y-auto overscroll-contain pr-1">
              {selectedMembers.map((member) => {
                const memberUsername = member.user_id === userId ? "You" : (member.username || member.name).replace(/^@+/, "");

                return (
                  <label
                    key={member.user_id}
                    className="flex items-center gap-2 text-xs font-semibold text-foreground"
                  >
                    <span className="w-24 truncate">{memberUsername}</span>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={splitValues[member.user_id] || ""}
                      onChange={(event) =>
                        setSplitValues({ ...splitValues, [member.user_id]: event.target.value })
                      }
                      className="flex-1 rounded-full border border-input bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-inset focus:ring-ring"
                      placeholder="0"
                    />
                  </label>
                );
              })}
            </div>
          )}

          {strategy === "percentage" && (() => {
            const totalPct = participants.reduce((sum, id) => sum + (Number(splitValues[id]) || 0), 0);
            const pctDiff = 100 - totalPct;
            const isOver = pctDiff < -0.1;
            const isMatched = Math.abs(pctDiff) <= 0.1;

            return (
              <div className="rounded-xl bg-background/80 p-3 text-xs">
                <div className="flex items-center justify-between">
                  <p className="font-semibold text-foreground">
                    Total: {Number(totalPct.toFixed(2))}% of 100%
                  </p>
                  <span
                    className={`text-[11px] font-bold ${
                      isOver
                        ? "text-destructive"
                        : isMatched
                        ? "text-foreground"
                        : "text-muted-foreground"
                    }`}
                  >
                    {isOver
                      ? `${Number((-pctDiff).toFixed(2))}% over`
                      : isMatched
                      ? "Fully allocated"
                      : `${Number(pctDiff.toFixed(2))}% left`}
                  </span>
                </div>
              </div>
            );
          })()}

          {strategy === "percentage" && (
            <div className="max-h-48 space-y-2 overflow-y-auto overscroll-contain pr-1">
              {selectedMembers.map((member) => {
                const currentPct = splitValues[member.user_id] || "";
                const pctNum = Number(currentPct) || 0;
                const memberCalculatedAmount = parsedAmount > 0
                  ? (parsedAmount * pctNum) / 100
                  : 0;
                const memberUsername = member.user_id === userId ? "You" : (member.username || member.name).replace(/^@+/, "");

                return (
                  <div
                    key={member.user_id}
                    className="flex items-center justify-between gap-3 text-xs font-semibold text-foreground"
                  >
                    <span
                      className="min-w-0 flex-1 truncate font-medium text-foreground text-xs"
                      title={memberUsername}
                    >
                      {memberUsername}
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={currentPct}
                        onChange={(event) =>
                          setSplitValues({ ...splitValues, [member.user_id]: event.target.value })
                        }
                        className="w-16 sm:w-20 rounded-xl border border-input bg-background px-3 py-1.5 text-center text-sm font-semibold outline-none focus:ring-2 focus:ring-inset focus:ring-ring"
                        placeholder="0%"
                      />
                      <span className="min-w-[3.5rem] sm:min-w-[4.25rem] text-right text-xs font-bold text-muted-foreground shrink-0">
                        {money(memberCalculatedAmount)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {strategy === "shares" && (
            <div className="max-h-48 space-y-2 overflow-y-auto overscroll-contain pr-1">
              {selectedMembers.map((member) => {
                const currentShare = splitValues[member.user_id] ?? "1";
                const shareNum = currentShare === "" ? 1 : Math.max(0, Number(currentShare) || 0);
                const memberCalculatedAmount = totalShares > 0 && parsedAmount > 0
                  ? (parsedAmount * shareNum) / totalShares
                  : 0;
                const memberUsername = member.user_id === userId ? "You" : (member.username || member.name).replace(/^@+/, "");

                return (
                  <div
                    key={member.user_id}
                    className="flex items-center justify-between gap-3 text-xs font-semibold text-foreground"
                  >
                    <span
                      className="min-w-0 flex-1 truncate font-medium text-foreground text-xs"
                      title={memberUsername}
                    >
                      {memberUsername}
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <input
                        type="number"
                        step="1"
                        min="0"
                        value={currentShare}
                        onChange={(event) =>
                          setSplitValues({ ...splitValues, [member.user_id]: event.target.value })
                        }
                        className="w-16 sm:w-20 rounded-xl border border-input bg-background px-3 py-1.5 text-center text-sm font-semibold outline-none focus:ring-2 focus:ring-inset focus:ring-ring"
                        placeholder="1"
                      />
                      <span className="min-w-[3.5rem] sm:min-w-[4.25rem] text-right text-xs font-bold text-muted-foreground shrink-0">
                        {money(memberCalculatedAmount)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
      {!splitOn && (
        <label className="flex min-h-11 cursor-pointer items-start justify-between gap-3 py-3 text-sm font-semibold text-foreground">
          <span>
            <span className="block">Mark as pending</span>
            <span className="mt-1 block text-xs font-medium text-muted-foreground">
              Leave unchecked if already paid.
            </span>
          </span>

          <input
            type="checkbox"
            checked={status === "pending"}
            onChange={(event) =>
              setStatus(event.target.checked ? "pending" : "cleared")
            }
            className="mt-1 size-4 shrink-0 accent-primary"
          />
        </label>
      )}
      <Textarea label="Note (optional)" placeholder="Add a note" value={note} onChange={setNote} />
      <div className="flex gap-2 pt-2">
        <Button type="button" variant="quiet" className="flex-1" onClick={onCancel}>Cancel</Button>
        <Button type="submit" className="flex-1" disabled={submitting}>{submitting ? "Saving..." : isEdit ? "Save" : "Add"}</Button>
      </div>
    </form>
  );
};

const CreateGroupForm = ({ friends, group, onSubmit, onCancel }: { friends: FriendProfile[]; group?: GroupRow; onSubmit: (payload: { name: string; emoji: string; description: string; simplifyDebts?: boolean; memberIds: string[]; groupId?: string }) => Promise<void>; onCancel: () => void }) => {
  const [emoji, setEmoji] = useState(group?.emoji || "🏠");
  const [name, setName] = useState(group?.name || "");
  const [description, setDescription] = useState(group?.description || "");
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const [simplifyDebts, setSimplifyDebts] = useState<boolean>(() => group ? isGroupSimplifyEnabled(group.id, group.simplify_debts) : true);
  const [submitting, setSubmitting] = useState(false);
  return (
    <form className="space-y-3" onSubmit={async (event) => {
      event.preventDefault();
      if (!name.trim() || submitting) return;
      setSubmitting(true);
      try {
        await onSubmit({ groupId: group?.id, name: name.trim(), emoji, description: description.trim(), simplifyDebts, memberIds });
      } finally {
        setSubmitting(false);
      }
    }}>
      <div>
        <p className="mb-2 text-sm font-semibold text-foreground">Emoji</p>
        <div className="flex flex-wrap gap-2">
          {emojiChoices.map((label) => (
            <button key={label} type="button" onClick={() => setEmoji(emojiMap[label])} className={`grid size-10 place-items-center rounded-full text-xl ${emoji === emojiMap[label] ? "bg-primary shadow-primary-action" : "bg-elevated"}`}>{emojiMap[label]}</button>
          ))}
        </div>
      </div>
      <Field label="Group name" placeholder="Flat 4B" value={name} onChange={setName} />
      <Textarea label="Description" placeholder="What's this group about?" value={description} onChange={setDescription} />

      <div className="flex items-center justify-between gap-3 rounded-2xl bg-elevated p-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <Split className="size-4 text-primary shrink-0" />
            <span className="text-xs font-bold text-foreground">Simplify debts</span>
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Automatically optimize payments into the fewest transactions.
          </p>
        </div>
        <Switch
          checked={simplifyDebts}
          onCheckedChange={setSimplifyDebts}
          aria-label="Simplify group debts"
        />
      </div>
      {!group && (
        <div>
          <div className="mb-2 flex items-center justify-between">
            <p className="text-sm font-semibold text-foreground">Add members</p>
            {friends.length > 0 && (
              <span className="text-xs font-medium text-muted-foreground">
                {memberIds.length} selected
              </span>
            )}
          </div>
          {friends.length === 0 ? (
            <p className="text-xs text-muted-foreground">No friends added yet.</p>
          ) : (
            <div className="max-h-32 overflow-y-auto overscroll-contain pr-1">
              <div className="flex flex-wrap gap-2">
                {friends.map((friend) => {
                  const active = memberIds.includes(friend.user_id);
                  return (
                    <button
                      key={friend.user_id}
                      type="button"
                      onClick={() =>
                        setMemberIds(
                          active
                            ? memberIds.filter((id) => id !== friend.user_id)
                            : [...memberIds, friend.user_id]
                        )
                      }
                      className={`rounded-full px-3 py-1.5 text-xs font-bold transition-colors ${
                        active
                          ? "bg-primary text-primary-foreground shadow-sm"
                          : "bg-elevated text-foreground hover:bg-muted"
                      }`}
                    >
                      {active && <Check className="mr-1 inline size-3" />}
                      {displayName(friend)}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
      <div className="flex gap-2 pt-2"><Button type="button" variant="quiet" className="flex-1" onClick={onCancel} disabled={submitting}>Cancel</Button><Button type="submit" className="flex-1" disabled={submitting}>{submitting ? "Saving..." : group ? "Save" : "Create"}</Button></div>
    </form>
  );
};

const AddFriendForm = ({ currentUserId, friends, requests, onRequest, onCancel }: { currentUserId: string; friends: FriendProfile[]; requests: ConnectionRow[]; onRequest: (receiverId: string) => Promise<void>; onCancel: () => void }) => {
  const { toast } = useToast();
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<Profile | null>(null);
  const [unregisteredPhone, setUnregisteredPhone] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [syncingContacts, setSyncingContacts] = useState(false);
  const [contactsLoaded, setContactsLoaded] = useState(false);
  const [matchedContacts, setMatchedContacts] = useState<MatchedSpendovaContact[]>([]);
  const [unmatchedContacts, setUnmatchedContacts] = useState<UnmatchedPhoneContact[]>([]);
  const [contactFilter, setContactFilter] = useState("");
  const [sendingId, setSendingId] = useState<string | null>(null);

  const isNative = Capacitor.isNativePlatform();

  useEffect(() => {
    if (!isNative || contactsLoaded) return;
    let active = true;
    void (async () => {
      try {
        setSyncingContacts(true);
        const res = await syncAndMatchContacts();
        if (!active || !res.supported || res.permissionDenied) return;
        setMatchedContacts(res.matched);
        setUnmatchedContacts(res.unmatched);
        setContactsLoaded(true);
      } catch {
        // User can retry manually via Sync Contacts button
      } finally {
        if (active) setSyncingContacts(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [isNative]);

  const search = async () => {
    const raw = query.replace(/[\u200B-\u200F\u202A-\u202E\uFEFF\u00A0]/g, " ").trim();
    if (!raw) return;
    setSearching(true);
    setResult(null);
    setUnregisteredPhone(null);

    const normalized = normalizePhone(raw);
    if (normalized && /^[\d+\s().-]+$/.test(raw)) {
      const { data: myProfile } = await supabase
        .from("profiles")
        .select("phone")
        .eq("user_id", currentUserId)
        .maybeSingle();
      if (normalizePhone(myProfile?.phone || "") === normalized) {
        setSearching(false);
        toast({ title: "Invalid search", description: "You cannot add yourself.", variant: "destructive" });
        return;
      }

      const { data, error } = await (supabase.rpc as any)("match_spendova_contacts", {
        phone_numbers: [normalized],
      });
      setSearching(false);
      if (error || !data || data.length === 0) {
        setUnregisteredPhone(normalized);
        return;
      }
      setResult(data[0] as Profile);
      return;
    }

    const cleanUsername = raw.toLowerCase().replace(/^@/, "").replace(/[^a-z0-9_]/g, "");
    if (!cleanUsername) {
      setSearching(false);
      toast({ title: "Invalid input", description: "Enter a valid username or 10-digit mobile number.", variant: "destructive" });
      return;
    }

    const { data, error } = await supabase
      .from("profiles")
      .select("user_id, full_name, username")
      .eq("username", cleanUsername)
      .maybeSingle();
    setSearching(false);
    if (error || !data) {
      toast({ title: "Not found", description: "No user found with that username.", variant: "destructive" });
      return;
    }
    if (data.user_id === currentUserId) {
      toast({ title: "Invalid search", description: "You cannot add yourself.", variant: "destructive" });
      return;
    }
    setResult(data as Profile);
  };

  const handleSyncContacts = async () => {
    setSyncingContacts(true);
    try {
      const res = await syncAndMatchContacts();
      if (!res.supported) {
        toast({ title: "Android app required", description: "Contact sync is available in the Spendova Android app. You can still search by mobile number above." });
        return;
      }
      if (res.permissionDenied) {
        toast({ title: "Contacts permission needed", description: "Allow contacts access in Settings to find friends on Spendova.", variant: "destructive" });
        return;
      }
      setMatchedContacts(res.matched);
      setUnmatchedContacts(res.unmatched);
      setContactsLoaded(true);
    } catch (err: any) {
      console.error("Could not load contacts:", err);
      toast({
        title: "Could not load contacts",
        description: "Unable to access your contacts right now. Please check app permissions and try again.",
        variant: "destructive",
      });
    } finally {
      setSyncingContacts(false);
    }
  };

  const openWhatsAppInvite = (phone: string, name?: string) => {
    const greeting = name ? `Hey ${name}, ` : "Hey! ";
    const message = `${greeting}join me on Spendova to track expenses and split bills easily: ${SPENDOVA_WEBSITE_URL}`;
    window.open(buildWhatsAppUrl(phone, message), "_blank", "noopener,noreferrer");
  };

  const existingIds = new Set([...friends.map((friend) => friend.user_id), ...requests.map((request) => request.profiles.user_id)]);
  const filterLower = contactFilter.trim().toLowerCase();
  const filterDigits = contactFilter.replace(/\D/g, "");
  const matchesContactFilter = (name: string, phone: string, username?: string | null) => {
    if (!filterLower) return true;
    if (name.toLowerCase().includes(filterLower)) return true;
    if (username && username.toLowerCase().includes(filterLower)) return true;
    if (filterDigits && phone.replace(/\D/g, "").includes(filterDigits)) return true;
    return phone.toLowerCase().includes(filterLower);
  };
  const filteredMatched = matchedContacts.filter((c) =>
    matchesContactFilter(c.contactName, c.phone, c.username)
  );
  const filteredUnmatched = unmatchedContacts
    .filter((c) => matchesContactFilter(c.contactName, c.phone))
    .slice(0, 30);

  return (
    <div className="space-y-3">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void search();
        }}
        className="space-y-3"
      >
        <Field
          label="Search by mobile number or username"
          placeholder="e.g. 9876543210 or username"
          value={query}
          onChange={setQuery}
        />
        <Button type="submit" className="w-full" disabled={searching}>
          <Search className="size-4" />
          {searching ? "Searching..." : "Search"}
        </Button>
      </form>

      {result && (
        <div className="flex items-center justify-between gap-2 rounded-2xl bg-elevated p-3">
          <div className="min-w-0">
            <p className="truncate font-bold text-foreground">{displayName(result)}</p>
            <p className="truncate text-xs text-muted-foreground">@{result.username}</p>
          </div>
          <Button
            size="sm"
            disabled={existingIds.has(result.user_id) || result.user_id === currentUserId || sendingId === result.user_id}
            onClick={async () => {
              setSendingId(result.user_id);
              await onRequest(result.user_id);
              setSendingId(null);
            }}
          >
            <UserPlus />
            {existingIds.has(result.user_id) ? "Added" : "Send request"}
          </Button>
        </div>
      )}

      {unregisteredPhone && (
        <div className="flex items-center justify-between gap-2 rounded-2xl bg-elevated p-3">
          <div className="min-w-0">
            <p className="truncate font-bold text-foreground">{formatPhoneDisplay(unregisteredPhone)}</p>
            <p className="text-xs text-muted-foreground">Not on Spendova yet</p>
          </div>
          <Button size="sm" variant="outline" onClick={() => openWhatsAppInvite(unregisteredPhone)}>
            <Share2 className="size-3.5" />
            Invite
          </Button>
        </div>
      )}

      <div className="border-t border-border/60 pt-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">From your contacts</p>
          {isNative && (
            <Button size="sm" variant="outline" onClick={handleSyncContacts} disabled={syncingContacts} className="h-8 rounded-xl text-xs font-bold">
              <Phone className="size-3.5" />
              {syncingContacts ? "Syncing..." : contactsLoaded ? "Refresh" : "Sync Contacts"}
            </Button>
          )}
        </div>

        {!isNative && (
          <p className="rounded-2xl bg-elevated/70 p-3 text-xs font-medium text-muted-foreground">
            Search by mobile number above to add or invite friends.
          </p>
        )}

        {isNative && !contactsLoaded && (
          <div className="rounded-2xl bg-elevated/70 p-3 text-center space-y-2">
            <p className="text-xs font-medium text-muted-foreground">
              Sync your contacts to find friends on Spendova.
            </p>
            <Button size="sm" variant="quiet" onClick={handleSyncContacts} disabled={syncingContacts} className="w-full">
              <Users className="size-4" />
              {syncingContacts ? "Loading contacts..." : "Find friends from contacts"}
            </Button>
          </div>
        )}

        {contactsLoaded && (
          <div className="space-y-2.5">
            <Field label="" placeholder="Filter contacts..." value={contactFilter} onChange={setContactFilter} />
            <div className="max-h-56 space-y-2 overflow-y-auto overscroll-contain pr-0.5">
              {filteredMatched.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-success">On Spendova ({filteredMatched.length})</p>
                  {filteredMatched.map((c) => {
                    const already = existingIds.has(c.userId);
                    return (
                      <div key={c.userId} className="flex items-center justify-between gap-2 rounded-2xl bg-elevated p-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-foreground">{c.contactName}</p>
                          <p className="truncate text-xs text-muted-foreground">
                            {c.username ? `@${c.username} · ` : ""}{formatPhoneDisplay(c.phone)}
                          </p>
                        </div>
                        <Button
                          size="sm"
                          variant={c.isSelf || already ? "outline" : "default"}
                          disabled={c.isSelf || already || sendingId === c.userId}
                          onClick={async () => {
                            if (c.isSelf) return;
                            setSendingId(c.userId);
                            await onRequest(c.userId);
                            setSendingId(null);
                          }}
                          className="h-8 shrink-0 rounded-xl px-3 text-xs font-bold"
                        >
                          {c.isSelf ? (
                            "On Spendova"
                          ) : (
                            <>
                              <UserPlus className="size-3.5" />
                              {already ? "Added" : sendingId === c.userId ? "Sending..." : "Add"}
                            </>
                          )}
                        </Button>
                      </div>
                    );
                  })}
                </div>
              )}

              {filteredUnmatched.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Invite to Spendova</p>
                  {filteredUnmatched.map((c) => (
                    <div key={c.phone} className="flex items-center justify-between gap-2 rounded-2xl bg-elevated/60 p-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-foreground">{c.contactName}</p>
                        <p className="truncate text-xs text-muted-foreground">{formatPhoneDisplay(c.phone)}</p>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => openWhatsAppInvite(c.phone, c.contactName)}
                        className="h-8 shrink-0 rounded-xl px-3 text-xs font-bold"
                      >
                        <Share2 className="size-3.5" />
                        Invite
                      </Button>
                    </div>
                  ))}
                </div>
              )}

              {filteredMatched.length === 0 && filteredUnmatched.length === 0 && (
                <p className="py-3 text-center text-xs font-medium text-muted-foreground">No matching contacts found.</p>
              )}
            </div>
          </div>
        )}
      </div>

      <Button variant="quiet" className="w-full" onClick={onCancel}>Cancel</Button>
    </div>
  );
};

const PickerList = ({
  items,
  emptyText,
  onPick,
  searchPlaceholder = "Search...",
  multiSelect = false,
  onPickMultiple,
  actionButtonText = "Continue",
}: {
  items: Array<{ id: string; title: string; subtitle: string }>;
  emptyText: string;
  onPick: (id: string) => void;
  searchPlaceholder?: string;
  multiSelect?: boolean;
  onPickMultiple?: (ids: string[]) => void;
  actionButtonText?: string;
}) => {
  const [query, setQuery] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q)
    );
  }, [items, query]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleItemClick = (id: string) => {
    if (multiSelect) {
      toggleSelect(id);
    } else {
      onPick(id);
    }
  };

  return (
    <div className="space-y-3">
      {items.length > 4 && (
        <div className="relative">
          <Search className="absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={searchPlaceholder}
            autoFocus={false}
            className="w-full rounded-2xl border border-input bg-card py-2.5 pl-10 pr-9 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="size-4" />
            </button>
          )}
        </div>
      )}

      {filtered.length === 0 ? (
        <EmptyCard text={items.length === 0 ? emptyText : `No results for "${query}"`} />
      ) : (
        <div className={`${multiSelect ? "max-h-[44vh]" : "max-h-[52vh]"} space-y-2 overflow-y-auto overscroll-contain pr-1 pb-1`}>
          {filtered.map((item) => {
            const isSelected = selectedIds.includes(item.id);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleItemClick(item.id)}
                className={`flex w-full items-center justify-between rounded-2xl p-3.5 text-left shadow-soft transition-all duration-150 active:scale-[0.99] border ${
                  isSelected
                    ? "border-primary/50 bg-primary/10"
                    : "border-transparent bg-elevated hover:bg-elevated/80"
                }`}
              >
                <div className="min-w-0 pr-3">
                  <p className="truncate text-sm font-semibold text-foreground">{item.title}</p>
                  <p className="truncate text-xs text-muted-foreground">{item.subtitle}</p>
                </div>
                {multiSelect ? (
                  <div
                    className={`flex size-5 shrink-0 items-center justify-center rounded-full border transition-all ${
                      isSelected
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-muted-foreground/40 bg-card"
                    }`}
                  >
                    {isSelected && <Check className="size-3 stroke-[2.5]" />}
                  </div>
                ) : (
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                )}
              </button>
            );
          })}
        </div>
      )}

      {multiSelect && (
        <Button
          type="button"
          disabled={selectedIds.length === 0}
          onClick={() => onPickMultiple?.(selectedIds)}
          className="w-full h-11 rounded-2xl text-sm font-semibold shadow-md transition-all"
        >
          {selectedIds.length > 0
            ? `${actionButtonText} (${selectedIds.length} friend${selectedIds.length > 1 ? "s" : ""})`
            : "Select friends to continue"}
        </Button>
      )}
    </div>
  );
};

const SettleForm = ({ group, groups = [], settlement, balances, expenses = [], currentUserId, onSubmit, onCancel }: { group?: GroupRow; groups?: GroupRow[]; settlement?: SplitSettlementRow; balances: DebtBalance[]; expenses?: ExpenseRow[]; currentUserId: string; onSubmit: (payloads: SettlementPayload[], proofFile?: File | null) => Promise<void>; onCancel: () => void }) => {
  const [selectedSuggestionKeys, setSelectedSuggestionKeys] = useState<string[]>([]);
  const [showBreakdown, setShowBreakdown] = useState(false);
  const [date, setDate] = useState(settlement?.created_at?.split("T")[0] || new Date().toISOString().split("T")[0]);
  const [note, setNote] = useState(settlement?.note || "");
  const [submitting, setSubmitting] = useState(false);
  const [pendingPayloads, setPendingPayloads] = useState<SettlementPayload[] | null>(null);
  const visibleBalances = useMemo(
    () => balances.filter((balance) => balance.fromUserId === currentUserId || balance.toUserId === currentUserId),
    [balances, currentUserId],
  );

  const selectedBalances = visibleBalances.filter((balance) => selectedSuggestionKeys.includes(`${balance.fromUserId}-${balance.toUserId}-${balance.groupId || "personal"}`));
  const canSubmit = selectedBalances.length > 0 && !submitting;

  const toggleSelection = (balance: DebtBalance) => {
    const key = `${balance.fromUserId}-${balance.toUserId}-${balance.groupId || "personal"}`;
    setSelectedSuggestionKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const toggleAll = () => {
    if (selectedSuggestionKeys.length === visibleBalances.length) {
      setSelectedSuggestionKeys([]);
    } else {
      setSelectedSuggestionKeys(visibleBalances.map(b => `${b.fromUserId}-${b.toUserId}-${b.groupId || "personal"}`));
    }
  };

  useEffect(() => {
    // Clean up invalid selections if balances change
    setSelectedSuggestionKeys(prev => {
      const valid = prev.filter(k => visibleBalances.some(b => `${b.fromUserId}-${b.toUserId}-${b.groupId || "personal"}` === k));
      if (valid.length !== prev.length) return valid;
      return prev;
    });
  }, [visibleBalances]);

  const buildPayloads = (): SettlementPayload[] | null => {
    if (selectedBalances.length === 0) return null;

    return selectedBalances.map(b => ({
      settlementId: settlement?.id,
      from_user_id: b.fromUserId,
      to_user_id: b.toUserId,
      amount: b.amount,
      group_id: b.groupId || group?.id || settlement?.group_id || null,
      note: note.trim() || null,
      created_at: new Date(date).toISOString(),
    }));
  };

  return (
    <>
      <form className="space-y-4" onSubmit={async (event) => {
        event.preventDefault();
        if (selectedBalances.length === 0 || submitting) return;
        const payloads = buildPayloads();
        if (payloads && payloads.length > 0) setPendingPayloads(payloads);
      }}>
        <p className="text-sm font-semibold text-muted-foreground">
          {selectedBalances.length > 0 ? "Review settlement details and confirm." : "Choose expenses to settle."}
        </p>
        {visibleBalances.length > 0 && (
          <div className="space-y-3 rounded-2xl border border-primary/15 bg-elevated p-3 shadow-soft">
            <div className="flex items-center justify-between gap-3 px-1">
              <p className="text-xs font-bold uppercase tracking-wide text-foreground">Pending Settlements</p>
              {visibleBalances.length > 1 && (
                <button type="button" onClick={toggleAll} className="text-[11px] font-bold text-primary active:opacity-70">
                  {selectedSuggestionKeys.length === visibleBalances.length ? "Deselect all" : "Select all"}
                </button>
              )}
            </div>
            <div className="space-y-2">
              {visibleBalances.map((balance) => {
                const suggestionKey = `${balance.fromUserId}-${balance.toUserId}-${balance.groupId || "personal"}`;
                const selected = selectedSuggestionKeys.includes(suggestionKey);
                return (
                  <button
                    key={suggestionKey}
                    type="button"
                    onClick={() => toggleSelection(balance)}
                    className={`flex min-h-[64px] w-full items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-left text-sm transition-all active:scale-[0.99] ${selected ? "border-primary bg-primary/10 shadow-primary-action" : "border-border/70 bg-background hover:border-primary/40 hover:bg-primary/5"}`}
                    aria-pressed={selected}
                  >
                    <span className="min-w-0">
                      <span className="block font-black text-foreground">{balance.fromName} pay {balance.toName}</span>
                      <span className="mt-0.5 block text-xs font-semibold text-muted-foreground">{balance.contextName || (selected ? "Selected to settle" : "Tap to select")}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <span className="text-base font-black text-primary">{money(balance.amount)}</span>
                      <span className={`grid size-6 place-items-center rounded-md border-2 ${selected ? "bg-primary border-primary text-primary-foreground" : "border-primary/30 text-transparent"}`}>
                        <Check className="size-3.5" />
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
            {(() => {
              const simplifiedIds = Array.from(
                new Set(
                  [
                    ...(group && isGroupSimplifyEnabled(group.id, group.simplify_debts) ? [group.id] : []),
                    ...visibleBalances
                      .filter((b) => {
                        if (!b.groupId) return false;
                        const matched = groups.find((g) => g.id === b.groupId);
                        return isGroupSimplifyEnabled(b.groupId, matched?.simplify_debts);
                      })
                      .map((b) => b.groupId as string),
                  ]
                )
              );
              if (simplifiedIds.length === 0 || expenses.length === 0) return null;
              return (
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => setShowBreakdown((v) => !v)}
                    className="text-xs font-bold text-primary hover:underline"
                  >
                    {showBreakdown ? "Hide expense breakdown" : "View expense breakdown"}
                  </button>
                  {showBreakdown && (
                    <div className="space-y-2">
                      {simplifiedIds.map((gid) => {
                        const grp = group?.id === gid ? group : groups.find((g) => g.id === gid);
                        return (
                          <div key={gid}>
                            {!group && grp ? (
                              <p className="mt-2 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                                {grp.emoji || "👥"} {grp.name}
                              </p>
                            ) : null}
                            <SimplifiedBreakdownList
                              expenses={expenses}
                              currentUserId={currentUserId}
                              groupId={gid}
                            />
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        )}
        {selectedBalances.length > 0 ? (() => {
          let net = 0;
          let fromUserName = currentUserId;
          let toUserName = currentUserId;
          selectedBalances.forEach(b => {
            if (b.fromUserId === currentUserId) net -= b.amount;
            else net += b.amount;
            if (b.fromUserId === currentUserId) {
              fromUserName = b.fromName;
              toUserName = b.toName;
            } else {
              toUserName = b.fromName;
              fromUserName = b.toName;
            }
          });
          const isCurrentUserPaying = net <= 0;
          const absNet = Math.abs(net);
          return (
            <div className="space-y-3 rounded-2xl border border-success/20 bg-success/10 p-4">
              <div className="flex items-center gap-2">
                <span className="grid size-8 place-items-center rounded-full bg-success text-success-foreground">
                  <Check className="size-4" />
                </span>
                <div>
                  <p className="text-sm font-black text-foreground">Settlement Summary</p>
                  <p className="text-xs font-semibold text-muted-foreground">{selectedBalances.length} expenses selected</p>
                </div>
              </div>
              <div className="grid gap-2 text-sm">
                <div className="flex items-center justify-between gap-3 rounded-xl bg-background/70 px-3 py-2">
                  <span className="font-semibold text-muted-foreground">Net Amount</span>
                  <span className="font-black text-foreground">{money(absNet)}</span>
                </div>
                <div className="flex items-center justify-between gap-3 rounded-xl bg-background/70 px-3 py-2">
                  <span className="font-semibold text-muted-foreground">Payment Flow</span>
                  <span className="text-right font-black text-foreground">{isCurrentUserPaying ? fromUserName : toUserName} pay {isCurrentUserPaying ? toUserName : fromUserName}</span>
                </div>
              </div>
            </div>
          );
        })() : null}
        {settlement ? <Field label="Date" type="date" value={date} onChange={setDate} /> : null}
        <Textarea label="Note (optional)" placeholder="Paid by UPI, cash..." value={note} onChange={setNote} />
        <div className="flex gap-2 pt-2"><Button type="button" variant="quiet" className="flex-1" onClick={onCancel}>Cancel</Button><Button type="submit" className="flex-1" disabled={!canSubmit}>{submitting ? "Saving..." : selectedBalances.length > 0 ? "Confirm Settlement" : "Select expenses first"}</Button></div>
      </form>
      <PaymentProofPrompt
        open={Boolean(pendingPayloads)}
        description="Optional screenshot"
        submitting={submitting}
        onCancel={() => setPendingPayloads(null)}
        onContinue={async (file) => {
          if (!pendingPayloads || submitting) return;
          setSubmitting(true);
          try {
            await onSubmit(pendingPayloads, file);
            setPendingPayloads(null);
          } finally {
            setSubmitting(false);
          }
        }}
      />
    </>
  );
};

const ActionModal = ({
  modal,
  data,
  currentUserId,
  currentProfile,
  onClose,
  refresh,
  openModal,
}: {
  modal: ModalState;
  data: AppData;
  currentUserId: string;
  currentProfile: Profile | null;
  onClose: () => void;
  refresh: (options?: { silent?: boolean }) => Promise<void>;
  openModal: (type: ModalType, item?: string) => void;
}) => {
  const { toast } = useToast();
  const { signOut } = useAuth();
  const navigate = useNavigate();
  const actorName = displayName(currentProfile);
  const type = modal.type;
  const expense = data.expenses.find((item) => item.id === modal.item);
  const settlement = data.settlements.find((item) => item.id === modal.item);
  const group = data.groups.find((item) => item.id === modal.item) || data.groups.find((item) => item.id === expense?.group_id);
  const [memberGroupId, memberUserId] = type === "remove-group-member" && modal.item ? modal.item.split(":") : [];
  const memberGroup = memberGroupId ? data.groups.find((item) => item.id === memberGroupId) : undefined;
  const memberToRemove = memberGroup?.group_members.find((member) => member.user_id === memberUserId);
  const settlementFriendId = settlement ? (settlement.from_user_id === currentUserId ? settlement.to_user_id : settlement.from_user_id) : undefined;
  const initialFriendIds = useMemo(() => {
    if (type === "add-expense" && modal.item) {
      return modal.item.split(",").filter(Boolean);
    }
    return [];
  }, [type, modal.item]);
  const friend = data.friends.find((item) => item.user_id === (initialFriendIds[0] || modal.item)) || data.friends.find((item) => item.user_id === settlementFriendId);
  const groupExpenses = group ? data.expenses.filter((item) => item.group_id === group.id) : [];
  const balances = group
    ? (type === "settle-up"
        ? buildDebtBalances(data.expenses, data.settlements, {
            currentUserId,
            groupId: group.id,
            simplifyDebts: isGroupSimplifyEnabled(group.id, group.simplify_debts),
          })
        : computeGroupBalances(data.expenses, data.settlements, group, currentUserId))
    : [];
  const friendBalances = useMemo(() => {
    const targetId = friend?.user_id || (type === "settle-up" && !group ? modal.item : undefined);
    if (!targetId) return [];

    // 1. Fetch personal balances (pairwise netting, personal splits are never group-simplified)
    const personalBalances = buildDebtBalances(data.expenses, data.settlements, {
      currentUserId,
      friendId: targetId,
      groupId: null,
      simplifyDebts: false,
    }).map(b => ({ ...b, groupId: null, contextName: "Personal split" }));

    // 2. Fetch group balances for all shared groups (respecting each group's simplify setting)
    const sharedGroups = data.groups.filter(g => g.group_members.some(m => m.user_id === targetId));
    const groupBalances = sharedGroups.flatMap(g =>
      buildDebtBalances(data.expenses, data.settlements, {
        currentUserId,
        friendId: targetId,
        groupId: g.id,
        simplifyDebts: isGroupSimplifyEnabled(g.id, g.simplify_debts),
      }).map(b => ({ ...b, groupId: g.id, contextName: `${g.name} split` }))
    );

    return [...personalBalances, ...groupBalances].filter(b => b.amount > 0.009);
  }, [friend, type, group, modal.item, data.expenses, data.settlements, data.groups, currentUserId]);

  const title =
    type === "add-expense" ? "Add expense" :
      type === "group-expense" ? `Add expense - ${group?.name || ""}` :
        type === "chart-details" ? "Spending details" :
          type === "expense-summary" ? (expense?.category || "Expense summary") :
            type === "edit-expense" ? "Edit expense" :
            type === "delete-expense" ? "Delete expense" :
              type === "clear-expense" ? "Mark as cleared" :
                type === "create-group" ? "Create group" :
                  type === "choose-friend-expense" ? "Choose friend" :
                    type === "choose-group-expense" ? "Choose group" :
                      type === "edit-group" ? "Edit group" :
                        type === "delete-group" ? "Delete group" :
                          type === "leave-group" ? "Leave group" :
                            type === "remove-group-member" ? "Member actions" :
                              type === "invite-members" ? "Invite members" :
                                type === "group-details" ? group?.name || "Group details" :
                                  type === "friend-details" ? `${displayName(friend)} details` :
                                    type === "add-friend" ? "Add friend" :
                                      type === "remove-friend" ? "Remove friend" :
                                        type === "friend-requests" ? "Friend requests" :
                                          type === "settle-up" ? `Settle up - ${group?.name || (friend ? displayName(friend) : (friendBalances.length > 0 ? (friendBalances[0].fromUserId === currentUserId ? friendBalances[0].toName : friendBalances[0].fromName) : ""))}` :
                                            type === "logout" ? "Logout" :
                                              type === "delete-account" ? "Delete Account" :
                                                type === "feedback-support" ? "Feedback & Support" :
                                                  type === "notifications" ? "Notifications" : "Saved";

  const closeAndRefresh = async () => {
    await refresh();
    onClose();
  };
  const closeRefreshAndReturnToSplitList = async (subTab: "friends" | "groups") => {
    safeStorage.setItem("spendova-split-tab", subTab);
    await refresh();
    onClose();
    navigate("/split", { replace: true });
  };
  const { createCategory, renameCategory, deleteCategory } = useExpenseCategories(
    currentUserId,
    () => { void refresh({ silent: true }); }
  );

  useEffect(() => {
    if (type !== "notifications") return;
    const unreadIds = data.notifications.filter((item) => !item.is_read).map((item) => item.id);
    if (!unreadIds.length) return;
    supabase
      .from("notifications" as never)
      .update({ is_read: true } as never)
      .in("id", unreadIds as never)
      .then(({ error }) => {
        if (error) console.warn("Could not mark notifications as read", error);
        else void refresh({ silent: true });
      });
  }, [data.notifications, refresh, type]);

  const submitFeedback = async (payload: { type: FeedbackReportRow["type"]; title: string; description: string; priority: FeedbackReportRow["priority"]; screenshot?: File | null }) => {
    let uploadedScreenshotPath: string | null = null;
    try {
      let screenshotPath: string | null = null;
      if (payload.screenshot) {
        const blob = await compressFeedbackImage(payload.screenshot);
        if (blob.size > MAX_FEEDBACK_IMAGE_SIZE) throw new Error("Image must be under 1 MB.");
        const extension = getFeedbackImageExtension(blob);
        if (!extension) throw new Error("Please upload a JPEG, PNG, or WebP screenshot.");
        const randomId = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
        const path = `${currentUserId}/${randomId}.${extension}`;
        try {
          const { error: uploadError } = await supabase.storage.from("feedback-screenshots").upload(path, blob, {
            contentType: blob.type,
            upsert: false,
          });
          if (uploadError) throw new FeedbackScreenshotUploadError(uploadError.message);
        } catch (error) {
          if (error instanceof FeedbackScreenshotUploadError) throw error;
          throw new FeedbackScreenshotUploadError(error instanceof Error ? error.message : "Unknown upload error.");
        }
        screenshotPath = path;
        uploadedScreenshotPath = path;
      }

      const { data: createdReport, error } = await supabase.from("feedback_reports" as never).insert({
        user_id: currentUserId,
        type: payload.type,
        title: payload.title,
        description: payload.description,
        screenshot_url: screenshotPath,
        priority: payload.priority,
        status: "open",
        device_info: getDeviceInfo(),
        app_version: APP_VERSION,
      } as never).select("id").single();
      if (error) throw error;
      if ((createdReport as { id?: string } | null)?.id) {
        void supabase.functions.invoke("feedback-ticket-email", {
          body: { mode: "created", reportId: (createdReport as { id: string }).id },
        }).then(({ error: emailError }) => {
          if (emailError) console.warn("Could not send feedback admin email", emailError);
        });
      }
      toast({ title: "Thank you!", description: "Your feedback has been sent." });
      onClose();
    } catch (error) {
      if (uploadedScreenshotPath) {
        try {
          const { error: cleanupError } = await supabase.storage.from("feedback-screenshots").remove([uploadedScreenshotPath]);
          if (cleanupError) console.warn("Could not clean up feedback screenshot after failed submission", cleanupError);
        } catch (cleanupError) {
          console.warn("Could not clean up feedback screenshot after failed submission", cleanupError);
        }
      }
      const screenshotUploadFailed = error instanceof FeedbackScreenshotUploadError;
      const message = screenshotUploadFailed ? getFeedbackScreenshotUploadMessage(error) : getFriendlyErrorMessage(error, "feedback");
      toast({ title: screenshotUploadFailed ? "Screenshot upload failed" : "Feedback failed", description: message, variant: "destructive" });
      throw error;
    }
  };

  const saveExpense = async ({ expense: payload, splits, expenseId }: { expense: ExpensePayload; splits: Array<{ user_id: string; amount_owed: number }>; expenseId?: string }) => {
    try {
      const selectedGroup = payload.group_id ? data.groups.find((item) => item.id === payload.group_id) : undefined;
      const splitDebtorIds = splits.filter((s) => Number(s.amount_owed || 0) > 0).map((s) => s.user_id);
      const splitParticipantIds = [
        ...(payload.paid_by ? [payload.paid_by] : []),
        ...splitDebtorIds,
      ];
      const sharedRecipients = splits.length
        ? splitParticipantIds
        : payload.group_id
          ? selectedGroup?.group_members.map((member) => member.user_id) || []
          : splits.map((split) => split.user_id);
      const expenseName = payload.category || "Expense";
      if (expenseId) {
        const hasSettlementState = Boolean(
          expense?.expense_splits?.some((split) => Number(split.amount_paid || 0) > 0 || split.has_paid) ||
          data.settlements.some((item) => item.expense_id === expenseId)
        );
        if (hasSettlementState) {
          throw new Error("This expense has settlements. Reverse or delete its settlements before editing split details.");
        }
        const { error } = await supabase.from("expenses").update(payload).eq("id", expenseId);
        if (error) throw error;
        await supabase.from("expense_splits").delete().eq("expense_id", expenseId);
        if (splits.length) {
          const { error: splitError } = await supabase.from("expense_splits").insert(splits.map((split) => ({ ...split, expense_id: expenseId, amount_paid: 0, has_paid: false })));
          if (splitError) throw splitError;
        }
        if (splits.length || payload.group_id) {
          notifySharedAction({
            type: payload.group_id ? "group_expense_updated" : "split_expense_updated",
            recipients: sharedRecipients,
            title: payload.group_id ? "Group expense updated" : "Split expense updated",
            message: payload.group_id
              ? `${actorName} updated ${expenseName} expense in ${selectedGroup?.name || "your group"}.`
              : `${actorName} updated ${expenseName} expense from Friends split.`,
            entity_type: "expense",
            entity_id: expenseId,
            amount: payload.amount,
            expense_name: expenseName,
            group_name: selectedGroup?.name,
          });
        }
      } else {
        const { data: inserted, error } = await supabase.from("expenses").insert(payload).select("id").single();
        if (error || !inserted) throw error;
        if (splits.length) {
          const { error: splitError } = await supabase.from("expense_splits").insert(splits.map((split) => ({ ...split, expense_id: inserted.id, amount_paid: 0, has_paid: false })));
          if (splitError) throw splitError;
        }
        if (splits.length || payload.group_id) {
          notifySharedAction({
            type: payload.group_id ? "group_expense_added" : "split_expense_added",
            recipients: sharedRecipients,
            title: payload.group_id ? "New group expense" : "New split expense",
            message: payload.group_id
              ? `${actorName} added ${expenseName} expense in ${selectedGroup?.name || "your group"}.`
              : `${actorName} added ${expenseName} expense to Friends split.`,
            entity_type: "expense",
            entity_id: inserted.id,
            amount: payload.amount,
            expense_name: expenseName,
            group_name: selectedGroup?.name,
          });
        }
      }
      toast({ title: "Expense saved", description: "Balances and history were updated." });
      await closeAndRefresh();
    } catch (error) {
      toast({ title: "Save failed", description: getFriendlyErrorMessage(error, "expense"), variant: "destructive" });
      throw error;
    }
  };

  const deleteExpense = async () => {
    if (!expense) return;
    const deleteGroup = expense.group_id ? data.groups.find((item) => item.id === expense.group_id) : undefined;
    const deleteDebtorIds = (expense.expense_splits || []).filter((s) => Number(s.amount_owed || 0) > 0).map((split) => split.user_id);
    const deleteRecipients = (expense.expense_splits && expense.expense_splits.length > 0)
      ? [expense.paid_by, ...deleteDebtorIds].filter(Boolean)
      : expense.group_id
        ? deleteGroup?.group_members.map((member) => member.user_id) || []
        : [expense.paid_by];
    const deleteExpenseName = expense.category || "Expense";
    const { error: settlementError } = await supabase.from("split_settlements" as never).delete().eq("expense_id", expense.id);
    if (settlementError) {
      toast({ title: "Delete failed", description: getFriendlyErrorMessage(settlementError, "delete"), variant: "destructive" });
      return;
    }
    const { error: splitError } = await supabase.from("expense_splits").delete().eq("expense_id", expense.id);
    if (splitError) {
      toast({ title: "Delete failed", description: getFriendlyErrorMessage(splitError, "delete"), variant: "destructive" });
      return;
    }
    const { error } = await supabase.from("expenses").delete().eq("id", expense.id);
    if (error) {
      toast({ title: "Delete failed", description: getFriendlyErrorMessage(error, "delete"), variant: "destructive" });
    } else {
      if (!isPersonalOnlyExpense(expense)) {
        notifySharedAction({
          type: expense.group_id ? "group_expense_deleted" : "split_expense_deleted",
          recipients: deleteRecipients,
          title: expense.group_id ? "Group expense deleted" : "Split expense deleted",
          message: expense.group_id
            ? `${actorName} deleted ${deleteExpenseName} expense from ${deleteGroup?.name || "your group"}.`
            : `${actorName} deleted ${deleteExpenseName} expense from Friends split.`,
          entity_type: "expense",
          entity_id: expense.id,
          amount: expense.amount,
          expense_name: deleteExpenseName,
          group_name: deleteGroup?.name,
        });
      }
      toast({ title: "Expense deleted", description: "Balances were updated for everyone involved." });
      await closeAndRefresh();
    }
  };

  const saveSettlement = async (payloads: SettlementPayload[], proofFile?: File | null) => {
    if (!payloads || payloads.length === 0) return;

    let proofPath: string | null = null;
    let proofUploaded = false;

    try {
      if (proofFile) {
        proofPath = await uploadPaymentProof(currentUserId, payloads[0].group_id || "friend-settlement", proofFile);
        proofUploaded = true;
      }

      let firstSettlementId: string | null = null;

      for (let i = 0; i < payloads.length; i++) {
        const payload = payloads[i];
        const { data: settlementId, error } = await supabase.rpc("record_split_settlement" as never, {
          p_from_user_id: payload.from_user_id,
          p_to_user_id: payload.to_user_id,
          p_amount: payload.amount,
          p_group_id: payload.group_id || null,
          p_expense_id: null,
          p_note: payload.note || null,
        } as never);

        if (error) {
          throw error;
        }

        if (i === 0 && settlementId) {
          firstSettlementId = settlementId;
        }

        // If this was a simplified group settlement (initiated by either payer or receiver),
        // update any indirect chain splits in the group in one parallel batch:
        if (payload.group_id) {
          const groupObj = data.groups.find((g) => g.id === payload.group_id);
          const isSimplified = isGroupSimplifyEnabled(payload.group_id, groupObj?.simplify_debts);
          if (isSimplified) {
            const groupExp = data.expenses.filter((e) => e.group_id === payload.group_id);
            const plannedUpdates = planSimplifiedGroupSettlementWrites(
              groupExp,
              payload.from_user_id,
              payload.to_user_id,
              payload.amount
            );

            if (plannedUpdates.length > 0) {
              const results = await Promise.all(
                plannedUpdates.map((u) =>
                  supabase.from("expense_splits").update({
                    amount_paid: u.amount_paid,
                    has_paid: u.has_paid,
                  } as never).eq("id", u.id)
                )
              );
              const failed = results.find((r) => r?.error);
              if (failed?.error) throw failed.error;
            }
          }
        }

        notifySharedAction({
          type: payload.group_id ? "group_settled" : "split_settled",
          recipients: [payload.from_user_id, payload.to_user_id],
          title: payload.group_id ? "Group settlement completed" : "Split settled",
          message: `${actorName} recorded a ${money(payload.amount)} settlement.`,
          entity_type: "settlement",
          entity_id: null,
          amount: payload.amount,
          group_name: payload.group_id ? data.groups.find((item) => item.id === payload.group_id)?.name : null,
        });
      }

      if (proofPath && firstSettlementId) {
        try {
          await attachPaymentProofToSettlement(firstSettlementId, proofPath);
        } catch (proofError) {
          await removeUploadedPaymentProof(proofPath);
          proofPath = null;
          toast({ title: "Proof was not saved", description: getPaymentProofErrorMessage(proofError), variant: "destructive" });
        }
      }
    } catch (error) {
      if (proofPath) await removeUploadedPaymentProof(proofPath);
      const isProofError = proofFile && !proofUploaded;
      toast({ title: isProofError ? "Proof upload failed" : "Settlement failed", description: isProofError ? getPaymentProofErrorMessage(error) : getFriendlyErrorMessage(error, "settlement"), variant: "destructive" });
      throw error;
    }

    toast({ title: payloads.length > 1 ? "Settlements saved" : "Settlement saved", description: "Balances were updated." });
    onClose();
    void refresh({ silent: true });
  };

  const clearExpense = async () => {
    if (!expense) return;
    if (!isPersonalOnlyExpense(expense)) {
      toast({ title: "Cannot clear here", description: "Split and group expenses must be settled from the Split page.", variant: "destructive" });
      return;
    }
    const { error } = await supabase.from("expenses").update({ status: "cleared" }).eq("id", expense.id);
    if (error) toast({ title: "Update failed", description: getFriendlyErrorMessage(error, "expense"), variant: "destructive" });
    else {
      const splitUpdates = await Promise.all((expense.expense_splits || []).map((split) => supabase.from("expense_splits").update({ has_paid: true, amount_paid: split.amount_owed }).eq("id", split.id)));
      const splitError = splitUpdates.find((result) => result.error)?.error;
      if (splitError) toast({ title: "Split update failed", description: getFriendlyErrorMessage(splitError, "expense"), variant: "destructive" });
      else await closeAndRefresh();
    }
  };

  const saveGroup = async (payload: { name: string; emoji: string; description: string; simplifyDebts?: boolean; memberIds: string[]; groupId?: string }) => {
    if (payload.groupId) {
      const existingGroup = data.groups.find((item) => item.id === payload.groupId);
      if (existingGroup && existingGroup.created_by !== currentUserId) {
        toast({ title: "Update failed", description: "Only the group owner can edit this group.", variant: "destructive" });
        return;
      }
      const { error } = await supabase.from("groups").update({
        name: payload.name,
        emoji: payload.emoji,
        description: payload.description || null,
        simplify_debts: payload.simplifyDebts ?? true,
      } as never).eq("id", payload.groupId);
      if (error) throw error;
      setGroupSimplifyEnabled(payload.groupId, payload.simplifyDebts ?? true);
      toast({ title: "Group updated" });
    } else {
      const { data: inserted, error } = await supabase.from("groups").insert({
        name: payload.name,
        emoji: payload.emoji,
        description: payload.description || null,
        created_by: currentUserId,
        simplify_debts: payload.simplifyDebts ?? true,
      } as never).select("id").single();
      if (error || !inserted) throw error;
      setGroupSimplifyEnabled(inserted.id, payload.simplifyDebts ?? true);
      const members = [{ group_id: inserted.id, user_id: currentUserId }, ...payload.memberIds.map((user_id) => ({ group_id: inserted.id, user_id }))];
      const { error: memberError } = await supabase.from("group_members").insert(members);
      if (memberError) throw memberError;
      notifySharedAction({
        type: "group_created_user_added",
        recipients: payload.memberIds,
        title: "Added to a new group",
        message: `${actorName} added you to ${payload.name}.`,
        entity_type: "group",
        entity_id: inserted.id,
        group_name: payload.name,
      });
      toast({ title: "Group created" });
    }
    await closeAndRefresh();
  };

  const sendInvite = async (email: string) => {
    if (!group || !email.trim()) return;
    const { data: inviteResult, error } = await supabase.functions.invoke("send-invite", { body: { email: email.trim().toLowerCase(), group_id: group.id, group_name: group.name, inviter_name: "A friend" } });
    if (error) toast({ title: "Invite failed", description: getFriendlyErrorMessage(error, "invite"), variant: "destructive" });
    else {
      if (inviteResult && inviteResult.emailSent === false) toast({ title: "Invite link created", description: "Email could not be sent. Copy the invite link manually." });
      else toast({ title: "Invite sent" });
      await closeAndRefresh();
    }
  };

  const addMemberByUsername = async (username: string) => {
    if (!group) return false;
    const cleanUsername = username.trim().replace(/^@/, "").toLowerCase();
    if (!cleanUsername) return false;

    const { data: foundUser, error: lookupError } = await supabase
      .from("profiles")
      .select("user_id, full_name, username")
      .eq("username", cleanUsername)
      .maybeSingle();
    if (lookupError) {
      toast({ title: "Add member failed", description: getFriendlyErrorMessage(lookupError, "group"), variant: "destructive" });
      return false;
    }
    if (!foundUser) {
      toast({ title: "User not found", description: "No account matches that username.", variant: "destructive" });
      return false;
    }
    if (foundUser.user_id === currentUserId) {
      toast({ title: "Cannot add yourself", description: "You are already in this group.", variant: "destructive" });
      return false;
    }
    if (group.group_members.some((member) => member.user_id === foundUser.user_id)) {
      toast({ title: "User already in group", description: `${displayName(foundUser)} is already a member.`, variant: "destructive" });
      return false;
    }
    const { error } = await supabase.from("group_members").insert({ group_id: group.id, user_id: foundUser.user_id });
    if (error) {
      toast({ title: "Add member failed", description: getFriendlyErrorMessage(error, "group"), variant: "destructive" });
      return false;
    }
    notifySharedAction({
      type: "group_user_added",
      recipients: [foundUser.user_id],
      title: "Added to group",
      message: `${actorName} added you to ${group.name}.`,
      entity_type: "group",
      entity_id: group.id,
      group_name: group.name,
    });
    toast({ title: "Member added successfully", description: `${displayName(foundUser)} was added to ${group.name}.` });
    await closeAndRefresh();
    return true;
  };

  const removeGroupMember = async () => {
    if (!memberGroup || !memberToRemove) return;
    if (memberGroup.created_by !== currentUserId) {
      toast({ title: "Remove failed", description: "Only the group owner can remove members.", variant: "destructive" });
      return;
    }
    if (memberToRemove.user_id === memberGroup.created_by) {
      toast({ title: "Remove failed", description: "The group owner cannot be removed.", variant: "destructive" });
      return;
    }
    const { error } = await supabase.from("group_members").delete().eq("group_id", memberGroup.id).eq("user_id", memberToRemove.user_id);
    if (error) {
      toast({ title: "Remove failed", description: getFriendlyErrorMessage(error, "group"), variant: "destructive" });
      return;
    }
    notifySharedAction({
      type: "group_user_removed",
      recipients: [memberToRemove.user_id],
      title: "Removed from group",
      message: `${actorName} removed you from ${memberGroup.name}.`,
      entity_type: "group",
      entity_id: memberGroup.id,
      group_name: memberGroup.name,
    });
    toast({ title: "Member removed", description: `${displayName(memberToRemove.profiles)} was removed from the group.` });
    await closeAndRefresh();
  };

  const makeGroupAdmin = async () => {
    if (!memberGroup || !memberToRemove) return;
    if (memberGroup.created_by !== currentUserId) {
      toast({ title: "Admin transfer failed", description: "Only the current group admin can make another member admin.", variant: "destructive" });
      return;
    }
    if (memberToRemove.user_id === currentUserId) {
      toast({ title: "Admin transfer failed", description: "You are already the group admin.", variant: "destructive" });
      return;
    }
    const { error } = await supabase.rpc("transfer_group_admin" as never, {
      p_group_id: memberGroup.id,
      p_new_admin_user_id: memberToRemove.user_id,
    } as never);
    if (error) {
      toast({ title: "Admin transfer failed", description: getFriendlyErrorMessage(error, "group"), variant: "destructive" });
      return;
    }
    notifySharedAction({
      type: "group_user_added",
      recipients: [memberToRemove.user_id],
      title: "You are now group admin",
      message: `${actorName} made you admin of ${memberGroup.name}.`,
      entity_type: "group",
      entity_id: memberGroup.id,
      group_name: memberGroup.name,
    });
    toast({ title: "Admin updated", description: `${displayName(memberToRemove.profiles)} is now admin of ${memberGroup.name}.` });
    await closeAndRefresh();
  };

  const leaveGroup = async () => {
    if (!group) return;

    if (group.created_by === currentUserId) {
      if (group.group_members.length > 1) {
        toast({ title: "Cannot leave group", description: "Make someone group admin before leaving.", variant: "destructive" });
        return;
      } else {
        // Admin is the only member left, so delete the group entirely
        const { error } = await supabase.from("groups").delete().eq("id", group.id);
        if (error) {
          toast({ title: "Leave failed", description: getFriendlyErrorMessage(error, "group"), variant: "destructive" });
          return;
        }
        toast({ title: "Left group", description: `You left ${group.name}. The empty group was deleted.` });
        await closeRefreshAndReturnToSplitList("groups");
        return;
      }
    }

    const { error } = await supabase.from("group_members").delete().eq("group_id", group.id).eq("user_id", currentUserId);
    if (error) {
      toast({ title: "Leave failed", description: getFriendlyErrorMessage(error, "group"), variant: "destructive" });
      return;
    }
    toast({ title: "Left group", description: `You left ${group.name}.` });
    await closeRefreshAndReturnToSplitList("groups");
  };

  const deleteAccount = async () => {
    const { error } = await supabase.functions.invoke("delete-account");
    if (error) {
      toast({ title: "Delete failed", description: getFriendlyErrorMessage(error, "delete"), variant: "destructive" });
      return;
    }
    toast({ title: "Account deleted", description: "Your account and related data were deleted." });
    await supabase.auth.signOut();
    onClose();
    navigate("/login", { replace: true });
  };

  if (type === "universal-add") return null;

  if (type === "ledger-expense-drawer" && modal.item) {
    const ledger = data.ledgers.find((l) => l.id === modal.item);
    if (!ledger) return null;
    return (
      <LedgerAddExpenseDrawer
        open={true}
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        ledger={ledger}
        currentUserId={currentUserId}
        onSuccess={async () => {
          await closeAndRefresh();
        }}
        members={ledger.ledger_members}
      />
    );
  }

  return (
    <Dialog open={type !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent onOpenAutoFocus={(e) => e.preventDefault()} className="grid max-h-[calc(100svh_-_env(safe-area-inset-top)_-_env(safe-area-inset-bottom)_-_2.75rem)] max-h-[calc(100dvh_-_env(safe-area-inset-top)_-_env(safe-area-inset-bottom)_-_2.75rem)] w-[calc(100vw_-_1.5rem)] max-w-[calc(100vw_-_1.5rem)] grid-rows-[auto,minmax(0,1fr)] gap-4 overflow-hidden rounded-[1.25rem] border-border bg-card p-4 shadow-panel sm:w-full sm:max-w-md sm:p-6">
        <DialogHeader className="min-w-0 pr-6">
          <DialogTitle className="text-foreground">{title}</DialogTitle>
          <DialogDescription>{type === "notifications" ? "Pending settlements, invites, and recent activity." : type === "feedback-support" ? "Send feedback, bugs, or suggestions." : type === "remove-group-member" ? "Select an action for this member." : type === "expense-summary" ? "Expense details and split breakdown." : type === "saved" ? `${modal.item ?? "Action"} saved.` : "Complete the fields below."}</DialogDescription>
        </DialogHeader>

        <div className="spendova-modal-body min-h-0 overflow-y-auto overflow-x-visible overscroll-contain">
          {(type === "add-expense" || type === "group-expense" || type === "edit-expense") && (
            <ExpenseForm userId={currentUserId} friends={data.friends} friend={type === "add-expense" ? friend : undefined} initialSelectedFriendIds={initialFriendIds} group={type === "group-expense" || type === "edit-expense" ? group : undefined} expense={type === "edit-expense" ? expense : undefined} categories={data.categories} onCreateCategory={createCategory} onRenameCategory={renameCategory} onDeleteCategory={deleteCategory} onSubmit={saveExpense} onCancel={onClose} />
          )}
          {type === "feedback-support" && <FeedbackForm userId={currentUserId} onSubmit={submitFeedback} onCancel={onClose} />}

          {type === "choose-friend-expense" && (
            <PickerList
              items={[...data.friends]
                .sort((a, b) => displayName(a).localeCompare(displayName(b), undefined, { sensitivity: "base" }))
                .map((item) => ({ id: item.user_id, title: displayName(item), subtitle: `@${item.username || "user"}` }))}
              emptyText="Add friends to start splitting expenses"
              searchPlaceholder="Search friends by name or username..."
              multiSelect={true}
              actionButtonText="Continue"
              onPick={(id) => openModal("add-expense", id)}
              onPickMultiple={(ids) => openModal("add-expense", ids.join(","))}
            />
          )}
          {type === "choose-group-expense" && (
            <PickerList
              items={[...data.groups]
                .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }))
                .map((item) => ({ id: item.id, title: item.name, subtitle: `${item.group_members.length} members` }))}
              emptyText="Create a group to split shared expenses"
              searchPlaceholder="Search groups..."
              onPick={(id) => openModal("group-expense", id)}
            />
          )}
          {type === "choose-ledger-expense" && (
            <PickerList
              items={[...data.ledgers]
                .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }))
                .map((item) => ({ id: item.id, title: item.name, subtitle: item.ledger_type === "shared" ? "Shared Budget" : "Personal Budget" }))}
              emptyText="Create a ledger to track expenses"
              searchPlaceholder="Search ledgers..."
              onPick={(id) => openModal("ledger-expense-drawer", id)}
            />
          )}
          {(type === "create-group" || type === "edit-group") && <CreateGroupForm friends={data.friends} group={type === "edit-group" ? group : undefined} onSubmit={saveGroup} onCancel={onClose} />}

          {type === "group-details" && group && (
            <div className="space-y-3">
              <div className="rounded-2xl bg-elevated p-4 text-sm"><p className="font-semibold text-foreground">Balance: {money(groupExpenses.reduce((sum, item) => sum + item.amount, 0))}</p><p className="mt-1 text-muted-foreground">{group.group_members.length} active members - Latest: {groupExpenses[0]?.category || "None"}</p></div>
              <div className="space-y-2">
                {group.group_members.map((member) => {
                  const isFriend = data.friends.some(f => f.user_id === member.user_id);
                  const isPending = data.outgoingRequests.some(r => r.receiver_id === member.user_id) || data.incomingRequests.some(r => r.requester_id === member.user_id);
                  return (
                    <div key={member.user_id} className="flex items-center justify-between rounded-2xl bg-elevated p-3 text-sm">
                      <span className="font-semibold text-foreground">{member.user_id === currentUserId ? "You" : displayName(member.profiles)}</span>
                      <div className="flex items-center gap-3">
                        {member.user_id !== currentUserId && !isFriend && !isPending && (
                          <button
                            onClick={async () => {
                              const { data: connection, error } = await supabase.from("connections").insert({ requester_id: currentUserId, receiver_id: member.user_id, status: "pending" }).select("id").single();
                              if (error) {
                                toast({ title: getFriendlyErrorTitle(error, "friend"), description: getFriendlyErrorMessage(error, "friend"), variant: "destructive" });
                              } else {
                                notifySharedAction({ type: "friend_request_received", recipients: [member.user_id], title: "New friend request", message: `${actorName} sent you a friend request.`, entity_type: "connection", entity_id: connection?.id || null });
                                toast({ title: "Friend request sent" });
                                await closeAndRefresh();
                              }
                            }}
                            className="flex items-center gap-1 text-xs font-bold text-primary"
                          >
                            <UserPlus className="size-3.5" /> Add Friend
                          </button>
                        )}
                        {group.created_by === currentUserId && member.user_id !== currentUserId && member.user_id !== group.created_by ? (
                          <button onClick={() => openModal("remove-group-member", `${group.id}:${member.user_id}`)} className="text-xs font-bold text-primary">Manage</button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="space-y-2">
                {groupExpenses.map((item) => (
                  <div key={item.id} className="flex items-center justify-between rounded-2xl bg-elevated p-3 text-sm">
                    <span className="font-semibold text-foreground">{item.category}</span>
                    <span className="font-bold">{money(item.amount)}</span>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {group.created_by === currentUserId ? <Button variant="quiet" onClick={() => openModal("edit-group", group.id)}><Pencil />Edit</Button> : null}
                <Button variant="destructive" onClick={() => openModal("leave-group", group.id)}><UserMinus />Leave</Button>
                {group.created_by === currentUserId ? <Button variant="destructive" onClick={() => openModal("delete-group", group.id)}><Trash2 />Delete</Button> : null}
              </div>
            </div>
          )}

          {type === "invite-members" && group && <InviteMembers group={group} invites={data.groupInvites[group.id] || []} currentUserId={currentUserId} onInvite={sendInvite} onAddByUsername={addMemberByUsername} />}
          {type === "add-friend" && <AddFriendForm currentUserId={currentUserId} friends={data.friends} requests={[...data.incomingRequests, ...data.outgoingRequests]} onRequest={async (receiverId) => { if (receiverId === currentUserId) { toast({ title: "Cannot add yourself", description: "Choose another Spendova user to send a friend request.", variant: "destructive" }); return; } const { data: connection, error } = await supabase.from("connections").insert({ requester_id: currentUserId, receiver_id: receiverId, status: "pending" }).select("id").single(); if (error) toast({ title: getFriendlyErrorTitle(error, "friend"), description: getFriendlyErrorMessage(error, "friend"), variant: "destructive" }); else { notifySharedAction({ type: "friend_request_received", recipients: [receiverId], title: "New friend request", message: `${actorName} sent you a friend request.`, entity_type: "connection", entity_id: connection?.id || null }); await closeAndRefresh(); } }} onCancel={onClose} />}

          {type === "friend-requests" && (
            <div className="space-y-4">
              <div><p className="mb-2 text-xs font-bold uppercase text-muted-foreground">Incoming</p><div className="space-y-2">{data.incomingRequests.length === 0 ? <EmptyCard text="No incoming requests." /> : data.incomingRequests.map((request) => <RequestCard key={request.id} request={request} onAccept={async () => { const { error } = await supabase.from("connections").update({ status: "accepted" }).eq("id", request.id); if (error) { toast({ title: "Accept failed", description: getFriendlyErrorMessage(error, "friend"), variant: "destructive" }); return; } notifySharedAction({ type: "friend_request_accepted", recipients: [request.requester_id], title: "Friend request accepted", message: `${actorName} accepted your friend request.`, entity_type: "connection", entity_id: request.id }); await closeAndRefresh(); }} onReject={async () => { const { error } = await supabase.from("connections").update({ status: "rejected" }).eq("id", request.id); if (error) { toast({ title: "Reject failed", description: getFriendlyErrorMessage(error, "friend"), variant: "destructive" }); return; } await closeAndRefresh(); }} />)}</div></div>
              <div><p className="mb-2 text-xs font-bold uppercase text-muted-foreground">Outgoing</p><div className="space-y-2">{data.outgoingRequests.length === 0 ? <EmptyCard text="No outgoing requests." /> : data.outgoingRequests.map((request) => <div key={request.id} className="flex items-center justify-between rounded-2xl bg-elevated p-3"><div><p className="font-bold text-foreground">{displayName(request.profiles)}</p><p className="text-xs text-muted-foreground">@{request.profiles.username}</p></div><Button size="sm" variant="quiet" onClick={async () => { const { error } = await supabase.from("connections").delete().eq("id", request.id); if (error) { toast({ title: "Cancel failed", description: getFriendlyErrorMessage(error, "friend"), variant: "destructive" }); return; } await closeAndRefresh(); }}>Cancel</Button></div>)}</div></div>
            </div>
          )}

          {type === "friend-details" && friend && (
            <div className="space-y-3">
              <div className="space-y-2 rounded-2xl bg-elevated p-4 text-sm">
                {data.expenses.filter((expense) => expense.paid_by === friend.user_id || expense.expense_splits?.some((split) => split.user_id === friend.user_id)).slice(0, 4).map((item) => <div key={item.id} className="flex justify-between"><span className="text-muted-foreground">{item.category}</span><span className="font-semibold text-foreground">{money(item.amount)}</span></div>)}
              </div>
              <Button variant="destructive" className="w-full" onClick={async () => { const { error } = await supabase.from("connections").delete().eq("id", friend.connection_id); if (error) { toast({ title: "Remove failed", description: getFriendlyErrorMessage(error, "friend"), variant: "destructive" }); return; } await closeRefreshAndReturnToSplitList("friends"); }}><UserMinus />Remove friend</Button>
            </div>
          )}

          {type === "settle-up" && (group || friend || (!group && modal.item)) && (
            <SettleForm group={group} groups={data.groups} balances={group ? balances : friendBalances} expenses={data.expenses} currentUserId={currentUserId} onSubmit={saveSettlement} onCancel={onClose} />
          )}

          {type === "delete-expense" && <ConfirmBox title="Delete expense?" text="This will update balances for everyone involved." action="Delete" destructive onCancel={onClose} onConfirm={deleteExpense} />}
          {type === "clear-expense" && <ConfirmBox text={`Mark "${expense?.category || "expense"}" as cleared?`} action="Mark cleared" onCancel={onClose} onConfirm={clearExpense} />}
          {type === "delete-group" && group && <ConfirmBox title="Delete group?" text="This will remove the group but will not affect your personal account data." action="Delete" destructive onCancel={onClose} onConfirm={async () => { if (group.created_by !== currentUserId) { toast({ title: "Delete failed", description: "Only the group owner can delete this group.", variant: "destructive" }); return; } const recipients = group.group_members.map((member) => member.user_id); const { error } = await supabase.from("groups").delete().eq("id", group.id); if (error) { toast({ title: "Delete failed", description: getFriendlyErrorMessage(error, "delete"), variant: "destructive" }); return; } notifySharedAction({ type: "group_deleted", recipients, title: "Group deleted", message: `${actorName} deleted ${group.name}.`, entity_type: "group", entity_id: group.id, group_name: group.name }); toast({ title: "Group deleted" }); await closeRefreshAndReturnToSplitList("groups"); }} />}
          {type === "leave-group" && group && <ConfirmBox title="Leave group?" text="Are you sure you want to leave this group?" action="Leave Group" destructive onCancel={onClose} onConfirm={leaveGroup} />}
          {type === "remove-group-member" && memberGroup && memberToRemove && (
            <div className="space-y-3">
              <div className="rounded-2xl bg-elevated p-4 text-sm">
                <p className="font-bold text-foreground">{displayName(memberToRemove.profiles)}</p>
                <p className="mt-1 text-muted-foreground">Member of {memberGroup.name}</p>
              </div>

              {(() => {
                const isFriend = data.friends.some((f) => f.user_id === memberUserId);
                const isPending = data.outgoingRequests.some((r) => r.receiver_id === memberUserId) || data.incomingRequests.some((r) => r.requester_id === memberUserId);

                if (!isFriend && !isPending) {
                  return (
                    <Button
                      variant="outline"
                      className="w-full border-primary text-primary hover:bg-primary/10"
                      onClick={async () => {
                        const { data: connection, error } = await supabase.from("connections").insert({ requester_id: currentUserId, receiver_id: memberUserId, status: "pending" }).select("id").single();
                        if (error) {
                          toast({ title: getFriendlyErrorTitle(error, "friend"), description: getFriendlyErrorMessage(error, "friend"), variant: "destructive" });
                        } else {
                          notifySharedAction({ type: "friend_request_received", recipients: [memberUserId], title: "New friend request", message: `${actorName} sent you a friend request.`, entity_type: "connection", entity_id: connection?.id || null });
                          toast({ title: "Friend request sent" });
                          await refresh();
                          onClose();
                        }
                      }}
                    >
                      <UserPlus /> Add as Friend
                    </Button>
                  );
                }
                return null;
              })()}

              {memberGroup.created_by === currentUserId && (
                <>
                  <Button className="w-full" onClick={makeGroupAdmin}><Crown />Make admin</Button>
                  <Button variant="destructive" className="w-full" onClick={removeGroupMember}><UserMinus />Remove person</Button>
                </>
              )}
              <Button variant="quiet" className="w-full" onClick={onClose}>Cancel</Button>
            </div>
          )}
          {type === "remove-friend" && friend && <ConfirmBox text={`Remove ${displayName(friend)} from your friends?`} action="Remove" destructive onCancel={onClose} onConfirm={async () => { const { error } = await supabase.from("connections").delete().eq("id", friend.connection_id); if (error) { toast({ title: "Remove failed", description: getFriendlyErrorMessage(error, "friend"), variant: "destructive" }); return; } await closeRefreshAndReturnToSplitList("friends"); }} />}
          {type === "logout" && <ConfirmBox text="This will return you to the signed-out state." action="Logout" destructive onCancel={onClose} onConfirm={async () => { await signOut(); onClose(); }} />}
          {type === "delete-account" && <ConfirmBox title="Delete account?" text="This will permanently delete your account and related data. This action cannot be undone." action="Delete Account" destructive onCancel={onClose} onConfirm={deleteAccount} />}
          {type === "notifications" && <NotificationsList data={data} currentUserId={currentUserId} openModal={openModal} />}
          {type === "chart-details" && <SpendingDetails expenses={data.expenses} currentUserId={currentUserId} />}
          {type === "expense-summary" && expense && (() => {
            const splits = expense.expense_splits || [];
            const splitsTotal = splits.reduce((sum, s) => sum + Number(s.amount_owed || 0), 0);
            const payerShare = Math.max(0, Number(expense.amount || 0) - splitsTotal);
            const paidByName = expense.paid_by === currentUserId ? "You" : displayName(expense.payer_profile || expense.profiles);
            const yourShare = getExpenseShare(expense, currentUserId);
            const participantRows = splits.length > 0
              ? [
                  ...(payerShare > 0.009 ? [{ id: expense.paid_by, name: paidByName, role: "Paid", amount: payerShare }] : []),
                  ...splits.map((s) => ({
                    id: s.user_id,
                    name: s.user_id === currentUserId ? "You" : displayName(s.profiles),
                    role: "Split",
                    amount: Number(s.amount_owed || 0),
                  })),
                ]
              : [{ id: expense.paid_by, name: paidByName, role: "Personal", amount: Number(expense.amount || 0) }];

            return (
              <div className="space-y-4">
                <div className="rounded-2xl bg-elevated p-4 space-y-2.5 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground font-medium">Total amount</span>
                    <span className="font-black text-foreground">{money(expense.amount)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground font-medium">Your share</span>
                    <span className="font-bold text-primary">{money(yourShare)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground font-medium">Paid by</span>
                    <span className="font-semibold text-foreground">{paidByName}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground font-medium">Source</span>
                    <span className="font-semibold text-foreground">{group ? `${group.emoji || "👥"} ${group.name}` : "Personal"}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground font-medium">Date</span>
                    <span className="font-semibold text-foreground">{dateLabel(expense.created_at)}</span>
                  </div>
                  {expense.split_type && expense.split_type !== "none" && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-muted-foreground font-medium">Split type</span>
                      <span className="font-semibold capitalize text-foreground">{expense.split_type}</span>
                    </div>
                  )}
                  {expense.note ? (
                    <div className="pt-2 border-t border-border/60">
                      <p className="text-xs font-semibold text-muted-foreground">Note</p>
                      <p className="mt-0.5 text-xs text-foreground">{expense.note}</p>
                    </div>
                  ) : null}
                </div>

                <div>
                  <p className="mb-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    {splits.length > 0 ? `Split between ${participantRows.length} ${participantRows.length === 1 ? "person" : "people"}` : "Expense owner"}
                  </p>
                  <div className="overflow-hidden rounded-2xl bg-elevated divide-y divide-border/60">
                    {participantRows.map((p, idx) => (
                      <div key={`${p.id}-${p.role}-${idx}`} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                        <div className="min-w-0">
                          <p className="truncate font-bold text-foreground">{p.name}</p>
                          <p className="text-xs text-muted-foreground">{p.role}</p>
                        </div>
                        <span className="shrink-0 font-bold text-foreground">{money(p.amount)}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <Button variant="quiet" className="w-full" onClick={onClose}>Close</Button>
              </div>
            );
          })()}
          {type === "saved" && <EmptyCard text="Saved." />}
        </div>
      </DialogContent>
    </Dialog>
  );
};

const InviteMembers = ({
  group,
  invites,
  currentUserId,
  onInvite,
  onAddByUsername,
}: {
  group: GroupRow;
  invites: InviteRow[];
  currentUserId: string;
  onInvite: (email: string) => Promise<void>;
  onAddByUsername: (username: string) => Promise<boolean>;
}) => {
  const { toast } = useToast();
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [activeMode, setActiveMode] = useState<"email" | "username">("email");
  const [submitting, setSubmitting] = useState(false);
  const [adding, setAdding] = useState(false);
  const [generatingLink, setGeneratingLink] = useState(false);
  const [shareLink, setShareLink] = useState("");
  const canAddByUsername = group.created_by === currentUserId;
  const emailInvites = invites.filter((invite) => invite.invite_type !== "link");
  const existingShareInvite = invites.find((invite) => invite.invite_type === "link" && invite.status === "pending" && (!invite.expires_at || new Date(invite.expires_at).getTime() > Date.now()));
  const effectiveShareLink = shareLink || (existingShareInvite ? `${window.location.origin}/accept-invite?token=${encodeURIComponent(existingShareInvite.token)}` : "");
  const copyWithFallback = (text: string) => {
    const input = document.createElement("textarea");
    input.value = text;
    input.style.position = "fixed";
    input.style.opacity = "0";
    document.body.appendChild(input);
    input.select();
    try {
      if (!document.execCommand("copy")) throw new Error("Copy command failed");
    } finally {
      input.remove();
    }
  };
  const copyShareLink = async () => {
    if (!effectiveShareLink) return;
    try {
      if (navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(effectiveShareLink);
        } catch {
          copyWithFallback(effectiveShareLink);
        }
      } else {
        copyWithFallback(effectiveShareLink);
      }
      toast({ title: "Invite link copied", description: "The link expires in 1 day." });
    } catch (error) {
      console.error("Invite link copy failed", error);
      toast({ title: "Copy failed", description: "Select the invite link and copy it manually.", variant: "destructive" });
    }
  };
  const generateShareLink = async () => {
    if (generatingLink) return;
    setGeneratingLink(true);
    try {
      const { data, error } = await supabase.rpc("generate_group_invite_link" as never, { p_group_id: group.id } as never);
      if (error) throw error;
      const generated = (data ?? []) as Array<{ token?: string }>;
      const token = generated[0]?.token;
      if (!token) throw new Error("Invite link could not be generated");
      setShareLink(`${window.location.origin}/accept-invite?token=${encodeURIComponent(token)}`);
      toast({ title: "Invite link generated", description: "Anyone with a Spendova account can use it for 1 day." });
    } catch (error) {
      console.error("Invite link generation failed", error);
      toast({ title: "Could not generate link", description: getFriendlyErrorMessage(error, "invite"), variant: "destructive" });
    } finally {
      setGeneratingLink(false);
    }
  };
  const submitInvite = async () => {
    if (submitting || !email.trim()) return;
    setSubmitting(true);
    try {
      await onInvite(email);
    } finally {
      setSubmitting(false);
    }
  };
  const submitUsername = async () => {
    if (adding || !username.trim()) return;
    setAdding(true);
    try {
      const added = await onAddByUsername(username);
      if (added) setUsername("");
    } finally {
      setAdding(false);
    }
  };
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 rounded-full bg-elevated p-1">
        <button type="button" onClick={() => setActiveMode("email")} className={`rounded-full px-3 py-2 text-sm font-bold ${activeMode === "email" ? "bg-primary text-primary-foreground shadow-primary-action" : "text-muted-foreground"}`}>Invite by email</button>
        <button type="button" onClick={() => setActiveMode("username")} className={`rounded-full px-3 py-2 text-sm font-bold ${activeMode === "username" ? "bg-primary text-primary-foreground shadow-primary-action" : "text-muted-foreground"}`}>Add by username</button>
      </div>
      {activeMode === "email" ? (
        <div className="space-y-3">
          <div className="flex items-center gap-2 rounded-2xl bg-elevated p-3">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-foreground">Generate invite link</p>
              {effectiveShareLink ? <p className="truncate text-xs font-medium text-muted-foreground">{effectiveShareLink}</p> : <p className="text-xs font-medium text-muted-foreground">Create a shareable link that expires in 1 day.</p>}
            </div>
            <Button
              size="sm"
              variant="quiet"
              disabled={generatingLink}
              onClick={effectiveShareLink ? copyShareLink : generateShareLink}
            >
              <Copy />{generatingLink ? "Generating..." : effectiveShareLink ? "Copy link" : "Generate"}
            </Button>
          </div>
          <Field label="Invite by email" type="email" value={email} onChange={setEmail} placeholder="friend@email.com" />
          <Button className="w-full" onClick={submitInvite} disabled={submitting || !email.trim()}>{submitting ? "Sending..." : "Send invite"}</Button>
          {emailInvites.length > 0 && <div className="space-y-2">{emailInvites.map((invite) => <div key={invite.id} className="rounded-2xl bg-elevated p-3 text-sm"><span className="font-semibold">{invite.email}</span><span className="ml-2 text-muted-foreground">{invite.status}</span></div>)}</div>}
        </div>
      ) : (
        <div className="space-y-3">
          <Field label="Add by username" value={username} onChange={(value) => setUsername(value.toLowerCase().replace(/^@/, "").replace(/[^a-z0-9_]/g, ""))} placeholder="Enter username" />
          <Button className="w-full" onClick={submitUsername} disabled={adding || !username.trim()}>{adding ? "Adding..." : "Add member"}</Button>
        </div>
      )}
    </div>
  );
};

const RequestCard = ({ request, onAccept, onReject }: { request: ConnectionRow; onAccept: () => void; onReject: () => void }) => (
  <div className="flex items-center justify-between rounded-2xl bg-elevated p-3">
    <div><p className="font-bold text-foreground">{displayName(request.profiles)}</p><p className="text-xs text-muted-foreground">@{request.profiles.username}</p></div>
    <div className="flex gap-2"><Button size="sm" onClick={onAccept}><Check />Accept</Button><Button size="sm" variant="quiet" onClick={onReject}><X />Reject</Button></div>
  </div>
);

const ConfirmBox = ({ title, text, action, destructive, onCancel, onConfirm }: { title?: string; text: string; action: string; destructive?: boolean; onCancel: () => void; onConfirm: () => Promise<void> | void }) => {
  const [submitting, setSubmitting] = useState(false);
  const handleConfirm = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await onConfirm();
    } finally {
      setSubmitting(false);
    }
  };
  return (
    <div className="space-y-3">
      <div className="rounded-2xl bg-elevated p-4 text-sm text-muted-foreground">
        {title ? <p className="mb-1 font-bold text-foreground">{title}</p> : null}
        <p>{text}</p>
      </div>
      <div className="flex gap-2">
        <Button variant="quiet" className="flex-1" onClick={onCancel} disabled={submitting}>Cancel</Button>
        <Button variant={destructive ? "destructive" : "default"} className="flex-1" onClick={handleConfirm} disabled={submitting}>{submitting ? "Processing..." : action}</Button>
      </div>
    </div>
  );
};

const SupportCoffeeWidget = () => {
  const [open, setOpen] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  if (dismissed) return null;

  return (
    <div className="pointer-events-none fixed bottom-[calc(env(safe-area-inset-bottom)+7.25rem)] right-4 z-40 flex max-w-[calc(100vw-2rem)] flex-col items-end sm:bottom-6 sm:right-6">
      <div
        className={`mb-3 w-[min(20rem,calc(100vw-2rem))] origin-bottom-right rounded-[1.25rem] border border-border/80 bg-card p-4 shadow-panel transition-all duration-300 ease-out ${open ? "translate-y-0 scale-100 opacity-100" : "pointer-events-none translate-y-3 scale-95 opacity-0"
          } ${open ? "pointer-events-auto" : ""}`}
        aria-hidden={!open}
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-black tracking-tight text-foreground">Buy me a coffee</h2>
            <p className="mt-1 text-sm font-medium text-muted-foreground">Keep Spendova running!</p>
          </div>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              setDismissed(true);
            }}
            className="grid size-8 shrink-0 place-items-center rounded-full bg-elevated text-muted-foreground transition hover:bg-primary/10 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label="Close support popup"
          >
            <X className="size-4" />
          </button>
        </div>
        <div className="mx-auto grid w-full place-items-center rounded-2xl border border-border/70 bg-background p-3">
          <img src="/support-qr.png" alt="Payment QR code" className="aspect-square w-full max-w-56 rounded-xl object-contain" loading="lazy" />
        </div>
        <p className="mt-3 text-center text-xs font-bold text-muted-foreground">Scan with GPay · PhonePe · Paytm</p>
      </div>

      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="pointer-events-auto relative grid size-14 place-items-center rounded-full bg-card text-primary shadow-panel ring-1 ring-primary/15 transition hover:scale-105 hover:bg-primary hover:text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label="Open Buy me a coffee QR"
        >
          <span className="absolute inset-0 rounded-full bg-primary/20 motion-safe:animate-ping" aria-hidden="true" />
          <Coffee className="relative size-6" />
        </button>
      ) : null}
    </div>
  );
};

const Index = () => {
  const { user, profile, loading: authLoading } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const params = useParams();
  const isSplitRoute = location.pathname.startsWith("/split");
  const isProfileRoute = location.pathname === "/profile";
  const isLedgerRoute = location.pathname.startsWith("/ledger");
  const friendDetailId = location.pathname.startsWith("/split/friend/") ? params.id : undefined;
  const groupDetailId = location.pathname.startsWith("/split/group/") ? params.id : undefined;
  const expenseDetailId = location.pathname.startsWith("/split/expense/") ? params.id : undefined;
  const settlementDetailId = location.pathname.startsWith("/split/settlement/") ? params.id : undefined;
  const ledgerDetailId = isLedgerRoute && location.pathname !== "/ledger" ? params.id : undefined;
  const [activeTab, setActiveTabState] = useState<TabKey>(isSplitRoute ? "split" : isLedgerRoute ? "ledger" : "home");
  const { theme, toggleTheme } = useTheme();
  const [modal, setModal] = useState<ModalState>({ type: null });
  const { data, loading, refresh } = useSpendovaData(user?.id);
  const { toast } = useToast();
  const [feedbackModalOpen, setFeedbackModalOpen] = useState(false);
  const [feedbackCampaign, setFeedbackCampaign] = useState<{ round: number } | null>(null);
  const feedbackCheckedRef = useRef(false);

  useEffect(() => {
    if (!user || !profile || feedbackCheckedRef.current) return;

    let timer: ReturnType<typeof setTimeout> | undefined;
    let isMounted = true;

    const checkFeedbackEligibility = async () => {
      try {
        const { data: settingsData } = await supabase
          .from("site_settings" as never)
          .select("feedback_round, feedback_min_days" as never)
          .eq("id", 1)
          .maybeSingle();

        if (!settingsData || !isMounted) return;
        feedbackCheckedRef.current = true;
        const round = Number((settingsData as { feedback_round?: number }).feedback_round ?? 0);
        const minDays = Number((settingsData as { feedback_min_days?: number }).feedback_min_days ?? 4);

        // Feedback campaign is inactive until Admin rolls it out (round > 0)
        if (round <= 0) return;

        const createdAt = profile.created_at || user.created_at;
        if (!createdAt) return;

        const accountAgeDays = (Date.now() - new Date(createdAt).getTime()) / (1000 * 60 * 60 * 24);
        const isOldEnough = accountAgeDays >= minDays;
        const lastSubmitted = Number(profile.last_feedback_round_submitted || 0);

        if (isOldEnough && lastSubmitted < round && isMounted) {
          setFeedbackCampaign({ round });
          timer = setTimeout(() => {
            if (isMounted) {
              setFeedbackModalOpen(true);
            }
          }, 1500);
        }
      } catch (err: unknown) {
        console.warn("Feedback settings lookup error", err);
      }
    };

    void checkFeedbackEligibility();

    return () => {
      isMounted = false;
      if (timer) clearTimeout(timer);
    };
  }, [user, profile]);

  const setActiveTab = (tab: TabKey) => {
    setActiveTabState(tab);
    if (tab === "split") {
      navigate("/split");
    } else if (
      location.pathname.startsWith("/split") ||
      isProfileRoute ||
      location.pathname.startsWith("/ledger/")
    ) {
      navigate("/dashboard");
    }
  };

  const activeContentTab: ContentKey = isProfileRoute ? "profile" : isSplitRoute ? "split" : isLedgerRoute ? "ledger" : activeTab;
  const title = friendDetailId ? "Friend" : groupDetailId ? "Group" : expenseDetailId ? "Expense" : settlementDetailId ? "Settlement" : isProfileRoute ? "Profile" : tabs.find((tab) => tab.key === activeContentTab)?.label ?? "Home";
  const openModal = (type: ModalType, item?: string) => setModal({ type, item });
  const rootGroupSimplifyMap = useMemo(() => {
    const map: Record<string, boolean> = {};
    data.groups.forEach((g) => {
      map[g.id] = isGroupSimplifyEnabled(g.id, g.simplify_debts);
    });
    return map;
  }, [data.groups]);

  useEffect(() => {
    return registerBackHandler(() => {
      // 1. If feedback modal is open, close it
      if (feedbackModalOpen) {
        setFeedbackModalOpen(false);
        return true;
      }

      // 2. If Spendova ActionModal / UniversalAddDrawer is open, close it
      if (modal.type !== null) {
        setModal({ type: null });
        return true;
      }

      // 3. Sub-views / Detail pages
      if (expenseDetailId || settlementDetailId || friendDetailId || groupDetailId) {
        navigate("/split");
        return true;
      }

      if (ledgerDetailId) {
        navigate("/dashboard");
        setActiveTabState("ledger");
        return true;
      }

      if (isProfileRoute) {
        navigate("/dashboard");
        setActiveTabState("home");
        return true;
      }

      // 4. Secondary tabs at root level -> Navigate back to Home tab
      if (activeContentTab !== "home") {
        setActiveTab("home");
        return true;
      }

      // 5. Already at Home tab root with nothing open -> return false (allows Android exit)
      return false;
    });
  }, [
    feedbackModalOpen,
    modal.type,
    expenseDetailId,
    settlementDetailId,
    friendDetailId,
    groupDetailId,
    ledgerDetailId,
    isProfileRoute,
    activeContentTab,
    navigate,
  ]);

  if (!authLoading && !user) return <Navigate to="/login" replace />;

  const summary = user ? getSummary(data.expenses, user.id, data.settlements, rootGroupSimplifyMap) : getSummary([], "");
  const unreadNotifications = data.notifications.filter((item) => !item.is_read).length;

  const saveProfile = async (fullName: string, username: string) => {
    if (!user) return;
    const { error } = await supabase.from("profiles").update({ full_name: fullName, username }).eq("user_id", user.id);
    if (error) toast({ title: "Profile update failed", description: getFriendlyErrorMessage(error, "profile"), variant: "destructive" });
    else {
      toast({ title: "Profile updated" });
      await refresh();
    }
  };

  if (authLoading || loading || !user) {
    return <DashboardLoadingFallback />;
  }

  const friendDetail = friendDetailId ? data.friends.find((friend) => friend.user_id === friendDetailId) : undefined;
  const groupDetail = groupDetailId ? data.groups.find((group) => group.id === groupDetailId) : undefined;
  const expenseDetail = expenseDetailId ? data.expenses.find((expense) => expense.id === expenseDetailId) : undefined;
  const settlementDetail = settlementDetailId ? data.settlements.find((settlement) => settlement.id === settlementDetailId && isSettlementParticipant(settlement, user.id)) : undefined;
  const backToSplit = () => navigate("/split");
  const getExpenseParentPath = (expense: ExpenseRow) => {
    if (expense.group_id) return `/split/group/${expense.group_id}`;
    const friendId = expense.paid_by === user.id
      ? expense.expense_splits?.find((split) => split.user_id !== user.id)?.user_id
      : expense.paid_by;
    return friendId ? `/split/friend/${friendId}` : "/split";
  };
  const getSettlementParentPath = (settlement: SplitSettlementRow) => {
    if (settlement.group_id) return `/split/group/${settlement.group_id}`;
    const friendId = settlement.from_user_id === user.id ? settlement.to_user_id : settlement.from_user_id;
    return friendId ? `/split/friend/${friendId}` : "/split";
  };
  const deleteSettlement = async (settlementId: string) => {
    const settlementToDelete = data.settlements.find((settlement) => settlement.id === settlementId);
    const redirectPath = settlementToDelete ? getSettlementParentPath(settlementToDelete) : "/split";
    const { error } = await supabase.rpc("delete_split_settlement" as never, { p_settlement_id: settlementId } as never);
    if (error) {
      toast({ title: "Delete failed", description: getFriendlyErrorMessage(error, "delete"), variant: "destructive" });
      return;
    }
    toast({ title: "Settlement deleted", description: "Balances were restored." });
    navigate(redirectPath, { replace: true });
    await refresh();
  };
  const showingDetailPage = Boolean(friendDetail || groupDetail || expenseDetail || settlementDetail);

  return (
    <div className="min-h-screen bg-background text-foreground pt-[env(safe-area-inset-top)] border-none border-t-0 outline-none">
      <div className="mx-auto min-h-screen max-w-3xl px-4 pb-36 sm:px-6">
        {!showingDetailPage && <AppHeader title={title === "Home" ? "Overview" : title} theme={theme} unreadCount={unreadNotifications} onThemeToggle={toggleTheme} onProfile={() => navigate("/profile")} openModal={openModal} />}
        {friendDetailId && !friendDetail && <Navigate to="/split" replace />}
        {groupDetailId && !groupDetail && <Navigate to="/split" replace />}
        {expenseDetailId && !expenseDetail && <Navigate to="/split" replace />}
        {settlementDetailId && !settlementDetail && <Navigate to="/split" replace />}
        {friendDetail && <FriendDetailView friend={friendDetail} data={data} currentUserId={user.id} theme={theme} unreadCount={unreadNotifications} onThemeToggle={toggleTheme} openModal={openModal} onBack={backToSplit} refresh={refresh} />}
        {expenseDetail && <ExpenseDetailView expense={expenseDetail} settlements={data.settlements} categories={data.categories} currentUserId={user.id} openModal={openModal} onBack={() => navigate(getExpenseParentPath(expenseDetail))} refresh={refresh} />}
        {settlementDetail && <SettlementDetailView settlement={settlementDetail} currentUserId={user.id} onBack={() => navigate(getSettlementParentPath(settlementDetail))} onDelete={deleteSettlement} />}
        {groupDetail && <GroupDetailView group={groupDetail} data={data} currentUserId={user.id} openModal={openModal} onBack={backToSplit} refresh={refresh} />}
        {!friendDetailId && !groupDetailId && !expenseDetailId && !settlementDetailId && activeContentTab === "home" && <HomeView expenses={data.expenses} settlements={data.settlements} categories={data.categories} groups={data.groups} userId={user.id} setTab={setActiveTab} openModal={openModal} />}
        {!friendDetailId && !groupDetailId && !expenseDetailId && !settlementDetailId && activeContentTab === "personal" && <PersonalView expenses={data.expenses} settlements={data.settlements} summary={summary} categories={data.categories} currentUserId={user.id} groups={data.groups} friends={data.friends} openModal={openModal} />}
        {!friendDetailId && !groupDetailId && !expenseDetailId && !settlementDetailId && activeContentTab === "split" && <SplitView data={data} currentUserId={user.id} openModal={openModal} />}
        {!friendDetailId && !groupDetailId && !expenseDetailId && !settlementDetailId && activeContentTab === "ledger" && <BudgetLedgerView ledgers={data.ledgers} currentUserId={user.id} profile={profile} refresh={refresh} initialLedgerId={ledgerDetailId} />}
        {!friendDetailId && !groupDetailId && !expenseDetailId && !settlementDetailId && activeContentTab === "profile" && <ProfileView userId={user.id} profile={profile} email={user.email} createdAt={user.created_at} theme={theme} onThemeToggle={toggleTheme} onSave={saveProfile} openModal={openModal} />}
        {/* <p className="pt-10 text-center text-xs font-medium text-muted-foreground">© 2026 Spendova. All rights reserved.</p> */}
      </div>
      <nav className="fixed inset-x-0 bottom-0 z-30 mx-auto max-w-3xl px-4 pb-4">
        <div className="flex items-center justify-center">
          {/* Left Pill */}
          <div className="flex flex-1 items-center justify-around rounded-[1.4rem] border border-border/80 bg-card/95 p-1 shadow-panel">
            {tabs.slice(0, 2).map((tab) => {
              const Icon = tab.icon;
              const active = activeContentTab === tab.key;
              return (
                <button key={tab.key} onClick={() => setActiveTab(tab.key)} className={`flex w-full flex-col items-center justify-center gap-1 rounded-2xl py-1.5 text-[11px] font-bold transition-colors ${active ? "text-primary" : "text-muted-foreground hover:text-foreground"}`}>
                  <Icon className={`size-5 transition-transform ${active ? "scale-110" : ""}`} />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Center Button */}
          <button
            type="button"
            onClick={() => {
              triggerHaptic();
              openModal("universal-add");
            }}
            className="z-10 -mx-3 flex size-[4.25rem] shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-primary-action transition-transform active:scale-95"
            aria-label="Add Expense"
          >
            <Plus className="size-8" />
          </button>

          {/* Right Pill */}
          <div className="flex flex-1 items-center justify-around rounded-[1.4rem] border border-border/80 bg-card/95 p-1 shadow-panel">
            {tabs.slice(2).map((tab) => {
              const Icon = tab.icon;
              const active = activeContentTab === tab.key;
              return (
                <button key={tab.key} onClick={() => setActiveTab(tab.key)} className={`flex w-full flex-col items-center justify-center gap-1 rounded-2xl py-1.5 text-[11px] font-bold transition-colors ${active ? "text-primary" : "text-muted-foreground hover:text-foreground"}`}>
                  <Icon className={`size-5 transition-transform ${active ? "scale-110" : ""}`} />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </nav>
      {/* <SupportCoffeeWidget /> */}

      <UniversalAddDrawer
        open={modal.type === "universal-add"}
        onOpenChange={(open) => {
          if (!open) setModal({ type: null });
        }}
        onSelectOption={(option) => {
          if (option === "personal") {
            setTimeout(() => setModal({ type: "add-expense" }), 150);
          } else if (option === "friend") {
            setTimeout(() => setModal({ type: data.friends.length === 1 ? "add-expense" : "choose-friend-expense", item: data.friends.length === 1 ? data.friends[0].user_id : undefined }), 150);
          } else if (option === "group") {
            setTimeout(() => setModal({ type: data.groups.length === 1 ? "group-expense" : "choose-group-expense", item: data.groups.length === 1 ? data.groups[0].id : undefined }), 150);
          } else if (option === "ledger") {
            setTimeout(() => setModal({ type: data.ledgers?.length === 1 ? "ledger-expense-drawer" : "choose-ledger-expense", item: data.ledgers?.length === 1 ? data.ledgers[0].id : undefined }), 150);
          }
        }}
      />

      <ActionModal modal={modal} data={data} currentUserId={user.id} currentProfile={profile} onClose={() => setModal({ type: null })} refresh={refresh} openModal={openModal} />

      {user && feedbackCampaign && (
        <RatingFeedbackModal
          open={feedbackModalOpen}
          onOpenChange={setFeedbackModalOpen}
          userId={user.id}
          roundNumber={feedbackCampaign.round}
          userName={profile?.full_name || undefined}
          onSubmitted={() => {
            void refresh({ silent: true });
          }}
        />
      )}
    </div>
  );
};

export default Index;
