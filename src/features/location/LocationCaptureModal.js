import React from "react";
import { Modal, View, TouchableOpacity, Text, StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { X } from "../../shared/components/HugeIcon.js";
import LocationCaptureView from "./LocationCaptureView.js";

export default function LocationCaptureModal({
  visible,
  initialLocation = null,
  onClose,
  onSave,
  onRemove,
}) {
  if (!visible) return null;
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.topBar}>
          <Text style={styles.headerTitle}>Your Location</Text>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn} activeOpacity={0.8}>
            <X size={20} color="#0F172A" />
          </TouchableOpacity>
        </View>
        <LocationCaptureView
          initialLocation={initialLocation}
          onSave={async (payload) => {
            await onSave(payload);
            onClose();
          }}
          onRemove={
            onRemove
              ? async () => {
                  await onRemove();
                  onClose();
                }
              : undefined
          }
          onSkip={onClose}
        />
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: "#FFFFFF" },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
  },
  headerTitle: { fontSize: 17, fontWeight: "700", color: "#0F172A" },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "#F1F5F9",
    alignItems: "center",
    justifyContent: "center",
  },
});
