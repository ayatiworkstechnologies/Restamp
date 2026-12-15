/**
 * Native Expo FileSystem adapter for persisting & checking picked Android/iOS
 * property photos before multipart upload. Safe no-op on Web.
 */
import { Platform } from "react-native";
import * as LegacyFileSystem from "expo-file-system/legacy";

export function getNativePhotoFs() {
  if (Platform.OS === "web") return null;
  return {
    documentDirectory: LegacyFileSystem.documentDirectory,
    getInfoAsync: LegacyFileSystem.getInfoAsync,
    copyAsync: LegacyFileSystem.copyAsync,
    makeDirectoryAsync: LegacyFileSystem.makeDirectoryAsync,
    deleteAsync: LegacyFileSystem.deleteAsync,
    readAsStringAsync: LegacyFileSystem.readAsStringAsync,
  };
}
