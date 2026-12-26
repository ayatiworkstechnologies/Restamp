// Server-backed Payment History + Invoices for Buyer, Owner, and (legacy) Dealer.
// params: { kind: "buyer" | "owner" | "dealer", view: "history" | "invoices" }
import React, { useCallback, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Modal,
  ActivityIndicator,
  Alert,
  Platform,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect } from "@react-navigation/native";
import {
  ArrowLeft,
  Check,
  CreditCard,
  FileText,
  X,
  ChevronRight,
  Download,
} from "../../../shared/components/HugeIcon.js";
import COLORS from "../../../shared/constants/colors.js";
import RestampWordmark from "../../../shared/components/RestampWordmark.js";
import { API_BASE_URL, getAuthTokenSync } from "../../../shared/api/client.js";
import {
  fetchPaymentHistory,
  fetchPaymentInvoice,
  buildPaymentInvoiceDownloadPath,
} from "../../../shared/api/payments.js";

function roleForKind(kind) {
  if (kind === "buyer") return "BUYER";
  if (kind === "dealer") return "BROKER";
  return "OWNER";
}

function formatInr(paise, currency = "INR") {
  if (typeof paise !== "number" || !Number.isFinite(paise)) return "—";
  const amount = paise / 100;
  const formatted = amount.toLocaleString("en-IN", {
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return currency === "INR" ? `₹${formatted}` : `${currency} ${formatted}`;
}

function formatDate(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function statusBadgeStyle(status) {
  const s = String(status || "").toUpperCase();
  if (s === "SUCCESS" || s === "PAID") {
    return { bg: "#DCFCE7", text: "#16A34A", label: "SUCCESS" };
  }
  if (s === "FAILED" || s === "CANCELLED" || s === "ABORTED") {
    return { bg: "#FEE2E2", text: "#DC2626", label: s };
  }
  return { bg: "#FEF3C7", text: "#B45309", label: s || "PENDING" };
}

export default function PaymentHistoryScreen({ route, navigation }) {
  const rawKind = String(route?.params?.kind || "owner").toLowerCase();
  const kind = rawKind === "buyer" ? "buyer" : rawKind === "dealer" ? "dealer" : "owner";
  const view = route?.params?.view === "invoices" ? "invoices" : "history";
  const roleParam = roleForKind(kind);

  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [selected, setSelected] = useState(null);
  const [invoice, setInvoice] = useState(null);
  const [invoiceLoading, setInvoiceLoading] = useState(false);
  const [invoiceError, setInvoiceError] = useState(null);
  const [downloading, setDownloading] = useState(false);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const items = await fetchPaymentHistory(roleParam);
      setEntries(items);
    } catch (err) {
      setEntries([]);
      setError(err?.message || "Could not load payment history. Please try again.");
    } finally {
      setLoading(false);
    }
  }, [roleParam]);

  useFocusEffect(
    useCallback(() => {
      void loadHistory();
    }, [loadHistory])
  );

  const openEntry = async (item) => {
    setSelected(item);
    setInvoice(null);
    setInvoiceError(null);
    if (String(item?.status || "").toUpperCase() !== "SUCCESS") {
      return;
    }
    setInvoiceLoading(true);
    try {
      const inv = await fetchPaymentInvoice(item.payment_id, roleParam);
      setInvoice(inv || null);
    } catch (err) {
      setInvoiceError(err?.message || "Invoice details are unavailable right now.");
    } finally {
      setInvoiceLoading(false);
    }
  };

  const handleDownloadInvoice = async (item) => {
    if (!item?.payment_id || downloading) return;
    setDownloading(true);
    try {
      const path = buildPaymentInvoiceDownloadPath(item.payment_id, roleParam);
      const url = `${API_BASE_URL}${path}`;
      const token = getAuthTokenSync();
      const resp = await fetch(url, {
        method: "GET",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!resp.ok) {
        throw new Error(`Invoice download failed (HTTP ${resp.status}).`);
      }
      if (Platform.OS === "web" && typeof document !== "undefined" && typeof URL !== "undefined") {
        const blob = await resp.blob();
        const objectUrl = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = objectUrl;
        link.download = `${invoice?.invoice_number || item.invoice_number || `restamp-invoice-${item.payment_id}`}.pdf`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      } else {
        Alert.alert(
          "Invoice Ready",
          "Your PDF invoice is ready on the server. Direct native file saving requires the browser or email copy sent to your verified email address."
        );
      }
    } catch (err) {
      Alert.alert("Download Failed", err?.message || "Could not download the invoice PDF.");
    } finally {
      setDownloading(false);
    }
  };

  const title = view === "invoices" ? "Invoices" : "Payment History";
  const roleLabel = kind === "buyer" ? "Buyer" : kind === "dealer" ? "Dealer" : "Owner";

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={styles.backBtn}
          activeOpacity={0.7}
          accessibilityLabel="Back"
        >
          <ArrowLeft size={20} color="#0F172A" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>
          {title} · {roleLabel}
        </Text>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {loading ? (
          <View style={styles.empty}>
            <ActivityIndicator size="small" color={COLORS.primary} />
            <Text style={styles.emptySub}>Loading {roleLabel.toLowerCase()} payments…</Text>
          </View>
        ) : error ? (
          <View style={styles.empty}>
            <CreditCard size={28} color="#DC2626" />
            <Text style={styles.emptyTitle}>Couldn&apos;t load payments</Text>
            <Text style={styles.emptySub}>{error}</Text>
            <TouchableOpacity style={styles.retryBtn} onPress={loadHistory} activeOpacity={0.85}>
              <Text style={styles.retryBtnText}>Retry</Text>
            </TouchableOpacity>
          </View>
        ) : entries.length === 0 ? (
          <View style={styles.empty}>
            <CreditCard size={28} color="#94A3B8" />
            <Text style={styles.emptyTitle}>No payments yet</Text>
            <Text style={styles.emptySub}>
              Your verified {roleLabel.toLowerCase()} plan payments will appear here.
            </Text>
          </View>
        ) : (
          entries.map((item) => {
            const badge = statusBadgeStyle(item.status);
            const isSuccess = String(item.status || "").toUpperCase() === "SUCCESS";
            const dateLabel = formatDate(item.paid_at || item.created_at);
            const invLabel = item.invoice_number || item.provider_order_id || `#${item.payment_id}`;
            return (
              <TouchableOpacity
                key={String(item.payment_id)}
                style={styles.row}
                onPress={() => openEntry(item)}
                activeOpacity={0.8}
              >
                <View style={styles.rowIcon}>
                  {view === "invoices" ? (
                    <FileText size={18} color={COLORS.primary} />
                  ) : (
                    <CreditCard size={18} color={COLORS.primary} />
                  )}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle}>{item.plan_name || item.plan_code || `${roleLabel} Plan`}</Text>
                  <Text style={styles.rowSub}>
                    {view === "invoices" ? `Invoice ${invLabel}` : dateLabel} · {badge.label}
                  </Text>
                  {item.provider_payment_id ? (
                    <Text style={styles.rowTxn} numberOfLines={1}>
                      Ref: {item.provider_payment_id}
                    </Text>
                  ) : !isSuccess && item.provider_order_id ? (
                    <Text style={styles.rowTxn} numberOfLines={1}>
                      Order: {item.provider_order_id}
                    </Text>
                  ) : null}
                </View>
                <Text style={styles.rowAmt}>{formatInr(item.amount_paise, item.currency)}</Text>
                <ChevronRight size={16} color="#94A3B8" style={{ marginLeft: 6 }} />
              </TouchableOpacity>
            );
          })
        )}
      </ScrollView>

      <Modal
        visible={!!selected}
        transparent
        animationType="fade"
        onRequestClose={() => setSelected(null)}
      >
        <View style={styles.backdrop}>
          {selected && (() => {
            const badge = statusBadgeStyle(selected.status);
            const isSuccess = String(selected.status || "").toUpperCase() === "SUCCESS";
            return (
              <View style={styles.invoice}>
                <TouchableOpacity
                  onPress={() => setSelected(null)}
                  style={styles.closeBtn}
                  activeOpacity={0.7}
                  accessibilityLabel="Close invoice"
                >
                  <X size={18} color="#475569" />
                </TouchableOpacity>
                <View style={styles.invTop}>
                  <RestampWordmark height={16} />
                  <View style={[styles.paidPill, { backgroundColor: badge.bg }]}>
                    {isSuccess ? <Check size={12} color={badge.text} strokeWidth={3} /> : null}
                    <Text style={[styles.paidPillText, { color: badge.text }]}>{badge.label}</Text>
                  </View>
                </View>

                <Text style={styles.invHeading}>
                  {invoice?.document_title || (isSuccess ? "Invoice" : "Payment Details")}
                </Text>

                {invoiceLoading ? (
                  <View style={{ paddingVertical: 24, alignItems: "center" }}>
                    <ActivityIndicator size="small" color={COLORS.primary} />
                    <Text style={styles.metaSub}>Loading invoice…</Text>
                  </View>
                ) : invoiceError ? (
                  <Text style={[styles.metaSub, { color: "#DC2626", marginTop: 8 }]}>
                    {invoiceError}
                  </Text>
                ) : null}

                <View style={styles.metaRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.metaLabel}>
                      {isSuccess ? "Invoice No." : "Order ID"}
                    </Text>
                    <Text style={styles.metaVal}>
                      {invoice?.invoice_number ||
                        selected.invoice_number ||
                        selected.provider_order_id ||
                        `#${selected.payment_id}`}
                    </Text>
                  </View>
                  <View style={{ alignItems: "flex-end" }}>
                    <Text style={styles.metaLabel}>Date</Text>
                    <Text style={styles.metaVal}>
                      {formatDate(invoice?.issued_at || selected.paid_at || selected.created_at)}
                    </Text>
                  </View>
                </View>

                {invoice?.buyer?.name || invoice?.buyer?.email ? (
                  <View style={{ marginTop: 12 }}>
                    <Text style={styles.metaLabel}>Billed to</Text>
                    {invoice.buyer.name ? <Text style={styles.metaVal}>{invoice.buyer.name}</Text> : null}
                    {invoice.buyer.email ? <Text style={styles.metaSub}>{invoice.buyer.email}</Text> : null}
                  </View>
                ) : null}

                <View style={styles.dashed} />

                <View style={styles.itemRow}>
                  <View style={{ flex: 1, marginRight: 12 }}>
                    <Text style={styles.itemTitle}>
                      {invoice?.plan?.name || selected.plan_name || selected.plan_code || `${roleLabel} Plan`}
                    </Text>
                    <Text style={styles.metaSub}>
                      {roleLabel} plan · {selected.provider || "CCAVENUE"}
                      {selected.provider_payment_id ? ` · ${selected.provider_payment_id}` : ""}
                    </Text>
                  </View>
                  <Text style={styles.itemTitle}>
                    {formatInr(invoice?.amount_paise ?? selected.amount_paise, invoice?.currency || selected.currency)}
                  </Text>
                </View>

                {invoice && typeof invoice.taxable_paise === "number" ? (
                  <View style={{ marginTop: 10 }}>
                    <Text style={styles.metaSub}>
                      Taxable: {formatInr(invoice.taxable_paise, invoice.currency)}
                      {typeof invoice.cgst_paise === "number"
                        ? ` · CGST (${invoice.cgst_rate || 0}%): ${formatInr(invoice.cgst_paise, invoice.currency)}`
                        : ""}
                      {typeof invoice.sgst_paise === "number"
                        ? ` · SGST (${invoice.sgst_rate || 0}%): ${formatInr(invoice.sgst_paise, invoice.currency)}`
                        : ""}
                    </Text>
                  </View>
                ) : null}

                <View style={styles.dashed} />

                <View style={styles.totalRow}>
                  <Text style={styles.totalKey}>{isSuccess ? "Total Paid" : "Amount"}</Text>
                  <Text style={styles.totalVal}>
                    {formatInr(invoice?.amount_paise ?? selected.amount_paise, invoice?.currency || selected.currency)}
                  </Text>
                </View>

                {isSuccess ? (
                  <TouchableOpacity
                    style={[styles.downloadBtn, downloading && { opacity: 0.65 }]}
                    onPress={() => handleDownloadInvoice(selected)}
                    disabled={downloading}
                    activeOpacity={0.85}
                  >
                    <Download size={16} color="#FFFFFF" />
                    <Text style={styles.downloadBtnText}>
                      {downloading ? "Downloading…" : "Download Invoice PDF"}
                    </Text>
                  </TouchableOpacity>
                ) : null}

                <Text style={styles.note}>
                  {invoice?.note ||
                    (isSuccess
                      ? "Verified payment processed via RESTAMP."
                      : "This payment has not been completed. No subscription was activated.")}
                </Text>
              </View>
            );
          })()}
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#F8FAFC" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    paddingVertical: 8,
    backgroundColor: "#FFFFFF",
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
  },
  backBtn: { padding: 8 },
  headerTitle: { fontSize: 17, fontWeight: "700", color: "#0F172A", marginLeft: 4 },
  content: { padding: 16 },
  empty: { alignItems: "center", paddingVertical: 60 },
  emptyTitle: { fontSize: 15, fontWeight: "700", color: "#0F172A", marginTop: 10 },
  emptySub: { fontSize: 13, color: "#64748B", marginTop: 4, textAlign: "center", paddingHorizontal: 24 },
  retryBtn: {
    marginTop: 14,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: 10,
  },
  retryBtnText: { fontSize: 13, fontWeight: "700", color: "#FFFFFF" },
  row: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    padding: 12,
    marginBottom: 10,
  },
  rowIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: "#EFF6FF",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 10,
  },
  rowTitle: { fontSize: 14, fontWeight: "700", color: "#0F172A" },
  rowSub: { fontSize: 12, color: "#64748B", marginTop: 2 },
  rowTxn: { fontSize: 11, color: "#94A3B8", marginTop: 2 },
  rowAmt: { fontSize: 14, fontWeight: "700", color: "#0F172A" },
  backdrop: { flex: 1, backgroundColor: "rgba(15,23,42,0.45)", justifyContent: "center", padding: 16 },
  invoice: { backgroundColor: "#FFFFFF", borderRadius: 18, padding: 18 },
  closeBtn: { position: "absolute", top: 10, right: 10, padding: 6, zIndex: 1 },
  invTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginRight: 30 },
  paidPill: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  paidPillText: { fontSize: 11, fontWeight: "800", marginLeft: 4 },
  invHeading: { fontSize: 20, fontWeight: "800", color: "#0F172A", marginTop: 14 },
  metaRow: { flexDirection: "row", justifyContent: "space-between", marginTop: 10 },
  metaLabel: { fontSize: 11, color: "#64748B" },
  metaVal: { fontSize: 13, fontWeight: "700", color: "#0F172A", marginTop: 2 },
  metaSub: { fontSize: 12, color: "#64748B", marginTop: 2 },
  dashed: { borderTopWidth: 1, borderStyle: "dashed", borderColor: "#CBD5E1", marginVertical: 14 },
  itemRow: { flexDirection: "row", alignItems: "flex-start" },
  itemTitle: { fontSize: 14, fontWeight: "700", color: "#0F172A" },
  totalRow: { flexDirection: "row", justifyContent: "space-between" },
  totalKey: { fontSize: 15, fontWeight: "800", color: "#0F172A" },
  totalVal: { fontSize: 15, fontWeight: "800", color: COLORS.primary },
  downloadBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: COLORS.primary,
    borderRadius: 12,
    paddingVertical: 11,
    marginTop: 16,
  },
  downloadBtnText: { fontSize: 13.5, fontWeight: "700", color: "#FFFFFF" },
  note: { fontSize: 11, color: "#94A3B8", marginTop: 12, textAlign: "center" },
});
