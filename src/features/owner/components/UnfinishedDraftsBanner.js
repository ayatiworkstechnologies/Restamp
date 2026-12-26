// Strip above the Owner tab bar that points at properties the owner started
// but never posted (server drafts). One page per draft, newest first; tapping
// it resumes that draft where it was left. Renders nothing without drafts.
import React, { useEffect, useRef, useState } from "react";
import { ScrollView, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from "react-native";
import { Pencil } from "../../../shared/components/HugeIcon.js";
import COLORS from "../../../shared/constants/colors.js";
import { useAuth } from "../../auth/context/AuthContext.js";
import { draftResumeParams, fetchDrafts } from "../api/owner.js";

const TOTAL_STEPS = 7; // Add Property steps
const MAX_DRAFTS = 5;

function stepOf(draft) {
  const step = Number(draft.current_step);
  return Number.isInteger(step) ? Math.min(Math.max(step, 1), TOTAL_STEPS) : 1;
}

export default function UnfinishedDraftsBanner({ visible, navigation }) {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const role = user?.role ?? null;
  const { width } = useWindowDimensions();
  // Rows are kept with their owner, so another account never sees them.
  const [loaded, setLoaded] = useState({ userId: null, drafts: [] });
  const [page, setPage] = useState(0);
  const pagerRef = useRef(null);

  // Re-read whenever Home / My Hub opens: a draft may have been saved, posted
  // or deleted since. A failed read keeps the last known rows.
  useEffect(() => {
    if (!visible || userId == null) return undefined;
    let cancelled = false;
    fetchDrafts().then(
      (items) => {
        if (cancelled) return;
        setLoaded({ userId, drafts: items.slice(0, MAX_DRAFTS) });
        setPage(0);
        pagerRef.current?.scrollTo?.({ x: 0, animated: false });
      },
      () => {}
    );
    return () => {
      cancelled = true;
    };
  }, [visible, userId, role]);

  const drafts = loaded.userId === userId ? loaded.drafts : [];
  if (!visible || userId == null || drafts.length === 0) return null;

  return (
    <View style={styles.container}>
      <ScrollView
        ref={pagerRef}
        horizontal
        pagingEnabled
        scrollEnabled={drafts.length > 1}
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / width))}
      >
        {drafts.map((draft) => {
          const step = stepOf(draft);
          const name = draft.title || "Untitled property";
          return (
            <TouchableOpacity
              key={draft.id}
              style={[styles.page, { width }]}
              activeOpacity={0.8}
              onPress={() => navigation.navigate("Add", draftResumeParams(draft.id, draft))}
              accessibilityRole="button"
              accessibilityLabel={`Unfinished property, ${name}, step ${step} of ${TOTAL_STEPS}. Continue`}
            >
              <View style={styles.iconCircle}>
                <Pencil size={18} color={COLORS.warning} strokeWidth={2} />
              </View>
              <View style={styles.body}>
                <Text style={styles.title} numberOfLines={1}>
                  Finish posting your property
                </Text>
                <View style={styles.metaRow}>
                  <View style={styles.stepChip}>
                    <Text style={styles.stepText}>
                      Step {step} of {TOTAL_STEPS}
                    </Text>
                  </View>
                  <Text style={styles.name} numberOfLines={1}>
                    {name}
                  </Text>
                </View>
              </View>
              <Text style={styles.action}>Continue</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
      {drafts.length > 1 ? (
        <View style={styles.dots}>
          {drafts.map((draft, index) => (
            <View key={draft.id} style={[styles.dot, index === page && styles.dotActive]} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: COLORS.warningBg,
    borderTopWidth: 1,
    borderTopColor: "#FDE68A",
  },
  page: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  iconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "#FDE9BF",
    alignItems: "center",
    justifyContent: "center",
  },
  body: { flex: 1, minWidth: 0 },
  title: { fontSize: 14.5, fontWeight: "700", color: COLORS.textDark, letterSpacing: -0.2 },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 3 },
  stepChip: { backgroundColor: "#DCFCE7", borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1.5 },
  stepText: { fontSize: 11, fontWeight: "700", color: "#166534" },
  name: { flex: 1, fontSize: 12.5, color: COLORS.textSecondary },
  action: { fontSize: 14, fontWeight: "700", color: COLORS.primary },
  dots: { flexDirection: "row", justifyContent: "center", gap: 4, paddingBottom: 5 },
  dot: { width: 12, height: 3, borderRadius: 2, backgroundColor: "#FDE9BF" },
  dotActive: { backgroundColor: "#F59E0B" },
});
