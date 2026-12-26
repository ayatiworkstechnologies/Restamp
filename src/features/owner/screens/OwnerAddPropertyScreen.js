import React, { useState, useEffect, useMemo, useRef } from "react";
import * as ImagePicker from "expo-image-picker";
import {
  View,
  Text,
  StyleSheet,
  StatusBar,
  TouchableOpacity,
  Image,
  Alert,
  Platform,
  Modal,
  TextInput,
  Keyboard,
} from "react-native";
import { ScrollView } from "../../../shared/components/KeyboardSafe.js";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  ArrowLeft,
  ArrowRight,
  Home,
  MapPin,
  Building,
  Building2,
  CheckCircle2,
  AlertTriangle,
  Upload,
  Crown,
  Sparkles,
  Layers,
  Edit,
  Plus,
  Minus,
  Check,
  X,
  Trash2,
  Star,
  Calendar,
  Phone,
  Mail,
  ChevronDown,
  ChevronUp,
  Camera,
  Image as ImageIcon,
  Compass,
  Shield,
  ShieldCheck,
  Eye,
  Info,
  Car,
  Clock,
  Lock,
  Users,
} from "../../../shared/components/HugeIcon.js";
import COLORS from "../../../shared/constants/colors.js";
import {
  formatPostedByBadge,
  POSTED_AS_OPTIONS,
} from "../../../shared/utils/propertyClassification.js";
import { PostedAsBadge } from "../../../shared/components/PostedAsBadge.js";
import { useOwner } from "../context/OwnerContext.js";
import { useAuth } from "../../auth/context/AuthContext.js";
import { createOwnerListing, updateOwnerListing, buildUpdatePayload, resolveEditingListingId, resolveAddPropertyMode, toEditForm, headerExitAction, isValidIndianPincode, INDIAN_PINCODE_ERROR, isValidOwnerEmail, OWNER_EMAIL_ERROR, freshAddParams, fetchOwnerListing, submitListing, isLocalPhotoUri, uploadListingPhoto, createDraft, updateDraft, fetchDraft, deleteDraft, syncIdSetWithPhotos, pendingLocalPhotos, MAX_AREA_SQFT, MAX_TOTAL_FLOORS, MAX_PRICE_RUPEES, parseOwnerNumeric, isValidOwnerPhone, orderPhotosWithCoverFirst, normalizeUploadFile, completeListingPhotos, isPhotosIncompleteError, photosExpectedFor, formatBhkChip } from "../api/owner.js";
import { reraError, reraDisplay } from "../../../shared/utils/reraCore.js";
import { applyPickedPlaceToFormState, matchState } from "../utils/locationCascade.js";
import { getNativePhotoFs } from "../utils/expoPhotoFs.js";
import {
  persistPickedPhotoUri,
  verifyOrRecoverUploadUri,
  alignPhotoMetadataWithFileContent,
  cleanupManagedPhotoUri,
  reconcileFailedIdsAfterRetry,
  shouldBypassSubscriptionGate,
  retryLog,
  retryLocalError,
  describePhotoUri,
} from "../utils/photoUploadStorage.js";
import LocationAutocompleteFields from "../components/LocationAutocompleteFields.js";
import ReraSection from "../components/ReraSection.js";
import { fetchIndianStates } from "../../../shared/api/locations.js";
import { scrollScrollViewToTop } from "../utils/addPropertyScroll.js";
import StepIndicator from "../components/StepIndicator.js";
import LocationPickerModal from "../components/LocationPickerModal.js";
import PropertyLocationMap from "../../../shared/components/PropertyLocationMap";
import {
  normalizeLocation,
  isCompleteLocation,
  formatCoordinates,
  locationErrorMessage,
  locationFromListing,
  LOCATION_REQUIRED_MESSAGE,
} from "../../../shared/utils/propertyLocationCore.js";
import FormInput from "../components/FormInput.js";
import SelectionChip from "../components/SelectionChip.js";
import ConfirmationModal from "../components/ConfirmationModal.js";
import PropertyGalleryModal from "../../buyer/components/PropertyGalleryModal.js";
import SafeImage from "../../../shared/components/SafeImage.js";

const RENT_STEPS = [
  { step: 1, label: "Basic", fullLabel: "Add Property" },
  { step: 2, label: "Location", fullLabel: "Property Location" },
  { step: 3, label: "Details", fullLabel: "Property Details" },
  { step: 4, label: "Pricing", fullLabel: "Rent & Deposit" },
  { step: 5, label: "Photos", fullLabel: "Photos & Details" },
  { step: 6, label: "Amenities", fullLabel: "Amenities" },
  { step: 7, label: "Review", fullLabel: "Review Property" },
];

const RESIDENTIAL_TYPES = [
  "Apartment",
  "Home / Villa",
  "Builder Floor",
  "Plot",
  "Land",
  "Studio Apartment",
];

// Plot, Land and Commercial Land have no bedrooms/BHK/floors.
const isLandType = (type) =>
  type === "Plot" ||
  type === "Land" ||
  type === "Plot / Land" ||
  type === "Commercial Land";

const COMMERCIAL_TYPES = [
  "Office",
  "Shop",
  "Showroom",
  "Commercial Building",
  "Warehouse / Godown",
  "Commercial Land",
  "Co-working Space",
];

const BHK_OPTIONS = ["1 RK", "1 BHK", "2 BHK", "3 BHK", "4 BHK", "4+ BHK"];

const BEDROOMS_OPTIONS = ["1", "2", "3", "4", "5", "5+"];
const BATHROOMS_OPTIONS = ["1", "2", "3", "4", "4+"];
const BALCONIES_OPTIONS = ["0", "1", "2", "3", "3+"];

const AVAILABILITY_STATUS_OPTIONS = [
  "Ready to Move",
  "Under Construction",
  "New Launch",
];
const PROPERTY_AGE_OPTIONS = [
  "0–1 Year",
  "1–5 Years",
  "5–10 Years",
  "10+ Years",
];

const MAINTENANCE_FREQUENCY_OPTIONS = ["Monthly", "Quarterly", "Yearly"];
const TENANT_PREFERENCES = ["Family", "Bachelor", "Company", "Any"];
const LOCK_IN_OPTIONS = ["None", "6 Months", "1 Year", "2 Years"];
const AGREEMENT_DURATIONS = ["11 Months", "1 Year", "2 Years", "3 Years", "5 Years"];

const OTHER_ROOMS_OPTIONS = [
  "Pooja Room",
  "Study Room",
  "Servant Room",
  "Store Room",
  "Others",
];

const FURNISHING_OPTIONS = ["Unfurnished", "Semi-Furnished", "Furnished"];

const OWNERSHIP_OPTIONS = [
  "Freehold",
  "Leasehold",
  "Co-operative Society",
  "Power of Attorney",
];

const INITIAL_PROPERTY_FEATURES = [
  "Recently Renovated",
  "Vastu Compliant",
  "High Ceiling",
  "False Ceiling Lighting",
  "Corner Property",
  "Pet Friendly",
  "RERA Approved",
  "Brand New Construction",
];

const EXTRA_PROPERTY_FEATURES = [
  "Gated Community",
  "Modular Kitchen",
  "Solar Water Heater",
  "EV Charging Station",
  "Wheelchair Accessible",
  "Servant Quarters",
  "Natural Daylight",
  "Private Terrace",
];

const INITIAL_AMENITIES = [
  "Lift",
  "Security Guard",
  "CCTV",
  "Club House",
  "Gym",
  "Power Backup",
  "Park",
  "Swimming Pool",
  "Visitor Parking",
  "Intercom",
];

const EXTRA_AMENITIES = [
  "Children's Play Area",
  "Fire Fighting System",
  "Rainwater Harvesting",
  "Piped Gas",
  "Community Hall",
  "Waste Disposal",
];

const OPEN_SIDES_OPTIONS = ["1", "2", "3", "3+"];
const OVERLOOKING_OPTIONS = [
  "Pool",
  "Park",
  "Club",
  "Main Road",
  "Sea Facing",
  "Others",
];
const POWER_BACKUP_OPTIONS = ["None", "Partial", "Full"];
const PROPERTY_FACING_OPTIONS = [
  "North",
  "South",
  "East",
  "West",
  "North-East",
  "North-West",
  "South-East",
  "South-West",
];

const PHOTO_CATEGORIES = [
  "Living Room",
  "Bedroom",
  "Kitchen",
  "Bathroom",
  "Balcony",
  "Exterior",
  "Floor Plan",
];

// New listings start with no photos: the user picks real device images below.
// (Previously preloaded with remote sample URLs — replaced by real uploads.)
const DEFAULT_SAMPLE_PHOTOS = [];

export default function OwnerAddPropertyScreen({ route, navigation }) {
  const {
    addProperty,
    subscription,
    ownerProfile,
    ownerPlanStatus,
    refreshPlans,
  } = useOwner();
  const { user: authUser } = useAuth();

  // Explicit mode resolution: "create" | "draft" | "edit".
  // Drafts resume ONLY when entered via mode: "draft" (Drafts section).
  // Edit is identified ONLY by the persistent listing id when mode === "edit".
  const entryMode = useMemo(() => resolveAddPropertyMode(route?.params), [route?.params]);
  const editingListingId = useMemo(
    () => (entryMode.mode === "edit" ? resolveEditingListingId(route?.params) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [entryMode.mode, route?.params?.editingProperty, route?.params?.listingId, route?.params?.listing_id, route?.params?.resetForm]
  );
  const isEditing = entryMode.mode === "edit" && editingListingId !== null;
  // Baseline snapshot of the loaded listing for Edit-dirty tracking; null
  // until the detail fetch hydrates the form (counts as dirty).
  const [editBaselineSnapshot, setEditBaselineSnapshot] = useState(null);

  // Mode: initial selection modal or direct form step
  const [purposeSelected, setPurposeSelected] = useState(
    route?.params?.editingProperty?.purpose || route?.params?.purpose || "Rent"
  );
  const [currentStep, setCurrentStep] = useState(
    route?.params?.initialStep || 1
  );

  // Edit Mode Jump Modal
  const [showEditStepModal, setShowEditStepModal] = useState(false);
  const [showExitConfirmModal, setShowExitConfirmModal] = useState(false);
  const [showPhotoAddModal, setShowPhotoAddModal] = useState(false);
  const [selectedPhotoCategory, setSelectedPhotoCategory] = useState("Living Room");
  const [showDateModal, setShowDateModal] = useState(false);
  const [showGalleryModal, setShowGalleryModal] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const photoSeqRef = useRef(0);
  // Persisted { id, url } results keyed by local photo.id across edit retries
  // so previously uploaded photos are never lost before React state flushes.
  const editUploadedByIdRef = useRef({});
  const removedRemoteMediaIdsRef = useRef([]);
  const replacedRemoteMediaIdsRef = useRef([]);
  // Server submit failure message shown inline on Review (never navigates away).
  const [submitError, setSubmitError] = useState(null);
  // Persistent server drafts (listing_drafts): exactly ONE authoritative
  // draft store — no in-memory parallel system.
  const [draftId, setDraftId] = useState(
    () =>
      resolveAddPropertyMode(route?.params).mode === "draft"
        ? (route?.params?.draftId ?? route?.params?.draft?.id ?? null)
        : null
  );
  const [savingDraft, setSavingDraft] = useState(false);
  // JSON snapshot of the last saved (or hydrated) form; null = never saved.
  const [lastSavedSnapshot, setLastSavedSnapshot] = useState(null);
  // Upload-after-publish retry, keyed by stable photo `id` (never indexes):
  // - pendingListingId: real listing created, uploads still outstanding.
  // - failedUploadIds: photo ids whose last upload attempt failed.
  // - uploadedOkIds: photo ids confirmed uploaded (never re-uploaded).
  // - uploadError: current upload failure message (separate from publish's
  //   submitError so deleting photos clears only upload errors).
  // None of these are persisted into drafts (see collectFormSnapshot).
  const [pendingListingId, setPendingListingId] = useState(null);
  const [failedUploadIds, setFailedUploadIds] = useState([]);
  const [uploadedOkIds, setUploadedOkIds] = useState([]);
  const [uploadError, setUploadError] = useState(null);

  // Step 1: Basic Details
  const [postedAs, setPostedAs] = useState(
    route?.params?.editingProperty?.postedAs || ""
  ); // "" | "OWNER" | "MEDIATOR"
  const [lookingTo, setLookingTo] = useState(
    route?.params?.editingProperty?.lookingTo ||
      (route?.params?.editingProperty?.purpose === "Sell" || route?.params?.editingProperty?.purpose === "Resale"
        ? "Resale"
        : route?.params?.editingProperty?.purpose === "New" || route?.params?.editingProperty?.purpose === "Buy"
        ? "New"
        : route?.params?.editingProperty?.purpose) ||
      (route?.params?.purpose === "Sell" || route?.params?.purpose === "Resale"
        ? "Resale"
        : route?.params?.purpose === "New" || route?.params?.purpose === "Buy"
        ? "New"
        : route?.params?.purpose) ||
      "Rent"
  ); // New | Rent | Resale | Lease
  const [category, setCategory] = useState("Residential"); // Residential | Commercial
  const [propertyType, setPropertyType] = useState("");
  const [bhk, setBhk] = useState("");
  const [phoneNumber, setPhoneNumber] = useState(
    // New listings prefill the authenticated user's registered phone when
    // available, else blank. Never a demo/hardcoded number.
    ((ownerProfile?.phone || authUser?.phone || "")).trim()
  );
  const [email, setEmail] = useState(
    // New-listing email always starts blank (never a demo address).
    ((ownerProfile?.email || "")).trim()
  );

  // Step 2: Location (Pan-India: no hardcoded city/state prefill)
  const [stateName, setStateName] = useState("");
  const [stateCode, setStateCode] = useState("");
  const [indianStates, setIndianStates] = useState([]);

  useEffect(() => {
    let active = true;
    fetchIndianStates()
      .then((items) => {
        if (active && Array.isArray(items) && items.length > 0) {
          setIndianStates(items);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  const [city, setCity] = useState("");
  const [district, setDistrict] = useState("");
  const [locality, setLocality] = useState("");
  // Pincode is required (6-digit Indian PIN code starting with 1-9). Empty by
  // default — never prefilled with a fake value. Validated on Location step and
  // again before submit.
  const [pincode, setPincode] = useState("");
  // Autocomplete database ids (never persisted; re-derived from names after
  // a draft / edit hydration). City is derived, not asked for.
  const [stateId, setStateId] = useState(null);
  const [districtId, setDistrictId] = useState(null);
  const [localityId, setLocalityId] = useState(null);
  // Optional RERA registration: "Yes" | "No" | "" (not answered).
  const [hasRera, setHasRera] = useState("");
  const [reraNumber, setReraNumber] = useState("");
  const [subLocality, setSubLocality] = useState("");
  const [apartmentSociety, setApartmentSociety] = useState("");
  const [houseNo, setHouseNo] = useState("");
  const [landmark, setLandmark] = useState("");
  // Exact map pin chosen with the Google Maps picker:
  // { latitude, longitude, googlePlaceId, formattedAddress } or null.
  // Never defaulted (no placeholder city coordinate, no GPS auto-fill).
  // Lives at screen level so it survives moving between steps, and is part
  // of the draft snapshot / Edit baseline below.
  const [propertyLocation, setPropertyLocation] = useState(null);
  const [locationPickerOpen, setLocationPickerOpen] = useState(false);

  // Step 3: Property Details (empty defaults — never prefilled with fabricated numbers)
  const [bedrooms, setBedrooms] = useState("");
  const [bathrooms, setBathrooms] = useState("");
  const [balconies, setBalconies] = useState("");
  const [carpetArea, setCarpetArea] = useState("");
  const [builtUpArea, setBuiltUpArea] = useState("");
  const [superBuiltUpArea, setSuperBuiltUpArea] = useState("");
  const [totalFloors, setTotalFloors] = useState("");
  const [floorOn, setFloorOn] = useState("");
  const [duplex, setDuplex] = useState("");
  const [availabilityStatus, setAvailabilityStatus] = useState("");
  const [propertyAge, setPropertyAge] = useState("");

  // Step 4: Pricing (empty defaults — owner enters real figures)
  const [monthlyRent, setMonthlyRent] = useState("");
  const [securityDeposit, setSecurityDeposit] = useState("");
  const [maintenanceCharges, setMaintenanceCharges] = useState("");
  const [maintenanceFrequency, setMaintenanceFrequency] = useState("");
  const [rentNegotiable, setRentNegotiable] = useState("");
  const [availableFrom, setAvailableFrom] = useState("");
  const [tenantPreference, setTenantPreference] = useState("");
  const [lockInPeriod, setLockInPeriod] = useState("");
  const [preferredAgreementDuration, setPreferredAgreementDuration] = useState("");

  // Step 5: Photos & Details
  const [photosList, setPhotosList] = useState(DEFAULT_SAMPLE_PHOTOS);
  const [otherRooms, setOtherRooms] = useState([]);
  const [furnishing, setFurnishing] = useState("");
  const [coveredParking, setCoveredParking] = useState(0);
  const [openParking, setOpenParking] = useState(0);
  const [description, setDescription] = useState("");

  // Step 6: Amenities
  const [ownership, setOwnership] = useState("");
  const [propertyFeatures, setPropertyFeatures] = useState([]);
  const [showAllFeatures, setShowAllFeatures] = useState(false);
  const [selectedAmenities, setSelectedAmenities] = useState([]);
  const [showAllAmenities, setShowAllAmenities] = useState(false);
  const [openSides, setOpenSides] = useState("");
  const [overlooking, setOverlooking] = useState("");
  const [powerBackup, setPowerBackup] = useState("");
  const [propertyFacing, setPropertyFacing] = useState("");
  // Optional display name for the listing; empty = auto "2 BHK Apartment".
  const [propertyName, setPropertyName] = useState("");

  // Errors state
  const [errors, setErrors] = useState({});
  const [showRenewModal, setShowRenewModal] = useState(false);

  // Active preview image in Step 7
  const [activePreviewIndex, setActivePreviewIndex] = useState(0);

  // Main form ScrollView ref & step-change scroll-to-top guard.
  const mainScrollRef = useRef(null);
  const pendingScrollResetRef = useRef(false);
  const prevScrollKeyRef = useRef(null);
  const [scrollResetSeq, setScrollResetSeq] = useState(0);
  const bumpScrollReset = () => setScrollResetSeq((n) => n + 1);

  useEffect(() => {
    const key = `${currentStep}:${scrollResetSeq}`;
    if (prevScrollKeyRef.current === key) return;
    const isStepTransition = prevScrollKeyRef.current !== null;
    prevScrollKeyRef.current = key;
    if (isStepTransition) {
      Keyboard.dismiss();
    }
    pendingScrollResetRef.current = true;
    scrollScrollViewToTop(mainScrollRef.current);
    let cancelled = false;
    const rafId =
      typeof requestAnimationFrame === "function"
        ? requestAnimationFrame(() => {
            if (!cancelled) scrollScrollViewToTop(mainScrollRef.current);
          })
        : null;
    return () => {
      cancelled = true;
      if (rafId !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(rafId);
      }
    };
  }, [currentStep, scrollResetSeq]);

  // Handle route params on mount / mode switches (create | edit | draft)
  useEffect(() => {
    const resolved = resolveAddPropertyMode(route?.params);

    if (resolved.mode === "create") {
      const shouldReset =
        !!route?.params?.resetForm ||
        route?.params?.mode === "create" ||
        draftId !== null ||
        pendingListingId !== null ||
        editBaselineSnapshot !== null;
      if (shouldReset) {
        // Full fresh-form restore so no previously edited property or draft can
        // leak into a new property (photos, contacts, draftId and step included).
        const fresh = normalizeDraftData({});
        fresh.phoneNumber = ((ownerProfile?.phone || authUser?.phone || "")).trim();
        fresh.email = ((ownerProfile?.email || "")).trim();
        hydrateForm(fresh);
        setCurrentStep(1);
        setErrors({});
        setSubmitError(null);
        setEditBaselineSnapshot(null);
        setActivePreviewIndex(0);
        setShowEditStepModal(false);
        setDraftId(null);
        setLastSavedSnapshot(null);
        setPendingListingId(null);
        setFailedUploadIds([]);
        setUploadedOkIds([]);
        setUploadError(null);
        if (route?.params?.purpose) {
          setLookingTo(
            route.params.purpose === "Sell" || route.params.purpose === "Resale"
              ? "Resale"
              : route.params.purpose === "New" || route.params.purpose === "Buy"
              ? "New"
              : route.params.purpose
          );
        }
        bumpScrollReset();
      }
      if (route?.params?.initialStep) {
        setCurrentStep(route.params.initialStep);
      }
      return undefined;
    }

    if (resolved.mode === "edit") {
      // Edit mode: clear any previous draft state and use backend listing detail
      // as the SOLE hydration source.
      setDraftId(null);
      setLastSavedSnapshot(null);
      if (route?.params?.initialStep) {
        setCurrentStep(route.params.initialStep);
      }
      if (!resolved.listingId) {
        Alert.alert(
          "Could Not Load Listing",
          "This listing cannot be edited because its listing ID is missing."
        );
        navigation.goBack();
        return undefined;
      }
      let cancelled = false;
      setEditBaselineSnapshot(null);
      setSubmitError(null);
      fetchOwnerListing(resolved.listingId).then(
        (detail) => {
          if (cancelled) return;
          const form = toEditForm(detail);
          if (!form) {
            Alert.alert(
              "Could Not Load Listing",
              "This listing is no longer available."
            );
            navigation.goBack();
            return;
          }
          applyEditForm(form);
          bumpScrollReset();
          setEditBaselineSnapshot(JSON.stringify(editSnapshotOf(form, route?.params?.initialStep || 1)));
        },
        () => {
          if (cancelled) return;
          Alert.alert(
            "Could Not Load Listing",
            "Please check your connection and try again."
          );
          navigation.goBack();
        }
      );
      return () => {
        cancelled = true;
      };
    }

    // Draft resume mode (ONLY triggered from Drafts section with explicit draftId).
    setEditBaselineSnapshot(null);
    setSubmitError(null);
    if (
      route?.params?.draft &&
      (!resolved.draftId || String(route.params.draft.id) === String(resolved.draftId))
    ) {
      hydrateFromServerDraft(route.params.draft);
      bumpScrollReset();
      return undefined;
    }
    if (resolved.draftId) {
      let cancelled = false;
      const id = resolved.draftId;
      setDraftId(id);
      fetchDraft(id).then(
        (draft) => {
          if (cancelled) return;
          hydrateFromServerDraft(draft);
          bumpScrollReset();
        },
        () => {
          if (cancelled) return;
          setDraftId(null);
          setLastSavedSnapshot(null);
          Alert.alert(
            "Could Not Load Draft",
            "This draft is no longer available. Starting a fresh form."
          );
        }
      );
      return () => {
        cancelled = true;
      };
    }
  }, [route?.params]);

  // ---- Persistent server drafts (single authoritative system) ----
  // Snapshot key order is fixed so JSON comparison is a reliable dirty check.
  const collectFormSnapshot = () => ({
    postedAs, lookingTo, category, propertyType, bhk, phoneNumber, email,
    state: stateName, stateCode, city, district, locality, pincode, subLocality, apartmentSociety,
    houseNo, landmark, bedrooms, bathrooms, balconies, carpetArea,
    builtUpArea, superBuiltUpArea, totalFloors, floorOn, duplex,
    availabilityStatus, propertyAge, monthlyRent, securityDeposit,
    maintenanceCharges, maintenanceFrequency, rentNegotiable, availableFrom,
    tenantPreference, lockInPeriod, preferredAgreementDuration,
    photosList: photosList.map((p) => ({
      id: p.id, url: p.url,
      fileName: p.fileName || null, mimeType: p.mimeType || null,
      fileSize: typeof p.fileSize === "number" ? p.fileSize : null,
      category: p.category || null, isCover: !!p.isCover,
    })),
    otherRooms, furnishing, coveredParking, openParking, description,
    ownership, propertyFeatures, selectedAmenities, openSides, overlooking,
    powerBackup, propertyFacing, propertyName, hasRera, reraNumber, propertyLocation, currentStep,
  });

  const FORM_DEFAULTS = {
    postedAs: "", lookingTo: "Rent", category: "Residential", propertyType: "",
    bhk: "", phoneNumber: "", email: "", state: "", stateCode: "", city: "",
    district: "", locality: "", pincode: "", subLocality: "",
    apartmentSociety: "", houseNo: "", landmark: "", bedrooms: "",
    bathrooms: "", balconies: "", carpetArea: "", builtUpArea: "",
    superBuiltUpArea: "", totalFloors: "", floorOn: "", duplex: "",
    availabilityStatus: "", propertyAge: "",
    monthlyRent: "", securityDeposit: "", maintenanceCharges: "",
    maintenanceFrequency: "", rentNegotiable: "",
    availableFrom: "", tenantPreference: "",
    lockInPeriod: "", preferredAgreementDuration: "",
    photosList: [], otherRooms: [], furnishing: "",
    coveredParking: 0, openParking: 0, description: "", ownership: "",
    propertyFeatures: [], selectedAmenities: [], openSides: "",
    overlooking: "", powerBackup: "", propertyFacing: "", propertyName: "",
    hasRera: "", reraNumber: "",
    propertyLocation: null,
    currentStep: 1,
  };

  // Merge a stored snapshot over defaults so hydration is deterministic and
  // the dirty baseline exactly matches the applied state.
  const normalizeDraftData = (data) => {
    const d = data && typeof data === "object" ? data : {};
    const merged = {};
    for (const key of Object.keys(FORM_DEFAULTS)) {
      if (key === "photosList") {
        merged.photosList = Array.isArray(d.photosList)
          ? d.photosList.map((p, idx) => ({
              id: p.id || `draft-photo-${idx}`,
              url: p.url || "",
              fileName: p.fileName || null,
              mimeType: p.mimeType || null,
              fileSize: typeof p.fileSize === "number" ? p.fileSize : null,
              category: p.category || null,
              isCover: !!p.isCover,
            }))
          : [];
      } else if (key === "propertyLocation") {
        // Drafts may hold no / partial / complete location; only a valid
        // coordinate pair is restored, anything else restores as "not set".
        merged.propertyLocation = normalizeLocation(d.propertyLocation);
      } else if (key === "postedAs") {
        const rawPostedAs = String(d.postedAs ?? d.posted_as ?? "").trim().toUpperCase();
        merged.postedAs =
          rawPostedAs === "OWNER" || rawPostedAs === "MEDIATOR" ? rawPostedAs : "";
      } else if (key === "propertyType") {
        const rawType = d.propertyType;
        if (rawType === "Home" || rawType === "Villa") {
          merged.propertyType = "Home / Villa";
        } else {
          merged.propertyType = rawType !== undefined && rawType !== null ? rawType : FORM_DEFAULTS.propertyType;
        }
      } else {
        merged[key] = d[key] !== undefined && d[key] !== null ? d[key] : FORM_DEFAULTS[key];
      }
    }
    return merged;
  };

  const hydrateForm = (snapshot) => {
    setPostedAs(snapshot.postedAs || "");
    setLookingTo(snapshot.lookingTo);
    setCategory(snapshot.category);
    setPropertyType(snapshot.propertyType);
    setBhk(snapshot.bhk);
    setPhoneNumber(snapshot.phoneNumber);
    setEmail(snapshot.email);
    setStateName(snapshot.state || "");
    setStateCode(snapshot.stateCode || "");
    setCity(snapshot.city || "");
    setDistrict(snapshot.district || "");
    setLocality(snapshot.locality);
    setPincode(snapshot.pincode);
    setSubLocality(snapshot.subLocality);
    setApartmentSociety(snapshot.apartmentSociety);
    setHouseNo(snapshot.houseNo);
    setLandmark(snapshot.landmark);
    setBedrooms(snapshot.bedrooms);
    setBathrooms(snapshot.bathrooms);
    setBalconies(snapshot.balconies);
    setCarpetArea(snapshot.carpetArea);
    setBuiltUpArea(snapshot.builtUpArea);
    setSuperBuiltUpArea(snapshot.superBuiltUpArea);
    setTotalFloors(snapshot.totalFloors);
    setFloorOn(snapshot.floorOn);
    setDuplex(snapshot.duplex);
    setAvailabilityStatus(snapshot.availabilityStatus);
    setPropertyAge(snapshot.propertyAge);
    setMonthlyRent(snapshot.monthlyRent);
    setSecurityDeposit(snapshot.securityDeposit);
    setMaintenanceCharges(snapshot.maintenanceCharges);
    setMaintenanceFrequency(snapshot.maintenanceFrequency);
    setRentNegotiable(snapshot.rentNegotiable);
    setAvailableFrom(snapshot.availableFrom);
    setTenantPreference(snapshot.tenantPreference);
    setLockInPeriod(snapshot.lockInPeriod);
    setPreferredAgreementDuration(snapshot.preferredAgreementDuration);
    setPhotosList(snapshot.photosList);
    setOtherRooms(snapshot.otherRooms);
    setFurnishing(snapshot.furnishing);
    setCoveredParking(snapshot.coveredParking);
    setOpenParking(snapshot.openParking);
    setDescription(snapshot.description);
    setOwnership(snapshot.ownership);
    setPropertyFeatures(snapshot.propertyFeatures);
    setSelectedAmenities(snapshot.selectedAmenities);
    setOpenSides(snapshot.openSides);
    setOverlooking(snapshot.overlooking);
    setPowerBackup(snapshot.powerBackup);
    setPropertyFacing(snapshot.propertyFacing);
    setPropertyName(snapshot.propertyName || "");
    setHasRera(snapshot.hasRera || "");
    setReraNumber(snapshot.hasRera === "Yes" ? snapshot.reraNumber || "" : "");
    setStateId(null);
    setDistrictId(null);
    setLocalityId(null);
    setPropertyLocation(normalizeLocation(snapshot.propertyLocation));
    setCurrentStep(snapshot.currentStep);
  };

  const buildDraftTitle = () =>
    propertyName.trim() ||
    (category === "Residential" && !isLandType(propertyType)
      ? [bhk, propertyType].filter(Boolean).join(" ") || "Residential Property"
      : [category, propertyType].filter(Boolean).join(" ") || "Property");

  const draftTransactionType = () => {
    if (lookingTo === "Resale") return "RESALE";
    if (lookingTo === "New") return "BUY";
    if (lookingTo === "Lease") return "LEASE";
    return "RENT";
  };

  const hydrateFromServerDraft = (draft) => {
    if (!draft) return;
    const snapshot = normalizeDraftData(draft.form_data);
    hydrateForm(snapshot);
    setDraftId(draft.id || null);
    setLastSavedSnapshot(JSON.stringify(snapshot));
    // Fresh upload context: transient retry/uploaded state never persists
    // into or out of drafts; rebuilt from current photos as needed.
    setPendingListingId(null);
    setFailedUploadIds([]);
    setUploadedOkIds([]);
    setUploadError(null);
  };

  // Apply a full Edit-hydration form (from toEditForm) to every step state.
  // Mirrors hydrateForm field-for-field; currentStep is left untouched so
  // resubmit-into-step flows (initialStep) keep working.
  const applyEditForm = (form) => {
    setPostedAs(form.postedAs || "OWNER");
    setLookingTo(form.lookingTo);
    setCategory(form.category);
    setPropertyType(form.propertyType);
    setBhk(form.bhk);
    setPhoneNumber(form.phoneNumber);
    setEmail(form.email);
    setStateName(form.state || "");
    setStateCode(form.stateCode || "");
    setCity(form.city);
    setDistrict(form.district);
    setLocality(form.locality);
    setPincode(form.pincode);
    setSubLocality(form.subLocality);
    setApartmentSociety(form.apartmentSociety);
    setHouseNo(form.houseNo);
    setLandmark(form.landmark);
    setBedrooms(form.bedrooms);
    setBathrooms(form.bathrooms);
    setBalconies(form.balconies);
    setCarpetArea(form.carpetArea);
    setBuiltUpArea(form.builtUpArea);
    setSuperBuiltUpArea(form.superBuiltUpArea);
    setTotalFloors(form.totalFloors);
    setFloorOn(form.floorOn);
    setDuplex(form.duplex);
    setAvailabilityStatus(form.availabilityStatus);
    setPropertyAge(form.propertyAge);
    setMonthlyRent(form.monthlyRent);
    setSecurityDeposit(form.securityDeposit);
    setMaintenanceCharges(form.maintenanceCharges);
    setMaintenanceFrequency(form.maintenanceFrequency);
    setRentNegotiable(form.rentNegotiable);
    setAvailableFrom(form.availableFrom);
    setTenantPreference(form.tenantPreference);
    setLockInPeriod(form.lockInPeriod);
    setPreferredAgreementDuration(form.preferredAgreementDuration);
    setPhotosList(form.photosList);
    setOtherRooms(form.otherRooms);
    setFurnishing(form.furnishing);
    setCoveredParking(form.coveredParking);
    setOpenParking(form.openParking);
    setDescription(form.description);
    setOwnership(form.ownership);
    setPropertyFeatures(form.propertyFeatures);
    setSelectedAmenities(form.selectedAmenities);
    setOpenSides(form.openSides);
    setOverlooking(form.overlooking);
    setPowerBackup(form.powerBackup);
    setPropertyFacing(form.propertyFacing);
    setPropertyName(form.propertyName || "");
    setHasRera(form.hasRera || "");
    setReraNumber(form.hasRera === "Yes" ? form.reraNumber || "" : "");
    setStateId(null);
    setDistrictId(null);
    setLocalityId(null);
    setPropertyLocation(normalizeLocation(form.propertyLocation));
    setErrors({});
    setSubmitError(null);
    // Fresh upload context for this listing (same rule as drafts: transient
    // retry/uploaded state is rebuilt from current photos as needed).
    setPendingListingId(null);
    setFailedUploadIds([]);
    setUploadedOkIds([]);
    setUploadError(null);
  };

  // Build the Edit-dirty baseline in collectFormSnapshot() key order/shape
  // (photo entries client-metadata-stripped in identical key order).
  const editSnapshotOf = (form, step) => ({
    postedAs: form.postedAs || "OWNER",
    lookingTo: form.lookingTo, category: form.category,
    propertyType: form.propertyType, bhk: form.bhk,
    phoneNumber: form.phoneNumber, email: form.email,
    state: form.state || "", stateCode: form.stateCode || "",
    city: form.city, district: form.district, locality: form.locality,
    pincode: form.pincode, subLocality: form.subLocality,
    apartmentSociety: form.apartmentSociety, houseNo: form.houseNo,
    landmark: form.landmark, bedrooms: form.bedrooms,
    bathrooms: form.bathrooms, balconies: form.balconies,
    carpetArea: form.carpetArea, builtUpArea: form.builtUpArea,
    superBuiltUpArea: form.superBuiltUpArea, totalFloors: form.totalFloors,
    floorOn: form.floorOn, duplex: form.duplex,
    availabilityStatus: form.availabilityStatus, propertyAge: form.propertyAge,
    monthlyRent: form.monthlyRent, securityDeposit: form.securityDeposit,
    maintenanceCharges: form.maintenanceCharges,
    maintenanceFrequency: form.maintenanceFrequency,
    rentNegotiable: form.rentNegotiable, availableFrom: form.availableFrom,
    tenantPreference: form.tenantPreference, lockInPeriod: form.lockInPeriod,
    preferredAgreementDuration: form.preferredAgreementDuration,
    photosList: (form.photosList || []).map((p) => ({
      id: p.id, url: p.url,
      fileName: p.fileName || null, mimeType: p.mimeType || null,
      fileSize: typeof p.fileSize === "number" ? p.fileSize : null,
      category: p.category || null, isCover: !!p.isCover,
    })),
    otherRooms: form.otherRooms, furnishing: form.furnishing,
    coveredParking: form.coveredParking, openParking: form.openParking,
    description: form.description, ownership: form.ownership,
    propertyFeatures: form.propertyFeatures,
    selectedAmenities: form.selectedAmenities, openSides: form.openSides,
    overlooking: form.overlooking, powerBackup: form.powerBackup,
    propertyFacing: form.propertyFacing, propertyName: form.propertyName || "",
    hasRera: form.hasRera || "", reraNumber: form.reraNumber || "",
    propertyLocation: normalizeLocation(form.propertyLocation), currentStep: step,
  });

  // Existing listings screen (Edit exit destination; the list refetches on
  // focus so the updated listing appears without appending a duplicate).
  // Also clears our own edit params first: a later bare Add tab press
  // supplies no params, so without this the completed/discarded edit would
  // be resurrected. Fresh Add buttons already send resetForm; on remount the
  // fresh params initialize a clean form. Only called from edit exits —
  // never from an in-progress new Add or draft flow — so no live progress
  // is ever wiped (this is why there is deliberately no blanket tabPress
  // reset, which could not tell a finished edit from one paused mid-way).
  const exitToProperties = () => {
    editUploadedByIdRef.current = {};
    removedRemoteMediaIdsRef.current = [];
    replacedRemoteMediaIdsRef.current = [];
    navigation.setParams(freshAddParams());
    navigation.navigate("OwnerNavigator", { screen: "Properties" });
  };

  // Clean/discard exit from Add/Draft mode: clears route params and transient
  // draft/upload state so the bottom "+" or other New Property CTAs never
  // reopen an exited draft.
  const exitToDashboard = () => {
    editUploadedByIdRef.current = {};
    removedRemoteMediaIdsRef.current = [];
    replacedRemoteMediaIdsRef.current = [];
    setDraftId(null);
    setLastSavedSnapshot(null);
    setPendingListingId(null);
    setFailedUploadIds([]);
    setUploadedOkIds([]);
    setUploadError(null);
    setSubmitError(null);
    navigation.setParams(freshAddParams());
    navigation.navigate("Dashboard");
  };

  // Top-left header exit: leaves the ENTIRE form from any step (never steps
  // back). Dirty forms reuse the existing exit-confirm modal; clean forms
  // exit directly (Add → Dashboard, Edit → Properties list).
  const handleHeaderBack = () => {
    setErrors({});
    const dirty = isEditing ? isEditDirty : isDraftDirty;
    const action = headerExitAction({ isEditing, dirty });
    if (action === "confirm") {
      setShowExitConfirmModal(true);
      return;
    }
    if (action === "exit-properties") {
      exitToProperties();
      return;
    }
    exitToDashboard();
  };

  // Edit-mode save (PATCH in place — createOwnerListing is NEVER called
  // here, so no duplicate listing can be produced). Returns true when the
  // save fully succeeded (caller navigates away); upload failures stay on
  // Review with retry state (same rule as Add).
  const handleUpdateProperty = async (serverId, newProperty, pin, coverPhotoObj) => {
    // Check pending local uploads FIRST: when new photos still need uploading,
    // omit media end-state from the initial PATCH so existing DB photos are
    // NEVER deleted before every new upload has succeeded.
    const uploads = orderedUploadsFor(pendingLocalPhotos(photosList, uploadedOkIds), coverPhotoObj);
    const hasDeferredMedia = uploads.length > 0;
    const payload = buildUpdatePayload(newProperty, { omitMediaEndState: hasDeferredMedia });
    const updated = await updateOwnerListing(serverId, payload);
    if (updated?.listing_id === undefined || updated?.listing_id === null) {
      throw new Error("Server did not return the updated listing.");
    }
    // Upload newly picked device files (cover first), capturing server URLs
    // so the final order/cover PATCH below references real gallery rows.
    // Already-uploaded and remote photos are never re-uploaded.
    let uploadedById = {};
    if (uploads.length > 0) {
      const { failures, uploadedById: uploaded } = await uploadPickedPhotos(serverId, uploads, {
        isRetry: Boolean(pendingListingId),
        isEdit: true,
      });
      uploadedById = uploaded;
      Object.entries(uploaded).forEach(([pid, res]) => {
        if (res && res.url) editUploadedByIdRef.current[pid] = res;
      });
      const failedIds = failures.map((f) => f.photo?.id).filter(Boolean);
      const okIds = uploads.map((p) => p.id).filter((id) => !failedIds.includes(id));
      setUploadedOkIds((prev) => Array.from(new Set([...prev, ...okIds])));
      if (pendingListingId) {
        setFailedUploadIds((prev) =>
          reconcileFailedIdsAfterRetry(prev, photosList, okIds, failedIds)
        );
      }
      if (failures.length > 0) {
        failUploadsStayOnReview(serverId, failures);
        return false;
      }
      // Final order/cover reconciliation now that every photo is server-side.
      // Includes surviving remote photos, newly uploaded photos, and any
      // photo uploaded in an earlier retry pass.
      const persistedMap = { ...editUploadedByIdRef.current, ...uploadedById };
      const mergedList = photosList.map((p) =>
        persistedMap[p.id] ? { ...p, url: persistedMap[p.id].url } : p
      );
      const endState = orderPhotosWithCoverFirst(mergedList, coverPhotoObj)
        .filter((p) => p && typeof p.url === "string" && p.url.startsWith("http"))
        .map((p) => ({ url: p.url, category: p.category || null }));
      if (endState.length !== mergedList.length && mergedList.some((p) => isLocalPhotoUri(p.url) && !persistedMap[p.id])) {
        failUploadsStayOnReview(serverId, [{ photo: null, message: "Some photos could not be verified after upload." }]);
        return false;
      }
      await updateOwnerListing(serverId, {
        photos: endState,
        images: endState.map((p) => p.url),
        photos_expected: endState.length || undefined,
      });
    }
    // Confirm the declared gallery size so the listing is not left waiting on photos.
    if (hasDeferredMedia || payload.photos_expected) {
      const confirmed = await confirmPhotosOrStay(serverId, { isRetry: Boolean(pendingListingId) });
      if (!confirmed) return false;
    }
    // Server-confirmed: refetch for gallery/cover truth, then exit to the
    // list (which refetches on focus). No addProperty (no duplicate), no
    // draft delete, no subscription increment — nothing new was created.
    // A listing that was REJECTED is resubmitted for re-review now that the
    // owner fixed it (backend REJECTED -> PENDING); other states are untouched.
    const fresh = await fetchOwnerListing(serverId).catch(() => null);
    if (fresh && fresh.verification_status === "REJECTED" && !locationFromListing(fresh)) {
      // Legacy rejected listing without a pin: the backend refuses the
      // resubmission until a location is set. Changes are saved; keep the
      // owner in the form on the Location step and open the picker.
      setCurrentStep(2);
      bumpScrollReset();
      setErrors((prev) => ({ ...prev, location: LOCATION_REQUIRED_MESSAGE }));
      Alert.alert(
        "Location Needed to Resubmit",
        "Your changes were saved. Set the property's exact map location, then save again to resubmit it for review."
      );
      setLocationPickerOpen(true);
      return false;
    }
    if (fresh && fresh.verification_status === "REJECTED") {
      try {
        await submitListing(serverId);
      } catch (e) {
        Alert.alert(
          "Saved, But Not Resubmitted",
          "Your changes were saved. Resubmission for re-review failed — please resubmit from My Properties."
        );
      }
    }
    editUploadedByIdRef.current = {};
    removedRemoteMediaIdsRef.current = [];
    replacedRemoteMediaIdsRef.current = [];
    setPendingListingId(null);
    setFailedUploadIds([]);
    setUploadedOkIds([]);
    setUploadError(null);
    setSubmitError(null);
    exitToProperties();
    return true;
  };

  // Save Draft button handler: POST on first save, PUT on repeat saves
  // (same draft_id → no duplicates). Updates button state, never alerts on
  // success; failures alert and stay put.
  const handleSaveDraftPress = async ({ exitAfter = false } = {}) => {
    if (savingDraft) return;
    setSavingDraft(true);
    try {
      const snapshot = collectFormSnapshot();
      const body = {
        transaction_type: draftTransactionType(),
        title: buildDraftTitle(),
        current_step: currentStep,
        form_data: snapshot,
      };
      const saved = draftId
        ? await updateDraft(draftId, body).catch(async (e) => {
            // Draft vanished server-side (deleted elsewhere): fall back to a
            // fresh create instead of failing the save.
            if (e?.status === 404) {
              setDraftId(null);
              return createDraft(body);
            }
            throw e;
          })
        : await createDraft(body);
      setDraftId(saved.id);
      setLastSavedSnapshot(JSON.stringify(snapshot));
      if (exitAfter) {
        navigation.setParams(freshAddParams());
        navigation.navigate("OwnerNavigator", {
          screen: "Properties",
          params: { initialTab: "Draft" },
        });
      }
      return saved;
    } catch (e) {
      const message =
        e?.kind === "offline"
          ? "No connection. Your progress is kept on this screen — try saving again."
          : e?.kind === "login" || e?.status === 401
            ? "Your session has expired. Please log in again, then save."
            : "Could not save your draft. Your progress is kept — please try again.";
      Alert.alert("Could Not Save Draft", message);
      return null;
    } finally {
      setSavingDraft(false);
    }
  };

  // Toggle multi-select chips
  const toggleItem = (list, setList, item) => {
    if (list.includes(item)) {
      setList(list.filter((x) => x !== item));
    } else {
      setList([...list, item]);
    }
  };

  // Photo handlers (real device images via expo-image-picker; remote
  // http(s) entries are legacy — only picked files are uploaded).
  const handlePickImages = async (cat) => {
    try {
      if (Platform.OS !== "web") {
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
          Alert.alert(
            "Photo Access Needed",
            "Please allow photo library access to add real property photos."
          );
          return;
        }
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsMultipleSelection: true,
        quality: 0.8,
      });
      if (result.canceled || !result.assets?.length) {
        return;
      }
      const remainingSlots = Math.max(0, 20 - photosList.length);
      if (remainingSlots === 0) {
        Alert.alert("Photo Limit Reached", "You can upload up to 20 photos per property.");
        return;
      }
      const accepted = [];
      const rejectedReasons = [];
      for (let idx = 0; idx < result.assets.length; idx += 1) {
        if (accepted.length >= remainingSlots) {
          rejectedReasons.push("Maximum 20 photos per listing reached.");
          break;
        }
        const asset = result.assets[idx];
        const rawUri = asset.uri || "";
        const uriName = rawUri.split(/[?#]/)[0].split("/").pop() || "";
        const normMime = (asset.mimeType || "").split(";")[0].trim().toLowerCase();
        const fallbackExt =
          normMime === "image/png"
            ? ".png"
            : normMime === "image/webp"
              ? ".webp"
              : normMime === "image/heic" || normMime === "image/heif"
                ? ".heic"
                : ".jpg";
        const derivedName = asset.fileName || (/\.(jpe?g|png|webp)$/i.test(uriName) ? uriName : (uriName.includes(".") ? uriName : `photo-${Date.now()}-${idx}${fallbackExt}`));
        const sizeVal = typeof asset.fileSize === "number" ? asset.fileSize : null;
        const photoId = `local-${Date.now()}-${++photoSeqRef.current}`;
        const nativeFs = getNativePhotoFs();
        const persisted = await persistPickedPhotoUri(
          {
            uri: rawUri,
            fileName: derivedName,
            photoId,
            mimeType: asset.mimeType || null,
            fileSize: sizeVal,
          },
          { fs: nativeFs, os: Platform.OS }
        );
        const effectiveUri = persisted.uri || rawUri;
        const effectiveSize = persisted.fileSize ?? sizeVal;
        const aligned = await alignPhotoMetadataWithFileContent(
          {
            uri: effectiveUri,
            fileName: derivedName,
            mimeType: asset.mimeType || null,
          },
          { fs: nativeFs, os: Platform.OS }
        );
        let normalized;
        try {
          normalized = normalizeUploadFile({
            uri: effectiveUri,
            name: aligned.fileName,
            type: aligned.mimeType || null,
            size: effectiveSize,
          });
        } catch (err) {
          if (persisted.persisted && effectiveUri) {
            await cleanupManagedPhotoUri(effectiveUri, { fs: nativeFs });
          }
          rejectedReasons.push(err?.message || `${derivedName} could not be added.`);
          continue;
        }
        accepted.push({
          id: photoId,
          url: effectiveUri,
          fileName: normalized.name,
          mimeType: normalized.type,
          fileSize: effectiveSize,
          category: cat,
          isCover: false,
        });
      }
      if (accepted.length > 0) {
        const base = photosList.length === 0;
        setPhotosList((prev) => {
          const merged = [...prev, ...accepted].slice(0, 20);
          if (base && merged.length > 0 && !merged.some((p) => p.isCover)) {
            merged[0] = { ...merged[0], isCover: true };
          }
          return merged;
        });
        setShowPhotoAddModal(false);
      }
      if (rejectedReasons.length > 0) {
        Alert.alert("Some Photos Were Not Added", rejectedReasons[0]);
      }
    } catch (e) {
      Alert.alert(
        "Could Not Pick Photos",
        e?.message || "Please try again."
      );
    }
  };

  const handleRemovePhoto = (id) => {
    const removed = photosList.find((p) => p.id === id);
    if (removed && removed.mediaId && Number.isInteger(removed.mediaId) && removed.mediaId > 0) {
      if (!removedRemoteMediaIdsRef.current.includes(removed.mediaId)) {
        removedRemoteMediaIdsRef.current.push(removed.mediaId);
      }
    }
    if (removed && removed.url) {
      cleanupManagedPhotoUri(removed.url, { fs: getNativePhotoFs() });
    }
    const remaining = photosList.filter((p) => p.id !== id);
    if (remaining.length > 0 && !remaining.some((p) => p.isCover)) {
      remaining[0].isCover = true;
    }
    // Synchronize ALL transient upload state by stable photo id so a deleted
    // photo never lingers in retry/error queues (ids are unique per pick, so
    // duplicate filenames stay distinct). Clearing the last failure also
    // clears the stale upload error message.
    const syncedFailed = syncIdSetWithPhotos(failedUploadIds, remaining);
    setFailedUploadIds(syncedFailed);
    if (failedUploadIds.length > 0 && syncedFailed.length === 0) {
      setUploadError(null);
    }
    setUploadedOkIds(syncIdSetWithPhotos(uploadedOkIds, remaining));
    setPhotosList(remaining);
    setActivePreviewIndex((prev) =>
      remaining.length === 0 ? 0 : Math.min(prev, remaining.length - 1)
    );
  };

  const handleSetCoverPhoto = (id) => {
    setPhotosList((prev) => {
      const updated = prev.map((p) => ({
        ...p,
        isCover: p.id === id,
      }));
      return orderPhotosWithCoverFirst(updated);
    });
    setActivePreviewIndex(0);
  };

  const handleMovePhoto = (index, direction) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= photosList.length) return;
    const updated = [...photosList];
    const temp = updated[index];
    updated[index] = updated[targetIndex];
    updated[targetIndex] = temp;
    setPhotosList(updated);
  };

  // Step Validation
  const validateStep = (step) => {
    const newErrors = {};

    if (step === 1) {
      if (!isEditing && postedAs !== "OWNER" && postedAs !== "MEDIATOR") {
        newErrors.postedAs = "Please select whether you are posting as Owner or Mediator";
      }
      if (!isValidOwnerPhone(phoneNumber)) {
        newErrors.phoneNumber = "Please enter a valid 10-digit Indian mobile number (or +country code)";
      }
      // Email is optional: blank/whitespace-only is valid (maps to null and
      // never blocks Next/Draft/Publish). A present address must be
      // well-formed.
      if (!isValidOwnerEmail(email)) {
        newErrors.email = OWNER_EMAIL_ERROR;
      }
      if (!propertyType) {
        newErrors.propertyType = "Please select a property type";
      }
      if (category === "Residential" && !isLandType(propertyType) && !bhk) {
        newErrors.bhk = "Please select a BHK configuration";
      }
    }

    if (step === 2) {
      if (!stateName || !stateName.trim()) newErrors.state = "State is required";
      else if (stateName.trim().length > 100) newErrors.state = "State must be 100 characters or fewer";
      else if (indianStates.length > 0 && !matchState(indianStates, stateName)) {
        newErrors.state = "Select a state or union territory from the list";
      }
      if (!district || !district.trim()) newErrors.district = "District is required";
      else if (district.trim().length > 255) newErrors.district = "District must be 255 characters or fewer";
      if (!locality || !locality.trim()) newErrors.locality = "Locality is required";
      else if (locality.trim().length > 255) newErrors.locality = "Locality must be 255 characters or fewer";
      const combinedAddress = [houseNo, apartmentSociety, subLocality, locality]
        .map((v) => String(v || "").trim())
        .filter(Boolean)
        .join(", ");
      if (combinedAddress.length > 500) {
        newErrors.locality = newErrors.locality || "Combined address details must be 500 characters or fewer";
      }
      const pin = (pincode || "").trim();
      if (!pin) {
        newErrors.pincode = "Pincode is required";
      } else if (!isValidIndianPincode(pin)) {
        newErrors.pincode = INDIAN_PINCODE_ERROR;
      }
      // New listings need the exact map pin before they can be submitted.
      // Editing a legacy listing without a pin stays allowed (unrelated
      // edits keep working); drafts never run this validation.
      if (!isEditing && !isCompleteLocation(propertyLocation)) {
        newErrors.location = LOCATION_REQUIRED_MESSAGE;
      }
    }

    if (step === 3) {
      const reraMsg = reraError(hasRera, reraNumber);
      if (reraMsg) newErrors.reraNumber = reraMsg;
      const carpetNum = parseOwnerNumeric(carpetArea);
      if (carpetNum === null || isNaN(carpetNum) || carpetNum < 1 || carpetNum > MAX_AREA_SQFT) {
        newErrors.carpetArea = "Enter a valid carpet area in sq.ft";
      }
      if (String(builtUpArea ?? "").trim()) {
        const builtNum = parseOwnerNumeric(builtUpArea);
        if (builtNum === null || isNaN(builtNum) || builtNum < 1 || builtNum > MAX_AREA_SQFT) {
          newErrors.builtUpArea = "Enter a valid built-up area in sq.ft";
        }
      }
      if (String(superBuiltUpArea ?? "").trim()) {
        const superNum = parseOwnerNumeric(superBuiltUpArea);
        if (superNum === null || isNaN(superNum) || superNum < 1 || superNum > MAX_AREA_SQFT) {
          newErrors.superBuiltUpArea = "Enter a valid super built-up area in sq.ft";
        }
      }
      if (!isLandType(propertyType)) {
        const tfNum = parseOwnerNumeric(totalFloors);
        if (tfNum === null || isNaN(tfNum) || tfNum < 1 || tfNum > MAX_TOTAL_FLOORS) {
          newErrors.totalFloors = "Enter valid total floors (1 or more)";
        }
        const trimmedFloor = String(floorOn ?? "").trim();
        if (!trimmedFloor) {
          newErrors.floorOn = "Property on floor is required";
        } else {
          const flNum = parseOwnerNumeric(trimmedFloor);
          if (flNum !== null && !isNaN(flNum)) {
            if (flNum < 0) {
              newErrors.floorOn = "Enter a valid floor number";
            } else if (tfNum !== null && !isNaN(tfNum) && flNum > Math.round(tfNum)) {
              newErrors.floorOn = "Property floor cannot exceed total floors";
            }
          }
        }
      }
    }

    if (step === 4) {
      const priceNum = parseOwnerNumeric(monthlyRent);
      if (priceNum === null || isNaN(priceNum) || priceNum < 1 || priceNum > MAX_PRICE_RUPEES) {
        newErrors.monthlyRent =
          lookingTo === "Resale"
            ? "Enter a valid resale price (₹1 or more)"
            : lookingTo === "New"
            ? "Enter a valid expected price (₹1 or more)"
            : "Enter a valid monthly rent amount (₹1 or more)";
      }
      if (lookingTo !== "Resale" && lookingTo !== "New") {
        const depNum = parseOwnerNumeric(securityDeposit);
        if (depNum === null || isNaN(depNum) || depNum < 1 || depNum > MAX_PRICE_RUPEES) {
          newErrors.securityDeposit = "Security deposit amount is required";
        }
        if (!availableFrom) {
          newErrors.availableFrom = "Available from date is required";
        }
      } else if (String(securityDeposit ?? "").trim()) {
        const tokenNum = parseOwnerNumeric(securityDeposit);
        if (tokenNum === null || isNaN(tokenNum) || tokenNum < 0 || tokenNum > MAX_PRICE_RUPEES) {
          newErrors.securityDeposit = "Enter a valid booking / token amount";
        }
      }
      if (String(maintenanceCharges ?? "").trim()) {
        const maintNum = parseOwnerNumeric(maintenanceCharges);
        if (maintNum === null || isNaN(maintNum) || maintNum < 0 || maintNum > MAX_PRICE_RUPEES) {
          newErrors.maintenanceCharges = "Enter valid maintenance charges";
        }
      }
    }

    if (step === 5) {
      if (photosList.length === 0) {
        newErrors.photos = "Please add at least one property photo";
      }
      if (!description || description.trim().length < 10) {
        newErrors.description = "Please add a description (at least 10 characters)";
      }
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleNext = () => {
    if (validateStep(currentStep)) {
      setErrors({});
      setCurrentStep((prev) => Math.min(7, prev + 1));
    } else {
      bumpScrollReset();
      Alert.alert(
        "Please Complete Required Fields",
        "Fill in all highlighted required fields before proceeding."
      );
    }
  };

  const handleBack = () => {
    setErrors({});
    if (currentStep > 1) {
      setCurrentStep(currentStep - 1);
    } else {
      setShowExitConfirmModal(true);
    }
  };

  // Final Publish Handler
  // SUCCESS: POST /owner/listings succeeds with a real listing_id -> add the
  // server-confirmed listing locally (status pending, never verified) and only
  // then navigate to OwnerPublishSuccess.
  // FAILURE: stay on Review, show a useful error, keep all form data, never
  // show Publish Success and never create fake local "published" state.
  //
  // Photo flow (upload-after-publish): remote http(s) photos ride along in
  // the create payload; user-picked device files are uploaded one by one to
  // POST /owner/listings/{id}/photos AFTER the listing exists (cover first
  // so it lands on order_index 0). If any upload fails we stay on Review
  // with the real listing_id retained for retry — never a duplicate listing,
  // never fake success.
  const uploadPickedPhotos = async (listingId, photos, { isRetry = false, isEdit = false } = {}) => {
    const failures = [];
    const uploadedById = {};
    const recoveredUriById = {};
    const nativeFs = getNativePhotoFs();
    const replacedSet = new Set(replacedRemoteMediaIdsRef.current);
    const availableReplaceIds = isEdit
      ? removedRemoteMediaIdsRef.current.filter((rid) => !replacedSet.has(rid))
      : [];
    const survivingRemoteCount = photosList.filter((p) => p && p.mediaId && !isLocalPhotoUri(p.url)).length;
    let serverPhotoCount = survivingRemoteCount + Object.keys(editUploadedByIdRef.current).length + availableReplaceIds.length;
    for (const photo of photos) {
      let uploadUri = photo.url;
      let uploadSize = photo.fileSize;
      try {
        if (isRetry) {
          retryLog("Failed photo metadata", {
            id: photo.id,
            fileName: photo.fileName || null,
            mimeType: photo.mimeType || null,
            fileSize: photo.fileSize ?? null,
            category: photo.category || null,
            isCover: Boolean(photo.isCover),
            clientUploadId: photo.id,
          });
          retryLog("Original image URI", {
            id: photo.id,
            uri: describePhotoUri(photo.url),
          });
        }
        const checked = await verifyOrRecoverUploadUri(
          {
            uri: photo.url,
            fileName: photo.fileName,
            photoId: photo.id,
            mimeType: photo.mimeType,
            fileSize: photo.fileSize,
          },
          { fs: nativeFs, os: Platform.OS }
        );
        uploadUri = checked.uri;
        uploadSize = checked.size;
        const uploadName = checked.fileName || photo.fileName;
        const uploadType = checked.mimeType || photo.mimeType;
        if (
          (checked.recovered && uploadUri !== photo.url) ||
          uploadName !== photo.fileName ||
          uploadType !== photo.mimeType
        ) {
          recoveredUriById[photo.id] = {
            url: uploadUri,
            fileSize: uploadSize,
            fileName: uploadName,
            mimeType: uploadType,
          };
        }
        if (isRetry) {
          retryLog("URI accessibility check", {
            id: photo.id,
            accessible: Boolean(checked.accessible),
            recovered: Boolean(checked.recovered),
            size: uploadSize ?? null,
            uri: describePhotoUri(uploadUri),
          });
        }
        const replaceMediaId =
          isEdit && serverPhotoCount >= 20 && availableReplaceIds.length > 0
            ? availableReplaceIds[0]
            : null;
        // Local validation errors (unsupported format, oversize, missing file)
        // surface here with readable messages and count as upload failures.
        const saved = await uploadListingPhoto(listingId, {
          uri: uploadUri,
          name: uploadName,
          type: uploadType,
          size: uploadSize,
          category: photo.category,
          // Same key on every retry: a retry after a lost response returns
          // the stored photo instead of saving a duplicate.
          clientUploadId: photo.id,
          replaceMediaId,
          readBytes: nativeFs?.readBytesAsync,
          retryDiagnostics: isRetry,
        });
        if (saved && saved.url) {
          if (replaceMediaId !== null) {
            availableReplaceIds.shift();
            replacedSet.add(replaceMediaId);
            replacedRemoteMediaIdsRef.current.push(replaceMediaId);
          } else {
            serverPhotoCount += 1;
          }
          uploadedById[photo.id] = saved;
          cleanupManagedPhotoUri(uploadUri, { fs: nativeFs });
        } else {
          failures.push({
            photo,
            message: "Server did not return a valid photo URL.",
            kind: "retry",
            status: 0,
          });
        }
      } catch (e) {
        if (e?.kind === "local_uri" || isRetry) {
          retryLocalError("uploadPickedPhotos", e, {
            listingId,
            photoId: photo.id,
            fileName: photo.fileName || null,
          });
        }
        failures.push({
          photo,
          message: e?.detail || e?.message || "Upload failed",
          kind: e?.kind || "retry",
          status: e?.status ?? 0,
        });
      }
    }
    if (Object.keys(uploadedById).length > 0 || Object.keys(recoveredUriById).length > 0) {
      setPhotosList((prev) =>
        prev.map((p) => {
          if (uploadedById[p.id]) {
            return { ...p, url: uploadedById[p.id].url, mediaId: uploadedById[p.id].id ?? p.mediaId };
          }
          if (recoveredUriById[p.id]) {
            return { ...p, ...recoveredUriById[p.id] };
          }
          return p;
        })
      );
    }
    return { failures, uploadedById };
  };

  const orderedUploadsFor = (list, cover) => {
    const locals = list.filter((p) => isLocalPhotoUri(p.url));
    const coverLocal =
      cover && isLocalPhotoUri(cover.url) ? cover : null;
    const rest = locals.filter((p) => p !== coverLocal);
    return coverLocal ? [coverLocal, ...rest] : rest;
  };

  const finishPublishSuccess = async (serverId, created, newProperty, pin) => {
    // Re-read the listing so the local copy carries the real stored gallery
    // (uploaded file URLs + categories), not just the form state.
    let serverGallery = null;
    let serverCover = null;
    try {
      const detail = await fetchOwnerListing(serverId);
      if (detail) {
        serverGallery = detail.gallery;
        serverCover = detail.cover_image_url;
      }
    } catch {
      // Fall through to local data below; uploads already server-confirmed.
    }
    const publishedProperty = {
      ...newProperty,
      id: String(serverId),
      listing_id: serverId,
      pincode: created.pincode || pin,
      verification_status: created.verification_status || "PENDING",
      listing_status: created.listing_status || "AVAILABLE",
      status: "pending",
    };
    if (Array.isArray(serverGallery) && serverGallery.length > 0) {
      publishedProperty.images = serverGallery;
      publishedProperty.coverPhoto = serverCover || serverGallery[0];
    }
    addProperty(publishedProperty);
    // Refresh authoritative backend Owner posting allowance after publishing.
    refreshPlans?.();
    // Publishing succeeded: the server draft (if any) is now redundant.
    // Delete is best-effort AFTER success — a delete failure never fails
    // the publish, and the draft is never removed before success.
    if (draftId) {
      deleteDraft(draftId).catch(() => {});
      setDraftId(null);
      setLastSavedSnapshot(null);
    }
    setPendingListingId(null);
    setFailedUploadIds([]);
    setUploadedOkIds([]);
    setUploadError(null);
    // Clear our own route params before leaving: a later bare Add tab press
    // supplies no params, so without this the just-published edit (or form
    // state) would be resurrected as stale. Same mechanism as
    // exitToProperties; paused mid-edit progress is untouched because this
    // runs only on publish success.
    navigation.setParams(freshAddParams());
    navigation.navigate("OwnerPublishSuccess", {
      property: publishedProperty,
      serverResponse: created,
    });
  };

  // After the last upload: ask the server to confirm every photo is stored.
  // Until it does, the listing stays pending and can never be verified (the
  // 2-minute auto-verification wait starts at this confirmation). On failure
  // we stay on Review with the real listing_id — Publish again retries;
  // never a duplicate listing, never fake success.
  const confirmPhotosOrStay = async (listingId, { isRetry = Boolean(pendingListingId) } = {}) => {
    try {
      await completeListingPhotos(listingId, { retryDiagnostics: isRetry });
      return true;
    } catch (e) {
      setPendingListingId(listingId);
      const d = e?.data || {};
      const message = isPhotosIncompleteError(e)
        ? `Listing #${listingId} is saved, but the server has not received every photo yet ` +
          `(${d.stored ?? 0} of ${d.expected ?? "?"} stored). Tap Retry Upload to retry the photos. ` +
          `No duplicate listing will be created.`
        : `Listing #${listingId} is saved and its photos were sent, but we could not confirm them with ` +
          `the server. Tap Retry Upload to retry. No duplicate listing will be created.`;
      setUploadError(message);
      Alert.alert("Photos Not Confirmed Yet", message);
      return false;
    }
  };

  // Record an upload failure WITHOUT navigating: stays on Review, keeps the
  // real listing_id, stores only failed photo ids (never photo objects, never
  // counts). The pending set is always re-derived from current photosList,
  // so deleting failed photos shrinks it automatically.
  const failUploadsStayOnReview = (serverId, failures) => {
    setPendingListingId(serverId);
    const failedIds = failures.map((f) => f.photo?.id).filter(Boolean);
    // Merge with prior failures but drop anything no longer in the form
    // (e.g. deleted mid-upload) so the queue always reflects current photos.
    setFailedUploadIds((prev) =>
      syncIdSetWithPhotos(Array.from(new Set([...prev, ...failedIds])), photosList)
    );
    const localUriFailure = failures.find((f) => f.kind === "local_uri");
    const names = failures
      .map((f) => f.photo?.fileName || f.photo?.category || "photo")
      .join(", ");
    const firstReason = failures.find((f) => f.message && f.message !== "Upload failed")?.message;
    const reasonSuffix = firstReason ? ` (${firstReason})` : "";
    const message = localUriFailure
      ? `Listing #${serverId} was saved, but ${localUriFailure.message} No duplicate listing will be created.`
      : `Listing #${serverId} was created, but ${failures.length} photo(s) failed to upload ` +
        `(${names})${reasonSuffix}. Your details are saved — tap Retry Upload to retry only the failed photos. ` +
        `No duplicate listing will be created.`;
    setUploadError(message);
    Alert.alert("Some Photos Failed to Upload", message);
  };

  const handlePublishProperty = async () => {
    const isRetryAttempt = Boolean(pendingListingId);
    if (isRetryAttempt) {
      retryLog("Button pressed", {
        pendingListingId,
        currentStep,
        isEditing,
        isSubmitting,
      });
      retryLog("Listing ID", pendingListingId);
      retryLog("Failed photo count", {
        pendingLocalCount: pendingLocalPhotos(photosList, uploadedOkIds).length,
        failedTrackedCount: syncIdSetWithPhotos(failedUploadIds, photosList).length,
      });
    }
    if (isRetryAttempt && (isSubmitting || submittingRef.current)) {
      retryLocalError("handlePublishProperty", "Blocked by in-flight submission lock", {
        isSubmitting,
        submittingRef: submittingRef.current,
      });
    }
    if (isSubmitting || submittingRef.current) return;
    setSubmitError(null);

    // Pincode is required (Pan-India 6-digit PIN) before submit. Validate
    // first and remain on Review (no step jump, no POST) so the user can
    // fix it inline.
    const pin = (pincode || "").trim();
    if (!pin) {
      if (isRetryAttempt) retryLocalError("pincodeValidation", "Missing pincode");
      setErrors((prev) => ({ ...prev, pincode: "Pincode is required" }));
      Alert.alert(
        "Pincode Required",
        "Please enter a valid 6-digit Indian pincode for this property before publishing."
      );
      return;
    }
    if (!isValidIndianPincode(pin)) {
      if (isRetryAttempt) retryLocalError("pincodeValidation", INDIAN_PINCODE_ERROR);
      setErrors((prev) => ({ ...prev, pincode: INDIAN_PINCODE_ERROR }));
      Alert.alert(
        "Invalid Pincode",
        INDIAN_PINCODE_ERROR
      );
      return;
    }

    // Validate all key steps (skip jumping off Review when retrying pending photos on an already-saved listing).
    if (!isRetryAttempt || isEditing) {
      for (let s = 1; s <= 5; s++) {
        if (!validateStep(s)) {
          setCurrentStep(s);
          bumpScrollReset();
          if (isRetryAttempt) retryLocalError("validateStep", `Step ${s} validation failed during edit retry`, { step: s });
          Alert.alert(
            "Incomplete Details",
            `Please check step ${s} to complete missing required fields.`
          );
          return;
        }
      }
    } else if (photosList.length === 0) {
      retryLocalError("validateStep", "No photos remain to retry");
      setErrors((prev) => ({ ...prev, photos: "Please add at least one property photo" }));
      Alert.alert("Photos Required", "Please add at least one property photo before completing your listing.");
      return;
    }

    // Check subscription allowance when backend plan data is ready (Add mode only:
    // edits and pending photo retries consume no new quota). Never fall back to a
    // hardcoded limit of 5; let the backend enforce 402 if state is still loading/error.
    const hasNumericLimit =
      typeof subscription?.listingLimit === "number" && Number.isFinite(subscription.listingLimit);
    const hasServerAllowanceExhausted =
      ownerPlanStatus === "ready" &&
      subscription?.active === true &&
      ((typeof subscription?.listingsRemaining === "number" && subscription.listingsRemaining <= 0) ||
        (hasNumericLimit && (subscription?.usedListings || 0) >= subscription.listingLimit));
    const hasNoActivePlanLoaded =
      ownerPlanStatus === "ready" && subscription?.hasPurchased === false && subscription?.listingLimit === 0;

    if (
      (hasServerAllowanceExhausted || hasNoActivePlanLoaded) &&
      !shouldBypassSubscriptionGate({ isEditing, editingListingId, pendingListingId })
    ) {
      if (isRetryAttempt) retryLocalError("subscriptionGate", "Subscription gate triggered unexpectedly");
      setShowRenewModal(true);
      return;
    }

    const calculatedTitle = buildDraftTitle();

    const orderedPhotos = orderPhotosWithCoverFirst(photosList);
    const coverPhotoObj = orderedPhotos.find((p) => p.isCover) || orderedPhotos[0];

    // Pre-validate un-uploaded local photos BEFORE creating the listing so invalid
    // formats/sizes never leave an orphaned 0-photo listing consuming quota.
    const precheckList = pendingListingId
      ? orderedUploadsFor(pendingLocalPhotos(orderedPhotos, uploadedOkIds), coverPhotoObj)
      : orderedUploadsFor(orderedPhotos, coverPhotoObj);
    for (const p of precheckList) {
      try {
        normalizeUploadFile({ uri: p.url, name: p.fileName, type: p.mimeType, size: p.fileSize });
      } catch (photoErr) {
        const msg = photoErr?.message || "Please choose valid JPG, PNG, or WebP photos (1 MB or smaller).";
        if (isRetryAttempt) retryLocalError("normalizeUploadFile", msg, { photoId: p.id });
        setErrors((prev) => ({ ...prev, photos: msg }));
        setSubmitError(msg);
        Alert.alert("Invalid Photo", msg);
        return;
      }
    }

    const parsedRentNum = parseOwnerNumeric(monthlyRent);
    const rentAmount = parsedRentNum !== null && !isNaN(parsedRentNum) ? Math.round(parsedRentNum) : 0;
    const parsedDepositNum = parseOwnerNumeric(securityDeposit);
    const depositAmount = parsedDepositNum !== null && !isNaN(parsedDepositNum) ? Math.round(parsedDepositNum) : 0;
    const parsedMaintNum = parseOwnerNumeric(maintenanceCharges);
    const maintAmount = parsedMaintNum !== null && !isNaN(parsedMaintNum) ? Math.round(parsedMaintNum) : null;
    const isLand = isLandType(propertyType);

    const isSaleType = lookingTo === "Resale" || lookingTo === "New";
    const newProperty = {
      postedAs: postedAs === "MEDIATOR" ? "MEDIATOR" : "OWNER",
      title: calculatedTitle,
      purpose: lookingTo === "Resale" ? "Resale" : lookingTo === "New" ? "New" : lookingTo,
      lookingTo,
      badgeType: lookingTo === "Resale" ? "resale" : lookingTo === "New" ? "sale" : lookingTo.toLowerCase(),
      isResale: lookingTo === "Resale",
      isNew: lookingTo === "New",
      category,
      propertyType,
      bhk: category === "Residential" && !isLand ? bhk : "N/A",
      state: stateName,
      stateCode: stateCode || matchState(indianStates, stateName)?.code || "",
      // City is derived (picked district's stored city, else the district).
      city: (city || "").trim() || (district || "").trim(),
      district,
      locality,
      pincode: pin,
      hasRera,
      reraNumber: hasRera === "Yes" ? reraNumber : "",
      // Photo readiness: total photos after every picked file is uploaded.
      photosExpected: photosExpectedFor(orderedPhotos),
      subLocality,
      address: `${houseNo ? houseNo + ", " : ""}${apartmentSociety ? apartmentSociety + ", " : ""}${subLocality ? subLocality + ", " : ""}${locality}`,
      apartmentSociety,
      houseNo,
      landmark,
      // Exact pin -> latitude/longitude/google_place_id/formatted_address
      // (buildPayload sends them only when complete; never null on PATCH).
      propertyLocation,
      price: rentAmount,
      priceFormatted:
        isSaleType
          ? rentAmount >= 10000000
            ? `₹${(rentAmount / 10000000).toFixed(2)} Cr`
            : rentAmount >= 100000
            ? `₹${(rentAmount / 100000).toFixed(2)} L`
            : `₹${rentAmount.toLocaleString("en-IN")}`
          : `₹${rentAmount.toLocaleString("en-IN")} / month`,
      priceUnit: isSaleType ? "" : "/ month",
      deposit: isSaleType ? depositAmount : depositAmount,
      maintenance: maintAmount,
      maintenanceFrequency,
      rentNegotiable,
      negotiable: rentNegotiable,
      availableFrom,
      tenantPreference: isSaleType ? null : tenantPreference,
      lockInPeriod: isSaleType ? null : lockInPeriod,
      preferredAgreementDuration: isSaleType ? null : preferredAgreementDuration,
      bedrooms: isLand ? "" : bedrooms,
      bathrooms: isLand ? "" : bathrooms,
      balconies: isLand ? "" : balconies,
      carpetArea: `${carpetArea} sq.ft`,
      builtUpArea: builtUpArea ? `${builtUpArea} sq.ft` : null,
      superBuiltUpArea: superBuiltUpArea ? `${superBuiltUpArea} sq.ft` : null,
      floor: isLand ? "" : floorOn,
      totalFloors: isLand ? "" : totalFloors,
      duplex: isLand ? "" : duplex,
      availabilityStatus,
      propertyAge,
      furnishing: isLand ? "" : furnishing,
      otherRooms: isLand ? [] : otherRooms,
      coveredParking,
      openParking,
      parking: coveredParking > 0 || openParking > 0 ? "Yes" : "No",
      description,
      ownership,
      propertyFeatures,
      amenities: selectedAmenities,
      openSides,
      overlooking,
      powerBackup,
      facing: propertyFacing,
      images: orderedPhotos.map((p) => p.url),
      coverPhoto: coverPhotoObj?.url || orderedPhotos[0]?.url,
      // Categorized photos for the backend (order = display order, index 0 = cover).
      photos: orderedPhotos.map((p) => ({ url: p.url, category: p.category || null })),
      // Raw input strings so buildPayload can distinguish "" (omit) from "0" (zero).
      securityDeposit,
      maintenanceCharges,
      contact: {
        phone: phoneNumber,
        email,
      },
      // Local status stays pending until the backend verifies the listing.
      // Never mark VERIFIED on the client.
      status: "pending",
    };

    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      // Edit mode: PATCH the existing listing in place. The shared pincode
      // + step validation above already ran; the subscription gate was
      // skipped (edits consume no new quota). createOwnerListing is NEVER
      // reached on this path, so no duplicate listing can be produced, and
      // no draft is deleted (drafts are Add-mode only).
      if (isEditing && editingListingId) {
        try {
          const updateOk = await handleUpdateProperty(editingListingId, newProperty, pin, coverPhotoObj);
          if (!updateOk) {
            // Stay on Review with retry state intact; never treat a failed upload/confirm as saved.
            return;
          }
        } catch (err) {
          console.warn("[OwnerAddProperty] Backend update failed:", err?.message);
          let message = "Could not save your changes. Please check your connection and try again.";
          const locationMessage = locationErrorMessage(err);
          const rawDetail = typeof err?.detail === "string" ? err.detail : "";
          if (locationMessage) {
            message = locationMessage;
            setErrors((prev) => ({ ...prev, location: locationMessage }));
          } else if (err?.kind === "login" || err?.status === 401) {
            message = "Your session has expired. Please log in again, then try saving.";
          } else if (err?.status === 402) {
        const errCode = err?.data?.code || err?.data?.detail?.code || "";
        refreshPlans?.();
        message =
          errCode === "OWNER_PLAN_LIMIT"
            ? "You have reached your property posting limit on your current Owner Plan. Upgrade to post more properties."
            : errCode === "POSTER_PLAN_REQUIRED"
            ? "An active Owner Plan is required to publish a property. Please check your Owner Plan and try again."
            : rawDetail || "Your property posting allowance has been reached. Please upgrade your Owner Plan.";
        setShowRenewModal(true);
      } else if (err?.kind === "denied" || err?.status === 403) {
            message = "Your account does not have Owner access yet. Please re-enter Owner mode and try again.";
          } else if (err?.kind === "validation" || err?.status === 400 || err?.status === 422) {
            if (/state/i.test(rawDetail)) setErrors((prev) => ({ ...prev, state: rawDetail }));
            if (/floor/i.test(rawDetail)) setErrors((prev) => ({ ...prev, floorOn: rawDetail }));
            if (/pincode/i.test(rawDetail)) setErrors((prev) => ({ ...prev, pincode: rawDetail }));
            message = rawDetail && rawDetail !== "Invalid request"
              ? rawDetail
              : "Some details were rejected by the server. Please review the highlighted fields and try again.";
          } else if (err?.kind === "offline") {
            message = "No connection. Make sure the backend is running and reachable, then try again.";
          } else if (err?.status === 404 || err?.kind === "missing") {
            message = "This listing is no longer available. It may have been removed.";
          }
          setSubmitError(message);
          Alert.alert("Could Not Save Changes", message);
        }
        return;
      }
      // Upload-only path: a previous publish already created the listing, so
      // POST /owner/listings is NEVER called again here (no duplicates).
      // The upload set is re-derived from CURRENT photos minus confirmed
      // uploads: deleted photos are never retried, new photos are included,
      // already-uploaded photos are never re-uploaded.
      if (pendingListingId) {
        const pending = pendingLocalPhotos(photosList, uploadedOkIds);
        const ordered = orderedUploadsFor(pending, coverPhotoObj);
        if (ordered.length === 0) {
          // Nothing left to upload (e.g. all failed photos deleted): declare
          // the photos the listing now really has, confirm them, then
          // complete the publish with the existing listing.
          const remaining = photosExpectedFor(orderedPhotos);
          if (remaining) {
            await updateOwnerListing(pendingListingId, { photos_expected: remaining }).catch(() => {});
          }
          if (!(await confirmPhotosOrStay(pendingListingId))) return;
          retryLog("Final result", { listingId: pendingListingId, outcome: "completed_after_cleanup", remainingFailedCount: 0 });
          await finishPublishSuccess(
            pendingListingId, { listing_id: pendingListingId }, newProperty, pin
          );
          return;
        }
        const { failures: retryFailures, uploadedById: retryUploaded } = await uploadPickedPhotos(pendingListingId, ordered, { isRetry: true });
        const retryFailedIds = retryFailures.map((f) => f.photo?.id).filter(Boolean);
        const succeededIds = ordered
          .map((p) => p.id)
          .filter((id) => !retryFailedIds.includes(id));
        setUploadedOkIds((prev) => Array.from(new Set([...prev, ...succeededIds])));
        setFailedUploadIds((prev) =>
          reconcileFailedIdsAfterRetry(prev, orderedPhotos, succeededIds, retryFailedIds)
        );
        if (retryFailures.length > 0) {
          retryLog("Final result", {
            listingId: pendingListingId,
            outcome: "partial_or_failed_retry",
            succeededCount: succeededIds.length,
            remainingFailedCount: retryFailures.length,
          });
          failUploadsStayOnReview(pendingListingId, retryFailures);
          return;
        }
        const finalMerged = orderedPhotos.map((p) =>
          retryUploaded[p.id] ? { ...p, url: retryUploaded[p.id].url } : p
        );
        const finalEndState = orderPhotosWithCoverFirst(finalMerged, coverPhotoObj)
          .filter((p) => p && typeof p.url === "string" && p.url.startsWith("http"))
          .map((p) => ({ url: p.url, category: p.category || null }));
        if (finalEndState.length > 0) {
          // Restore cover/order and declare the final photo count (a photo
          // the owner deleted after a failure is no longer expected).
          await updateOwnerListing(pendingListingId, {
            photos: finalEndState,
            photos_expected: finalEndState.length,
          }).catch((e) => {
            console.warn("[PHOTO_RETRY] Reorder PATCH skipped", {
              listingId: pendingListingId,
              status: e?.status ?? 0,
              message: e?.detail || e?.message || "PATCH failed",
            });
          });
        }
        if (!(await confirmPhotosOrStay(pendingListingId))) return;
        retryLog("Final result", {
          listingId: pendingListingId,
          outcome: "success",
          remainingFailedCount: 0,
        });
        await finishPublishSuccess(
          pendingListingId, { listing_id: pendingListingId }, newProperty, pin
        );
        return;
      }
      const created = await createOwnerListing(newProperty);
      const serverId = created?.listing_id;
      if (serverId === undefined || serverId === null) {
        throw new Error("Server did not return a listing_id.");
      }
      // Upload user-picked device files now that the real listing exists
      // (cover first so it lands on order_index 0). Remote URLs already rode
      // along in the create payload.
      const uploads = orderedUploadsFor(orderedPhotos, coverPhotoObj);
      if (uploads.length > 0) {
        const { failures } = await uploadPickedPhotos(serverId, uploads);
        const failedIds = failures.map((f) => f.photo?.id).filter(Boolean);
        const okIds = uploads
          .map((p) => p.id)
          .filter((id) => !failedIds.includes(id));
        setUploadedOkIds((prev) => Array.from(new Set([...prev, ...okIds])));
        if (failures.length > 0) {
          failUploadsStayOnReview(serverId, failures);
          return;
        }
      }
      // Every photo uploaded: the server re-counts and checks them before the
      // listing can enter verification.
      if (newProperty.photosExpected && !(await confirmPhotosOrStay(serverId))) {
        return;
      }
      // Server-confirmed listing: use the real listing_id and the server's
      // verification/listing status. New listings start PENDING/AVAILABLE.
      await finishPublishSuccess(serverId, created, newProperty, pin);
    } catch (err) {
      // Stay on Review with all form data preserved. No success screen, no
      // fake local published state.
      console.warn("[OwnerAddProperty] Backend submit failed:", err?.message);
      let message = "Could not publish your property. Please check your connection and try again.";
      const locationMessage = locationErrorMessage(err);
      const rawDetail = typeof err?.detail === "string" ? err.detail : "";
      if (err?.message === INDIAN_PINCODE_ERROR) {
        message = INDIAN_PINCODE_ERROR;
        setErrors((prev) => ({ ...prev, pincode: INDIAN_PINCODE_ERROR }));
      } else if (locationMessage) {
        message = locationMessage;
        setErrors((prev) => ({ ...prev, location: locationMessage }));
      } else if (err?.kind === "login" || err?.status === 401) {
        message = "Your session has expired. Please log in again, then try publishing.";
      } else if (err?.status === 402) {
        const errCode = err?.data?.code || err?.data?.detail?.code || "";
        refreshPlans?.();
        message =
          errCode === "OWNER_PLAN_LIMIT"
            ? "You have reached your property posting limit on your current Owner Plan. Upgrade to post more properties."
            : errCode === "POSTER_PLAN_REQUIRED"
            ? "An active Owner Plan is required to publish a property. Please check your Owner Plan and try again."
            : rawDetail || "Your property posting allowance has been reached. Please upgrade your Owner Plan.";
        setShowRenewModal(true);
      } else if (err?.kind === "denied" || err?.status === 403) {
        message = "Your account does not have Owner access yet. Please re-enter Owner mode and try again.";
      } else if (err?.kind === "validation" || err?.status === 400 || err?.status === 422) {
        if (/state/i.test(rawDetail)) setErrors((prev) => ({ ...prev, state: rawDetail }));
        if (/floor/i.test(rawDetail)) setErrors((prev) => ({ ...prev, floorOn: rawDetail }));
        if (/pincode/i.test(rawDetail)) setErrors((prev) => ({ ...prev, pincode: rawDetail }));
        message = rawDetail && rawDetail !== "Invalid request"
          ? rawDetail
          : "Some details were rejected by the server. Please review the highlighted fields and try again.";
      } else if (err?.kind === "offline") {
        message = "No connection. Make sure the backend is running and reachable, then try again.";
      }
      setSubmitError(message);
      Alert.alert("Could Not Publish Property", message);
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const applyPropertySelection = (nextCategory, nextType) => {
    setCategory(nextCategory);
    setPropertyType(nextType);
    if (nextCategory === "Commercial") {
      setBhk("");
    }
    if (isLandType(nextType)) {
      setBhk("");
      setBedrooms("");
      setBathrooms("");
      setBalconies("");
      setOtherRooms([]);
      setTotalFloors("");
      setFloorOn("");
      setDuplex("");
      setFurnishing("");
    }
  };

  const formatRupeesPreview = (raw) => {
    const parsed = parseOwnerNumeric(raw);
    return parsed !== null ? parsed.toLocaleString("en-IN") : "0";
  };

  const coverPhoto = photosList.find((p) => p.isCover) || photosList[0];
  const propertyTitle = buildDraftTitle();

  // Retry/upload button state, re-derived from CURRENT photosList on every
  // render so the count/action can never go stale (deletes/adds included).
  const pendingUploadPhotos = pendingListingId
    ? pendingLocalPhotos(photosList, uploadedOkIds)
    : [];
  const failedCurrentCount = syncIdSetWithPhotos(failedUploadIds, photosList).length;

  // Dirty tracking: compare the live snapshot against the last saved (or
  // hydrated) baseline. Null baseline (never saved) counts as dirty so the
  // button starts BLUE/enabled; any tracked change flips it back to dirty.
  const isDraftDirty = useMemo(() => {
    if (lastSavedSnapshot === null) return true;
    const liveDraftSnapshotJson = JSON.stringify(collectFormSnapshot());
    return liveDraftSnapshotJson !== lastSavedSnapshot;
  }, [
    lastSavedSnapshot,
    lookingTo, category, propertyType, bhk, phoneNumber, email,
    stateName, stateCode, city, district, locality, pincode, subLocality, apartmentSociety,
    houseNo, landmark, bedrooms, bathrooms, balconies, carpetArea,
    builtUpArea, superBuiltUpArea, totalFloors, floorOn, duplex,
    availabilityStatus, propertyAge, monthlyRent, securityDeposit,
    maintenanceCharges, maintenanceFrequency, rentNegotiable, availableFrom,
    tenantPreference, lockInPeriod, preferredAgreementDuration,
    photosList, otherRooms, furnishing, coveredParking, openParking, description,
    ownership, propertyFeatures, selectedAmenities, openSides, overlooking,
    powerBackup, propertyFacing, propertyName, propertyLocation, currentStep,
  ]);
  const isDraftDirtyOrSaving = savingDraft || isDraftDirty;

  // Edit-dirty tracking: same snapshot comparison against the loaded-listing
  // baseline (null baseline = still loading → counts as dirty so exit
  // always confirms rather than silently dropping a pending load).
  const isEditDirty = useMemo(() => {
    if (!isEditing) return false;
    if (editBaselineSnapshot === null) return true;
    const liveEditSnapshotJson = JSON.stringify(collectFormSnapshot());
    return liveEditSnapshotJson !== editBaselineSnapshot;
  }, [
    isEditing,
    editBaselineSnapshot,
    lookingTo, category, propertyType, bhk, phoneNumber, email,
    stateName, stateCode, city, district, locality, pincode, subLocality, apartmentSociety,
    houseNo, landmark, bedrooms, bathrooms, balconies, carpetArea,
    builtUpArea, superBuiltUpArea, totalFloors, floorOn, duplex,
    availabilityStatus, propertyAge, monthlyRent, securityDeposit,
    maintenanceCharges, maintenanceFrequency, rentNegotiable, availableFrom,
    tenantPreference, lockInPeriod, preferredAgreementDuration,
    photosList, otherRooms, furnishing, coveredParking, openParking, description,
    ownership, propertyFeatures, selectedAmenities, openSides, overlooking,
    powerBackup, propertyFacing, propertyName, propertyLocation, currentStep,
  ]);

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />

      {/* TOP HEADER */}
      <View style={styles.topHeader}>
        <View style={styles.headerLeft}>
          <TouchableOpacity
            style={styles.headerCircleBtn}
            onPress={handleHeaderBack}
            activeOpacity={0.7}
          >
            <ArrowLeft size={19} color="#111111" strokeWidth={2.2} />
          </TouchableOpacity>
        </View>

        <View style={styles.headerRight}>
          <TouchableOpacity
            style={[
              styles.saveDraftBtn,
              // Edit mode reuses the same button chrome; dirty state tracks
              // listing edits (no draft APIs are ever called in Edit mode).
              !savingDraft && !(isEditing ? isEditDirty : isDraftDirty) && styles.saveDraftBtnSaved,
            ]}
            onPress={() => (isEditing ? handleHeaderBack() : handleSaveDraftPress())}
            disabled={savingDraft || !(isEditing ? isEditDirty : isDraftDirty)}
            activeOpacity={0.7}
          >
            <Text
              style={[
                styles.saveDraftText,
                !savingDraft && !(isEditing ? isEditDirty : isDraftDirty) && styles.saveDraftTextSaved,
              ]}
            >
              {savingDraft
                ? "Saving..."
                : (isEditing ? isEditDirty : isDraftDirty)
                  ? "Save Draft"
                  : "Saved ✓"}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* 7-STEP PROGRESS INDICATOR */}
      <StepIndicator
        currentStep={currentStep}
        steps={RENT_STEPS.map((s) =>
          s.step === 4 && (lookingTo === "Resale" || lookingTo === "New")
            ? { ...s, fullLabel: "Price & Terms" }
            : s
        )}
        onStepPress={(step) => {
          setErrors({});
          setCurrentStep(step);
        }}
      />

      {/* Drafts now live server-side: resume via My Properties → Draft →
          Continue Listing. No in-memory banner (single draft system). */}

      {/* SCROLLABLE FORM CONTENT */}
      <ScrollView
        ref={mainScrollRef}
        style={styles.container}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        onScrollBeginDrag={() => {
          pendingScrollResetRef.current = false;
        }}
        onContentSizeChange={() => {
          if (pendingScrollResetRef.current) {
            pendingScrollResetRef.current = false;
            scrollScrollViewToTop(mainScrollRef.current);
          }
        }}
      >
        {/* =========================================================
            STEP 1 — BASIC DETAILS
            ========================================================= */}
        {currentStep === 1 && (
          <View style={styles.card}>
            <Text style={styles.cardHeaderTitle}>Add Property</Text>
            <Text style={styles.cardHeaderSub}>
              Select whether you are listing a new property, rent, resale or lease and your property type.
            </Text>

            {/* Section: Who are you posting this property as? */}
            <Text style={styles.fieldHeading}>
              Who are you posting this property as?{!isEditing ? " *" : ""}
            </Text>
            {isEditing ? (
              <View style={styles.postedAsLockedBox}>
                <PostedAsBadge postedAs={postedAs || "OWNER"} />
                <View style={styles.postedAsLockedMeta}>
                  <Lock size={13} color="#64748B" />
                  <Text style={styles.postedAsLockedText}>Locked after creation</Text>
                </View>
              </View>
            ) : (
              <View style={styles.postedAsGroup}>
                {POSTED_AS_OPTIONS.map((opt) => {
                  const selected = postedAs === opt.value;
                  return (
                    <TouchableOpacity
                      key={opt.value}
                      activeOpacity={0.85}
                      style={[
                        styles.postedAsCard,
                        selected && styles.postedAsCardActive,
                        !selected && errors.postedAs && styles.postedAsCardError,
                      ]}
                      onPress={() => {
                        setPostedAs(opt.value);
                        if (errors.postedAs) {
                          setErrors((prev) => ({ ...prev, postedAs: undefined }));
                        }
                      }}
                    >
                      <View
                        style={[
                          styles.postedAsIconBox,
                          selected
                            ? styles.postedAsIconBoxActive
                            : opt.value === "MEDIATOR"
                            ? styles.postedAsIconBoxMediator
                            : styles.postedAsIconBoxOwner,
                        ]}
                      >
                        {opt.value === "MEDIATOR" ? (
                          <Users size={18} color={selected ? "#FFFFFF" : "#B45309"} />
                        ) : (
                          <ShieldCheck size={18} color={selected ? "#FFFFFF" : "#047857"} />
                        )}
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.postedAsTitle}>{opt.title}</Text>
                        <Text style={styles.postedAsDesc}>{opt.description}</Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
                {errors.postedAs && (
                  <Text style={styles.errorInlineText}>{errors.postedAs}</Text>
                )}
              </View>
            )}

            {/* Section: You're looking to? */}
            <Text style={styles.fieldHeading}>You're looking to?</Text>
            <View style={styles.underlineTabRow}>
              {["New", "Rent", "Resale", "Lease"].map((opt) => {
                const isSelected = lookingTo === opt;
                return (
                  <TouchableOpacity
                    key={opt}
                    style={[styles.underlineTabItem, isSelected && styles.underlineTabItemActive]}
                    onPress={() => {
                      setLookingTo(opt);
                      if (opt === "New" || opt === "Resale") {
                        if (monthlyRent === "25000") {
                          setMonthlyRent("7500000");
                        }
                      } else if (opt === "Rent" || opt === "Lease") {
                        if (monthlyRent === "7500000") {
                          setMonthlyRent("25000");
                        }
                      }
                    }}
                    activeOpacity={0.7}
                  >
                    <Text
                      style={[
                        styles.underlineTabText,
                        isSelected
                          ? styles.underlineTabTextActive
                          : styles.underlineTabTextInactive,
                      ]}
                    >
                      {opt}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Section: Property Category */}
            <Text style={styles.fieldHeading}>Property Category</Text>
            <View style={styles.chipsRow}>
              {["Residential", "Commercial"].map((cat) => (
                <SelectionChip
                  key={cat}
                  label={cat}
                  selected={category === cat}
                  onPress={() => {
                    const list = cat === "Residential" ? RESIDENTIAL_TYPES : COMMERCIAL_TYPES;
                    const nextType = list.includes(propertyType) ? propertyType : "";
                    applyPropertySelection(cat, nextType);
                    if (errors.propertyType && nextType) {
                      setErrors((prev) => ({ ...prev, propertyType: undefined }));
                    }
                  }}
                />
              ))}
            </View>

            {/* Section: Property Type */}
            <Text style={styles.fieldHeading}>Property Type</Text>
            <View style={styles.chipsRow}>
              {(category === "Residential" ? RESIDENTIAL_TYPES : COMMERCIAL_TYPES).map((type) => (
                <SelectionChip
                  key={type}
                  label={type}
                  selected={propertyType === type}
                  onPress={() => {
                    applyPropertySelection(category, type);
                    if (errors.propertyType) {
                      setErrors((prev) => ({ ...prev, propertyType: undefined }));
                    }
                  }}
                />
              ))}
            </View>
            {errors.propertyType && (
              <Text style={styles.errorInlineText}>{errors.propertyType}</Text>
            )}

            {/* Section: BHK (if Residential and not Plot) */}
            {category === "Residential" && !isLandType(propertyType) && (
              <>
                <Text style={styles.fieldHeading}>BHK Configuration</Text>
                <View style={styles.chipsRow}>
                  {BHK_OPTIONS.map((opt) => (
                    <SelectionChip
                      key={opt}
                      label={opt}
                      selected={bhk === opt}
                      onPress={() => setBhk(opt)}
                    />
                  ))}
                </View>
                {errors.bhk && (
                  <Text style={styles.errorInlineText}>{errors.bhk}</Text>
                )}
              </>
            )}

            {/* Section: Contact Details */}
            <Text style={[styles.fieldHeading, { marginTop: 12 }]}>Contact Details</Text>
            <FormInput
              label="Phone Number"
              value={phoneNumber}
              onChangeText={setPhoneNumber}
              placeholder="e.g. +91 98401 23456"
              keyboardType="phone-pad"
              error={errors.phoneNumber}
              helperText={
                postedAs === "MEDIATOR"
                  ? "Verified buyers/tenants will reach you on this property contact number."
                  : "Verified buyers/tenants will reach you on this number."
              }
            />

            <FormInput
              label="Email (Optional)"
              value={email}
              onChangeText={(text) => {
                setEmail(text);
                // Clear a stale field error while typing so an emptied field
                // never keeps showing red; validity is re-checked on Next.
                if (errors.email) {
                  setErrors((prev) => ({ ...prev, email: undefined }));
                }
              }}
              placeholder="e.g. owner@example.com"
              keyboardType="email-address"
              error={errors.email}
              helperText="Optional. Official rental agreement and inspection reports will be emailed."
            />
          </View>
        )}

        {/* =========================================================
            STEP 2 — LOCATION
            ========================================================= */}
        {currentStep === 2 && (
          <View style={styles.card}>
            <Text style={styles.cardHeaderTitle}>Property Location</Text>
            <Text style={styles.cardHeaderSub}>
              {lookingTo === "Rent" || lookingTo === "Lease"
                ? "Accurate neighborhood details ensure high-intent tenant matches in your area."
                : "Accurate neighborhood details ensure high-intent buyer matches in your area."}
            </Text>

            <LocationAutocompleteFields
              states={indianStates}
              value={{
                state: stateName, stateCode, stateId,
                district, districtId, city,
                locality, localityId,
                pincode,
              }}
              onChange={(next) => {
                const stateOrDistrictChanged = next.state !== stateName || next.district !== district;
                setStateName(next.state);
                setStateCode(next.stateCode);
                setStateId(next.stateId);
                setDistrict(next.district);
                setDistrictId(next.districtId);
                setCity(next.city);
                setLocality(next.locality);
                setLocalityId(next.localityId);
                setPincode(next.pincode);
                if (stateOrDistrictChanged) {
                  setSubLocality("");
                }
              }}
              onEdited={() => {
                if (submitError) setSubmitError(null);
              }}
              errors={errors}
            />

            <FormInput
              label="Sub Locality (Optional)"
              value={subLocality}
              onChangeText={setSubLocality}
              placeholder="e.g. 5th Avenue, Shanthi Colony"
            />

            <FormInput
              label={lookingTo === "New" ? "Project / Society Name" : "Apartment / Society (Optional)"}
              value={apartmentSociety}
              onChangeText={setApartmentSociety}
              placeholder={lookingTo === "New" ? "e.g. Casagrand Primrose" : "e.g. Green Acres Residency"}
            />

            <FormInput
              label="House No. (Optional)"
              value={houseNo}
              onChangeText={setHouseNo}
              placeholder="e.g. Flat 402, Block B"
            />

            <FormInput
              label="Landmark (Optional)"
              value={landmark}
              onChangeText={setLandmark}
              placeholder="e.g. Opposite Tower Park"
            />

            {/* Map Location Section — real Google Maps pin */}
            <Text style={styles.fieldHeading}>Map Location{isEditing ? "" : " *"}</Text>
            <View style={styles.mapCard}>
              {isCompleteLocation(propertyLocation) ? (
                <View>
                  <PropertyLocationMap location={propertyLocation} height={170} />
                  <Text style={styles.mapVisualTitle} numberOfLines={2}>
                    {propertyLocation.formattedAddress || [locality, city].filter(Boolean).join(", ") || "Pinned Location"}
                  </Text>
                  <Text style={styles.mapVisualSub}>
                    Status: Confirmed · {formatCoordinates(propertyLocation)}
                  </Text>
                </View>
              ) : (
                <View style={styles.mapVisualBox}>
                  <MapPin size={34} color={COLORS.primary} />
                  <Text style={styles.mapVisualTitle}>
                    {isEditing ? "No map location saved yet" : "Location status: NOT SELECTED"}
                  </Text>
                  <Text style={styles.mapVisualSub}>
                    Search the address or use current location to confirm the exact property pin.
                  </Text>
                </View>
              )}

              <TouchableOpacity
                style={styles.setMapBtn}
                onPress={() => setLocationPickerOpen(true)}
                activeOpacity={0.8}
                testID="set-map-location-button"
              >
                <MapPin size={16} color={COLORS.primary} style={{ marginRight: 6 }} />
                <Text style={styles.setMapBtnText}>
                  {isCompleteLocation(propertyLocation) ? "Change Map Location" : "Set Map Location"}
                </Text>
                {isCompleteLocation(propertyLocation) && <Check size={16} color={COLORS.success} style={{ marginLeft: 6 }} />}
              </TouchableOpacity>
            </View>
            {errors.location ? <Text style={styles.errorInlineText}>{errors.location}</Text> : null}
          </View>
        )}

        {/* =========================================================
            STEP 3 — PROPERTY DETAILS
            ========================================================= */}
        {currentStep === 3 && (
          <View style={styles.card}>
            <Text style={styles.cardHeaderTitle}>Property Details</Text>
            <Text style={styles.cardHeaderSub}>
              Specify room configurations, areas, floor level, furnishing, facing and readiness.
            </Text>

            <FormInput
              label="Property Name"
              value={propertyName}
              onChangeText={setPropertyName}
              placeholder="e.g. Sunrise Residency"
              maxLength={120}
              helperText="Shown as the title of your ad. Leave empty to use the BHK and property type."
            />

            {/* Section 1: Room Details (not applicable for land / plots) */}
            {!isLandType(propertyType) && (
              <>
                <Text style={styles.sectionHeading}>Room Details</Text>

                <Text style={styles.fieldHeading}>Bedrooms</Text>
                <View style={styles.chipsRow}>
                  {BEDROOMS_OPTIONS.map((num) => (
                    <SelectionChip
                      key={num}
                      label={num}
                      selected={bedrooms === num}
                      onPress={() => setBedrooms(num)}
                    />
                  ))}
                </View>

                <Text style={styles.fieldHeading}>Bathrooms</Text>
                <View style={styles.chipsRow}>
                  {BATHROOMS_OPTIONS.map((num) => (
                    <SelectionChip
                      key={num}
                      label={num}
                      selected={bathrooms === num}
                      onPress={() => setBathrooms(num)}
                    />
                  ))}
                </View>

                <Text style={styles.fieldHeading}>Balconies</Text>
                <View style={styles.chipsRow}>
                  {BALCONIES_OPTIONS.map((num) => (
                    <SelectionChip
                      key={num}
                      label={num}
                      selected={balconies === num}
                      onPress={() => setBalconies(num)}
                    />
                  ))}
                </View>
              </>
            )}

            {/* Section 2: Area Details */}
            <Text style={[styles.sectionHeading, !isLandType(propertyType) && { marginTop: 16 }]}>Area Details</Text>

            <FormInput
              label="Carpet Area (sq.ft)"
              value={carpetArea}
              onChangeText={setCarpetArea}
              placeholder="e.g. 1200"
              keyboardType="numeric"
              suffix="sq.ft"
              error={errors.carpetArea}
              helperText="Usable net floor area inside the walls."
            />

            <View style={styles.formRow}>
              <FormInput
                label="Built-up Area (Optional)"
                value={builtUpArea}
                onChangeText={setBuiltUpArea}
                placeholder="e.g. 1380"
                keyboardType="numeric"
                suffix="sq.ft"
                error={errors.builtUpArea}
                style={{ flex: 1, marginRight: 8 }}
              />
              <FormInput
                label="Super Built-up (Optional)"
                value={superBuiltUpArea}
                onChangeText={setSuperBuiltUpArea}
                placeholder="e.g. 1550"
                keyboardType="numeric"
                suffix="sq.ft"
                error={errors.superBuiltUpArea}
                style={{ flex: 1 }}
              />
            </View>

            {/* Section 3: Floor Details (not applicable for land / plots) */}
            {!isLandType(propertyType) && (
              <>
                <Text style={[styles.sectionHeading, { marginTop: 16 }]}>Floor Details</Text>

                <View style={styles.formRow}>
                  <FormInput
                    label="Total Floors in Building"
                    value={totalFloors}
                    onChangeText={setTotalFloors}
                    placeholder="e.g. 8"
                    keyboardType="numeric"
                    error={errors.totalFloors}
                    style={{ flex: 1, marginRight: 8 }}
                  />
                  <FormInput
                    label="Property on Floor"
                    value={floorOn}
                    onChangeText={setFloorOn}
                    placeholder="e.g. 3"
                    keyboardType="numeric"
                    error={errors.floorOn}
                    style={{ flex: 1 }}
                  />
                </View>

                <Text style={styles.fieldHeading}>Duplex Property?</Text>
                <View style={styles.chipsRow}>
                  {["Yes", "No"].map((opt) => (
                    <SelectionChip
                      key={opt}
                      label={opt}
                      selected={duplex === opt}
                      onPress={() => setDuplex(opt)}
                    />
                  ))}
                </View>
              </>
            )}

            {/* Section 4: Availability Status */}
            <Text style={[styles.sectionHeading, { marginTop: 16 }]}>Availability Status</Text>
            <View style={styles.chipsRow}>
              {AVAILABILITY_STATUS_OPTIONS.map((status) => (
                <SelectionChip
                  key={status}
                  label={status}
                  selected={availabilityStatus === status}
                  onPress={() => setAvailabilityStatus(status)}
                />
              ))}
            </View>

            {/* Section 5: Property Age */}
            <Text style={[styles.sectionHeading, { marginTop: 16 }]}>Property Age</Text>
            <View style={styles.chipsRow}>
              {PROPERTY_AGE_OPTIONS.map((age) => (
                <SelectionChip
                  key={age}
                  label={age}
                  selected={propertyAge === age}
                  onPress={() => setPropertyAge(age)}
                />
              ))}
            </View>

            {/* Section: Furnishing */}
            {!isLandType(propertyType) && (
              <>
                <Text style={[styles.sectionHeading, { marginTop: 16 }]}>Furnishing</Text>
                <View style={styles.chipsRow}>
                  {FURNISHING_OPTIONS.map((opt) => (
                    <SelectionChip
                      key={opt}
                      label={opt}
                      selected={furnishing === opt}
                      onPress={() => setFurnishing(opt)}
                    />
                  ))}
                </View>
              </>
            )}

            {/* Section: Property Facing */}
            <Text style={[styles.sectionHeading, { marginTop: 16 }]}>Property Facing</Text>
            <View style={styles.chipsRow}>
              {PROPERTY_FACING_OPTIONS.map((f) => (
                <SelectionChip
                  key={f}
                  label={f}
                  selected={propertyFacing === f}
                  onPress={() => setPropertyFacing(f)}
                />
              ))}
            </View>

            <Text style={[styles.sectionHeading, { marginTop: 16 }]}>RERA Registration</Text>
            <ReraSection
              hasRera={hasRera}
              reraNumber={reraNumber}
              error={errors.reraNumber}
              onChange={({ hasRera: nextHas, reraNumber: nextNum }) => {
                setHasRera(nextHas);
                setReraNumber(nextNum);
                if (errors.reraNumber) setErrors((prev) => ({ ...prev, reraNumber: undefined }));
              }}
            />

            {/* Listing Status: set by Restamp verification, shown for information only. */}
            <Text style={[styles.sectionHeading, { marginTop: 16 }]}>Listing Status</Text>
            <View style={styles.listingStatusInfo}>
              <Text style={styles.listingStatusInfoValue}>
                {isEditing ? "Under review after changes" : "Pending verification"}
              </Text>
              <Text style={styles.listingStatusInfoText}>
                New listings are checked by Restamp before they go live to buyers.
              </Text>
            </View>
          </View>
        )}

        {/* =========================================================
            STEP 4 — PRICING (Rent & Deposit / Price & Terms)
            ========================================================= */}
        {currentStep === 4 && (
          <View style={styles.card}>
            <Text style={styles.cardHeaderTitle}>
              {lookingTo === "Resale" || lookingTo === "New" ? "Price & Terms" : "Rent & Deposit"}
            </Text>
            <Text style={styles.cardHeaderSub}>
              {lookingTo === "Resale"
                ? "Transparent resale pricing attracts serious and qualified buyers faster."
                : lookingTo === "New"
                ? "Transparent new property pricing attracts serious buyers and investors faster."
                : "Transparent rental pricing and deposit terms attract qualified tenants faster."}
            </Text>

            <FormInput
              label={
                lookingTo === "Resale"
                  ? "Resale Price"
                  : lookingTo === "New"
                  ? "Expected Price"
                  : "Monthly Rent"
              }
              value={monthlyRent}
              onChangeText={setMonthlyRent}
              placeholder={lookingTo === "Resale" || lookingTo === "New" ? "e.g. 7500000" : "e.g. 25000"}
              keyboardType="numeric"
              prefix="₹"
              suffix={lookingTo === "Resale" || lookingTo === "New" ? "" : "/ month"}
              error={errors.monthlyRent}
              helperText={
                lookingTo === "Resale" || lookingTo === "New"
                  ? (() => {
                      const n = parseOwnerNumeric(monthlyRent);
                      if (n === null) return "e.g. 7500000 for 75 Lakhs";
                      if (n >= 10000000) return `₹${(n / 10000000).toFixed(2)} Cr`;
                      if (n >= 100000) return `₹${(n / 100000).toFixed(2)} Lakhs`;
                      return `₹${n.toLocaleString("en-IN")}`;
                    })()
                  : "Enter expected monthly rent in rupees"
              }
            />

            {lookingTo !== "Resale" && lookingTo !== "New" ? (
              <FormInput
                label="Security Deposit"
                value={securityDeposit}
                onChangeText={setSecurityDeposit}
                placeholder="e.g. 100000"
                keyboardType="numeric"
                prefix="₹"
                error={errors.securityDeposit}
                helperText="Typically 4 to 10 months of monthly rent"
              />
            ) : (
              <FormInput
                label="Booking / Token Amount (Optional)"
                value={securityDeposit}
                onChangeText={setSecurityDeposit}
                placeholder="e.g. 100000"
                keyboardType="numeric"
                prefix="₹"
                error={errors.securityDeposit}
                helperText="Advance booking deposit"
              />
            )}

            <FormInput
              label="Maintenance Charges"
              value={maintenanceCharges}
              onChangeText={setMaintenanceCharges}
              placeholder="e.g. 3000"
              keyboardType="numeric"
              prefix="₹"
              error={errors.maintenanceCharges}
            />

            <Text style={styles.fieldHeading}>Maintenance Frequency</Text>
            <View style={styles.chipsRow}>
              {MAINTENANCE_FREQUENCY_OPTIONS.map((freq) => (
                <SelectionChip
                  key={freq}
                  label={freq}
                  selected={maintenanceFrequency === freq}
                  onPress={() => setMaintenanceFrequency(freq)}
                />
              ))}
            </View>

            <Text style={styles.fieldHeading}>
              {lookingTo === "Resale" || lookingTo === "New" ? "Price Negotiable?" : "Rent Negotiable?"}
            </Text>
            <View style={styles.chipsRow}>
              {["Yes", "No"].map((opt) => (
                <SelectionChip
                  key={opt}
                  label={opt}
                  selected={rentNegotiable === opt}
                  onPress={() => setRentNegotiable(opt)}
                />
              ))}
            </View>

            {/* Available From Date Picker */}
            <Text style={styles.fieldHeading}>
              {lookingTo === "New" ? "Possession / Available From" : "Available From"}
            </Text>
            <TouchableOpacity
              style={styles.datePickerBtn}
              onPress={() => setShowDateModal(true)}
              activeOpacity={0.8}
            >
              <Calendar size={18} color={COLORS.primary} style={{ marginRight: 8 }} />
              <Text style={styles.datePickerText}>{availableFrom || "Select available from date"}</Text>
              <ChevronDown size={16} color="#64748B" style={{ marginLeft: "auto" }} />
            </TouchableOpacity>
            {errors.availableFrom && (
              <Text style={styles.errorInlineText}>{errors.availableFrom}</Text>
            )}

            {/* Quick date chips */}
            <View style={[styles.chipsRow, { marginTop: 6 }]}>
              {["Immediately", "Within 15 Days", "Within 1 Month"].map((d) => (
                <SelectionChip
                  key={d}
                  label={d}
                  selected={availableFrom === d}
                  onPress={() => setAvailableFrom(d)}
                />
              ))}
            </View>

            {lookingTo !== "Resale" && lookingTo !== "New" && (
              <>
                <Text style={styles.fieldHeading}>Tenant Preference</Text>
                <View style={styles.chipsRow}>
                  {TENANT_PREFERENCES.map((pref) => (
                    <SelectionChip
                      key={pref}
                      label={pref}
                      selected={tenantPreference === pref}
                      onPress={() => setTenantPreference(pref)}
                    />
                  ))}
                </View>

                <Text style={[styles.sectionHeading, { marginTop: 14 }]}>Agreement Terms (Optional)</Text>

                <Text style={styles.fieldHeading}>Lock-in Period</Text>
                <View style={styles.chipsRow}>
                  {LOCK_IN_OPTIONS.map((opt) => (
                    <SelectionChip
                      key={opt}
                      label={opt}
                      selected={lockInPeriod === opt}
                      onPress={() => setLockInPeriod(opt)}
                    />
                  ))}
                </View>

                <Text style={styles.fieldHeading}>Preferred Agreement Duration</Text>
                <View style={styles.chipsRow}>
                  {AGREEMENT_DURATIONS.map((dur) => (
                    <SelectionChip
                      key={dur}
                      label={dur}
                      selected={preferredAgreementDuration === dur}
                      onPress={() => setPreferredAgreementDuration(dur)}
                    />
                  ))}
                </View>
              </>
            )}
          </View>
        )}

        {/* =========================================================
            STEP 5 — PHOTOS & DETAILS
            ========================================================= */}
        {currentStep === 5 && (
          <View style={styles.card}>
            <Text style={styles.cardHeaderTitle}>Photos & Details</Text>
            <Text style={styles.cardHeaderSub}>
              Properties with authentic photos and clear descriptions receive 5x more site visit requests.
            </Text>

            {/* Section: Add Property Photos */}
            <Text style={styles.sectionHeading}>Add Property Photos</Text>

            {/* Large Upload Area */}
            <TouchableOpacity
              style={styles.largeUploadArea}
              onPress={() => setShowPhotoAddModal(true)}
              activeOpacity={0.8}
            >
              <View style={styles.uploadIconCircle}>
                <Camera size={26} color={COLORS.primary} strokeWidth={2.2} />
              </View>
              <Text style={styles.uploadPrimaryText}>+ Add Photos</Text>
              <Text style={styles.uploadHelperText}>
                Upload clear photos of your property.
              </Text>
              <View style={styles.uploadSupportRow}>
                <View style={styles.supportBadge}>
                  <Camera size={12} color="#475569" style={{ marginRight: 4 }} />
                  <Text style={styles.supportBadgeText}>Camera</Text>
                </View>
                <View style={styles.supportBadge}>
                  <ImageIcon size={12} color="#475569" style={{ marginRight: 4 }} />
                  <Text style={styles.supportBadgeText}>Gallery</Text>
                </View>
                <View style={styles.supportBadge}>
                  <Layers size={12} color="#475569" style={{ marginRight: 4 }} />
                  <Text style={styles.supportBadgeText}>Multiple Images</Text>
                </View>
              </View>
            </TouchableOpacity>
            {errors.photos && (
              <Text style={styles.errorInlineText}>{errors.photos}</Text>
            )}

            {/* Photos List with Reorder / Delete / Set Cover */}
            <View style={styles.photosGrid}>
              {photosList.map((photo, index) => (
                <View key={photo.id || index} style={styles.photoItemCard}>
                  <SafeImage source={{ uri: photo.url }} style={styles.photoThumbnail} resizeMode="cover" />

                  {photo.isCover && (
                    <View style={styles.coverPhotoPill}>
                      <Star size={10} color="#FFFFFF" fill="#FFFFFF" style={{ marginRight: 3 }} />
                      <Text style={styles.coverPhotoPillText}>COVER</Text>
                    </View>
                  )}

                  <View style={styles.photoCategoryBadge}>
                    <Text style={styles.photoCategoryText}>{photo.category || "Photo"}</Text>
                  </View>

                  {/* Photo Actions Row: Left, Right, Set Cover, Delete */}
                  <View style={styles.photoActionsRow}>
                    <TouchableOpacity
                      style={styles.miniPhotoActionBtn}
                      disabled={index === 0}
                      onPress={() => handleMovePhoto(index, -1)}
                    >
                      <ArrowLeft size={12} color={index === 0 ? "#CBD5E1" : "#111111"} />
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.miniPhotoActionBtn}
                      disabled={index === photosList.length - 1}
                      onPress={() => handleMovePhoto(index, 1)}
                    >
                      <ArrowRight size={12} color={index === photosList.length - 1 ? "#CBD5E1" : "#111111"} />
                    </TouchableOpacity>

                    {!photo.isCover && (
                      <TouchableOpacity
                        style={[styles.miniPhotoActionBtn, { backgroundColor: "#EFF6FF" }]}
                        onPress={() => handleSetCoverPhoto(photo.id)}
                      >
                        <Star size={12} color={COLORS.primary} />
                      </TouchableOpacity>
                    )}

                    <TouchableOpacity
                      style={[styles.miniPhotoActionBtn, { backgroundColor: "#FEF2F2" }]}
                      onPress={() => handleRemovePhoto(photo.id)}
                    >
                      <Trash2 size={12} color={COLORS.danger} />
                    </TouchableOpacity>
                  </View>
                </View>
              ))}
            </View>

            {/* Section: Other Rooms (not applicable for land / plots) */}
            {!isLandType(propertyType) && (
              <>
                <Text style={[styles.sectionHeading, { marginTop: 16 }]}>Other Rooms</Text>
                <View style={styles.chipsRow}>
                  {OTHER_ROOMS_OPTIONS.map((room) => (
                    <SelectionChip
                      key={room}
                      label={room}
                      selected={otherRooms.includes(room)}
                      onPress={() => toggleItem(otherRooms, setOtherRooms, room)}
                    />
                  ))}
                </View>
              </>
            )}

            {/* Section: Reserved Parking */}
            <Text style={[styles.sectionHeading, { marginTop: 16 }]}>Reserved Parking</Text>
            <View style={styles.parkingCountersBox}>
              <View style={styles.parkingCounterRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.parkingLabel}>Covered Parking</Text>
                  <Text style={styles.parkingSub}>Basement / Stilt reserved slots</Text>
                </View>
                <View style={styles.stepperContainer}>
                  <TouchableOpacity
                    style={styles.stepperBtn}
                    onPress={() => setCoveredParking(Math.max(0, coveredParking - 1))}
                    activeOpacity={0.7}
                  >
                    <Minus size={15} color="#111111" strokeWidth={2.5} />
                  </TouchableOpacity>
                  <Text style={styles.stepperValue}>{coveredParking}</Text>
                  <TouchableOpacity
                    style={styles.stepperBtn}
                    onPress={() => setCoveredParking(coveredParking + 1)}
                    activeOpacity={0.7}
                  >
                    <Plus size={15} color="#111111" strokeWidth={2.5} />
                  </TouchableOpacity>
                </View>
              </View>

              <View style={[styles.parkingCounterRow, { marginTop: 14, paddingTop: 14, borderTopWidth: 1, borderTopColor: "#F1F5F9" }]}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.parkingLabel}>Open Parking</Text>
                  <Text style={styles.parkingSub}>Compound / Surface dedicated spots</Text>
                </View>
                <View style={styles.stepperContainer}>
                  <TouchableOpacity
                    style={styles.stepperBtn}
                    onPress={() => setOpenParking(Math.max(0, openParking - 1))}
                    activeOpacity={0.7}
                  >
                    <Minus size={15} color="#111111" strokeWidth={2.5} />
                  </TouchableOpacity>
                  <Text style={styles.stepperValue}>{openParking}</Text>
                  <TouchableOpacity
                    style={styles.stepperBtn}
                    onPress={() => setOpenParking(openParking + 1)}
                    activeOpacity={0.7}
                  >
                    <Plus size={15} color="#111111" strokeWidth={2.5} />
                  </TouchableOpacity>
                </View>
              </View>
            </View>

            {/* Section: Description */}
            <Text style={[styles.sectionHeading, { marginTop: 18 }]}>Description</Text>
            <Text style={styles.fieldHeading}>What makes your property unique?</Text>
            <View
              style={[
                styles.textareaWrapper,
                errors.description && { borderColor: COLORS.danger, backgroundColor: "#FEF2F2" },
              ]}
            >
              <TextInput
                style={styles.textareaInput}
                multiline
                numberOfLines={4}
                value={description}
                onChangeText={setDescription}
                placeholder="Add property description..."
                placeholderTextColor="#94A3B8"
                maxLength={1000}
                underlineColorAndroid="transparent"
              />
              <Text style={styles.characterCounter}>
                {description.length} / 1000 characters
              </Text>
            </View>
            {errors.description && (
              <Text style={styles.errorInlineText}>{errors.description}</Text>
            )}
          </View>
        )}

        {/* =========================================================
            STEP 6 — AMENITIES
            ========================================================= */}
        {currentStep === 6 && (
          <View style={styles.card}>
            <Text style={styles.cardHeaderTitle}>Amenities</Text>
            <Text style={styles.cardHeaderSub}>
              Highlight building conveniences, security, facing, and unique features.
            </Text>

            {/* Section: Ownership */}
            <Text style={styles.sectionHeading}>Ownership</Text>
            <View style={styles.chipsRow}>
              {OWNERSHIP_OPTIONS.map((opt) => (
                <SelectionChip
                  key={opt}
                  label={opt}
                  selected={ownership === opt}
                  onPress={() => setOwnership(opt)}
                />
              ))}
            </View>

            {/* Section: Property Features */}
            <Text style={[styles.sectionHeading, { marginTop: 16 }]}>Property Features</Text>
            <View style={styles.chipsRow}>
              {(showAllFeatures
                ? [...INITIAL_PROPERTY_FEATURES, ...EXTRA_PROPERTY_FEATURES]
                : INITIAL_PROPERTY_FEATURES
              ).map((feat) => (
                <SelectionChip
                  key={feat}
                  label={feat}
                  selected={propertyFeatures.includes(feat)}
                  onPress={() => toggleItem(propertyFeatures, setPropertyFeatures, feat)}
                />
              ))}
            </View>
            <TouchableOpacity
              style={styles.viewMoreBtn}
              onPress={() => setShowAllFeatures(!showAllFeatures)}
              activeOpacity={0.7}
            >
              <Text style={styles.viewMoreBtnText}>
                {showAllFeatures ? "View Less Features" : "+ View More Features"}
              </Text>
              {showAllFeatures ? (
                <ChevronUp size={15} color={COLORS.primary} style={{ marginLeft: 4 }} />
              ) : (
                <ChevronDown size={15} color={COLORS.primary} style={{ marginLeft: 4 }} />
              )}
            </TouchableOpacity>

            {/* Section: Amenities */}
            <Text style={[styles.sectionHeading, { marginTop: 16 }]}>Amenities</Text>
            <View style={styles.chipsRow}>
              {(showAllAmenities
                ? [...INITIAL_AMENITIES, ...EXTRA_AMENITIES]
                : INITIAL_AMENITIES
              ).map((amenity) => (
                <SelectionChip
                  key={amenity}
                  label={amenity}
                  selected={selectedAmenities.includes(amenity)}
                  onPress={() => toggleItem(selectedAmenities, setSelectedAmenities, amenity)}
                />
              ))}
            </View>
            <TouchableOpacity
              style={styles.viewMoreBtn}
              onPress={() => setShowAllAmenities(!showAllAmenities)}
              activeOpacity={0.7}
            >
              <Text style={styles.viewMoreBtnText}>
                {showAllAmenities ? "View Less Amenities" : "+ View More Amenities"}
              </Text>
              {showAllAmenities ? (
                <ChevronUp size={15} color={COLORS.primary} style={{ marginLeft: 4 }} />
              ) : (
                <ChevronDown size={15} color={COLORS.primary} style={{ marginLeft: 4 }} />
              )}
            </TouchableOpacity>

            {/* Section: No. of Open Sides */}
            <Text style={[styles.sectionHeading, { marginTop: 16 }]}>No. of Open Sides</Text>
            <View style={styles.chipsRow}>
              {OPEN_SIDES_OPTIONS.map((sides) => (
                <SelectionChip
                  key={sides}
                  label={sides}
                  selected={openSides === sides}
                  onPress={() => setOpenSides(sides)}
                />
              ))}
            </View>

            {/* Section: Overlooking */}
            <Text style={[styles.sectionHeading, { marginTop: 16 }]}>Overlooking</Text>
            <View style={styles.chipsRow}>
              {OVERLOOKING_OPTIONS.map((ov) => (
                <SelectionChip
                  key={ov}
                  label={ov}
                  selected={overlooking === ov}
                  onPress={() => setOverlooking(ov)}
                />
              ))}
            </View>

            {/* Section: Power Backup */}
            <Text style={[styles.sectionHeading, { marginTop: 16 }]}>Power Backup</Text>
            <View style={styles.chipsRow}>
              {POWER_BACKUP_OPTIONS.map((pb) => (
                <SelectionChip
                  key={pb}
                  label={pb}
                  selected={powerBackup === pb}
                  onPress={() => setPowerBackup(pb)}
                />
              ))}
            </View>

          </View>
        )}

        {/* =========================================================
            STEP 7 — REVIEW (Exact Buyer Visual System Structure)
            ========================================================= */}
        {currentStep === 7 && (
          <View style={styles.reviewWrapper}>
            {/* Action Bar inside review: Edit button */}
            <View style={styles.reviewHeaderRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardHeaderTitle}>Review Property</Text>
                <Text style={styles.cardHeaderSub}>
                  Complete buyer listing preview before publishing
                </Text>
              </View>
              <TouchableOpacity
                style={styles.reviewEditPill}
                onPress={() => setShowEditStepModal(true)}
                activeOpacity={0.8}
              >
                <Edit size={14} color={COLORS.primary} style={{ marginRight: 4 }} />
                <Text style={styles.reviewEditText}>Edit</Text>
              </TouchableOpacity>
            </View>

            {/* Submit failure banner: stays on Review, keeps all form data. */}
            {submitError ? (
              <View style={styles.submitErrorBanner}>
                <AlertTriangle size={16} color={COLORS.danger} style={{ marginRight: 8 }} />
                <Text style={styles.submitErrorText}>{submitError}</Text>
              </View>
            ) : null}

            {/* Upload failure banner: names only currently-failed photos;
                cleared automatically when those photos are deleted. */}
            {!submitError && uploadError ? (
              <View style={styles.submitErrorBanner}>
                <AlertTriangle size={16} color={COLORS.danger} style={{ marginRight: 8 }} />
                <Text style={styles.submitErrorText}>{uploadError}</Text>
              </View>
            ) : null}

            {/* HERO IMAGE GALLERY PREVIEW */}
            {photosList.length > 0 ? (() => {
              const safeIdx = Math.min(activePreviewIndex, photosList.length - 1);
              const activeUri = photosList[safeIdx]?.url || coverPhoto?.url;
              return (
                <View style={styles.heroPreviewBox}>
                  <TouchableOpacity
                    activeOpacity={0.92}
                    onPress={() => setShowGalleryModal(true)}
                  >
                    <SafeImage
                      source={{ uri: activeUri }}
                      style={styles.heroMainImage}
                      resizeMode="cover"
                    />
                  </TouchableOpacity>

                  <View style={styles.heroOverlayPill}>
                    <Text style={styles.heroOverlayText}>
                      FOR {lookingTo === "New" ? "NEW SALE" : lookingTo.toUpperCase()}
                    </Text>
                  </View>

                  <TouchableOpacity
                    style={styles.heroCounterPill}
                    activeOpacity={0.8}
                    onPress={() => setShowGalleryModal(true)}
                  >
                    <Camera size={12} color="#FFFFFF" style={{ marginRight: 4 }} />
                    <Text style={styles.heroCounterText}>
                      {safeIdx + 1} of {photosList.length}
                    </Text>
                  </TouchableOpacity>

                  {/* Thumbnails strip */}
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    style={styles.thumbnailStrip}
                    contentContainerStyle={{ paddingHorizontal: 12, paddingVertical: 8 }}
                  >
                    {photosList.map((photo, idx) => (
                      <TouchableOpacity
                        key={photo.id || idx}
                        onPress={() => setActivePreviewIndex(idx)}
                        style={[
                          styles.stripThumbWrapper,
                          safeIdx === idx && styles.stripThumbSelected,
                        ]}
                      >
                        <SafeImage source={{ uri: photo.url }} style={styles.stripThumbImage} resizeMode="cover" />
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                </View>
              );
            })() : (
              <View style={[styles.heroPreviewBox, { paddingVertical: 28, alignItems: "center", justifyContent: "center" }]}>
                <Camera size={24} color="#94A3B8" />
                <Text style={{ marginTop: 8, fontSize: 13, color: "#64748B", fontWeight: "600" }}>
                  No photos added yet
                </Text>
              </View>
            )}

            {/* CORE HEADLINE CARD */}
            <View style={styles.buyerCard}>
              <Text style={styles.buyerTitle}>
                {propertyTitle}
              </Text>
              <View style={styles.buyerLocRow}>
                <MapPin size={15} color={COLORS.primary} style={{ marginRight: 4 }} />
                <Text style={styles.buyerLocText}>
                  {locality}, {city}
                </Text>
              </View>

              <View style={styles.buyerPriceRow}>
                <Text style={styles.buyerPrice}>
                  {(() => {
                    const priceVal = parseOwnerNumeric(monthlyRent);
                    if (lookingTo === "Resale" || lookingTo === "New") {
                      if (priceVal !== null && priceVal >= 10000000) {
                        return `₹${(priceVal / 10000000).toFixed(2)} Cr`;
                      }
                      if (priceVal !== null && priceVal >= 100000) {
                        return `₹${(priceVal / 100000).toFixed(2)} L`;
                      }
                    }
                    return `₹${formatRupeesPreview(monthlyRent)}`;
                  })()}{" "}
                  {lookingTo !== "Resale" && lookingTo !== "New" && (
                    <Text style={styles.buyerPriceUnit}>/ month</Text>
                  )}
                </Text>
                {lookingTo !== "Resale" && lookingTo !== "New" && rentNegotiable === "Yes" && (
                  <View style={styles.negotiablePill}>
                    <Text style={styles.negotiablePillText}>Negotiable</Text>
                  </View>
                )}
              </View>

              {/* Quick specs chips */}
              <View style={styles.buyerSpecsRow}>
                {propertyName.trim() ? (
                  <View style={styles.buyerSpecChip}>
                    <Text style={styles.buyerSpecChipText}>
                      {category === "Residential" && !isLandType(propertyType)
                        ? [formatBhkChip(bhk), propertyType].filter(Boolean).join(" ")
                        : `${category} ${propertyType}`}
                    </Text>
                  </View>
                ) : null}
                {carpetArea ? (
                  <View style={styles.buyerSpecChip}>
                    <Text style={styles.buyerSpecChipText}>{carpetArea} sq.ft</Text>
                  </View>
                ) : null}
                {!isLandType(propertyType) && furnishing ? (
                  <View style={styles.buyerSpecChip}>
                    <Text style={styles.buyerSpecChipText}>{furnishing}</Text>
                  </View>
                ) : null}
                {!isLandType(propertyType) && (floorOn || totalFloors) ? (
                  <View style={styles.buyerSpecChip}>
                    <Text style={styles.buyerSpecChipText}>
                      {floorOn && totalFloors ? `Floor ${floorOn} of ${totalFloors}` : floorOn ? `Floor ${floorOn}` : `${totalFloors} Floors`}
                    </Text>
                  </View>
                ) : null}
                {propertyAge ? (
                  <View style={styles.buyerSpecChip}>
                    <Text style={styles.buyerSpecChipText}>{propertyAge}</Text>
                  </View>
                ) : null}
              </View>
            </View>

            {/* SECTION 1: OVERVIEW */}
            <View style={styles.buyerCard}>
              <Text style={styles.buyerCardTitle}>Overview</Text>
              <View style={styles.keyValueRow}>
                <Text style={styles.keyText}>Posted As</Text>
                <Text style={styles.valText}>{formatPostedByBadge(postedAs || "OWNER")}</Text>
              </View>
              {lookingTo === "Resale" || lookingTo === "New" ? (
                <>
                  <View style={styles.keyValueRow}>
                    <Text style={styles.keyText}>Availability Status</Text>
                    <Text style={styles.valText}>{availabilityStatus || "Not specified"}</Text>
                  </View>
                  <View style={styles.keyValueRow}>
                    <Text style={styles.keyText}>Property Age</Text>
                    <Text style={styles.valText}>{propertyAge || "Not specified"}</Text>
                  </View>
                  <View style={[styles.keyValueRow, { borderBottomWidth: 0 }]}>
                    <Text style={styles.keyText}>Facing</Text>
                    <Text style={styles.valText}>{propertyFacing || "Not specified"}</Text>
                  </View>
                </>
              ) : (
                <>
                  <View style={styles.keyValueRow}>
                    <Text style={styles.keyText}>Available From</Text>
                    <Text style={styles.valText}>{availableFrom || "Not specified"}</Text>
                  </View>
                  <View style={styles.keyValueRow}>
                    <Text style={styles.keyText}>Tenant Preference</Text>
                    <Text style={styles.valText}>{tenantPreference || "Not specified"}</Text>
                  </View>
                  <View style={styles.keyValueRow}>
                    <Text style={styles.keyText}>Security Deposit</Text>
                    <Text style={styles.valText}>
                      {parseOwnerNumeric(securityDeposit) !== null
                        ? `₹${formatRupeesPreview(securityDeposit)}`
                        : "Not specified"}
                    </Text>
                  </View>
                  <View style={styles.keyValueRow}>
                    <Text style={styles.keyText}>Maintenance</Text>
                    <Text style={styles.valText}>
                      {parseOwnerNumeric(maintenanceCharges) !== null
                        ? `₹${formatRupeesPreview(maintenanceCharges)}${maintenanceFrequency ? ` / ${maintenanceFrequency}` : ""}`
                        : "Not specified"}
                    </Text>
                  </View>
                  <View style={styles.keyValueRow}>
                    <Text style={styles.keyText}>Lock-in Period</Text>
                    <Text style={styles.valText}>{lockInPeriod || "Not specified"}</Text>
                  </View>
                  <View style={[styles.keyValueRow, { borderBottomWidth: 0 }]}>
                    <Text style={styles.keyText}>Agreement Tenure</Text>
                    <Text style={styles.valText}>{preferredAgreementDuration || "Not specified"}</Text>
                  </View>
                </>
              )}
            </View>

            {/* SECTION 2: LOCATION */}
            <View style={styles.buyerCard}>
              <Text style={styles.buyerCardTitle}>Location</Text>
              <Text style={styles.buyerAddressText}>
                {[houseNo, apartmentSociety, subLocality, locality, district, city, stateName]
                  .filter(Boolean)
                  .join(", ") || "Address details not entered yet"}
                {pincode ? ` — ${pincode}` : ""}
              </Text>
              {propertyLocation?.formattedAddress ? (
                <Text style={[styles.landmarkText, { marginTop: 6 }]}>
                  Selected address: {propertyLocation.formattedAddress}
                </Text>
              ) : null}
              {landmark ? (
                <View style={{ flexDirection: "row", alignItems: "center", marginTop: 6 }}>
                  <Compass size={13} color="#64748B" style={{ marginRight: 5 }} />
                  <Text style={styles.landmarkText}>Landmark: {landmark}</Text>
                </View>
              ) : null}
              <View style={{ flexDirection: "row", alignItems: "center", marginTop: 6, flexWrap: "wrap", gap: 6 }}>
                <MapPin
                  size={13}
                  color={isCompleteLocation(propertyLocation) ? COLORS.success : isEditing ? "#64748B" : COLORS.error}
                  style={{ marginRight: 2 }}
                />
                <Text
                  style={[
                    styles.landmarkText,
                    { flex: 1 },
                    isCompleteLocation(propertyLocation)
                      ? { color: COLORS.success, fontWeight: "600" }
                      : !isEditing && { color: COLORS.error, fontWeight: "600" },
                  ]}
                >
                  {isCompleteLocation(propertyLocation)
                    ? `Location confirmed · ${formatCoordinates(propertyLocation)}`
                    : isEditing
                      ? "Map location: not set (optional for existing listing)"
                      : "Location status: NOT SELECTED (required before publishing)"}
                </Text>
                <TouchableOpacity onPress={() => setLocationPickerOpen(true)} activeOpacity={0.8}>
                  <Text style={{ fontSize: 12.5, fontWeight: "700", color: COLORS.primary }}>
                    {isCompleteLocation(propertyLocation) ? "Change" : "Set Location"}
                  </Text>
                </TouchableOpacity>
              </View>
              {/* Pincode is required before submit; editable here so a Review-time
                  validation error can be fixed without leaving Review. */}
              <View style={{ marginTop: 12 }}>
                <FormInput
                  label="Pincode (Required)"
                  value={pincode}
                  onChangeText={(text) => {
                    setPincode(text.replace(/[^0-9]/g, "").slice(0, 6));
                    if (submitError) setSubmitError(null);
                  }}
                  placeholder="e.g. 600040"
                  keyboardType="numeric"
                  error={errors.pincode}
                  helperText="6-digit Indian pincode (e.g. 600040, 641001, 560038). Required before publishing."
                />
              </View>
            </View>

            {/* SECTION 3: ROOM DETAILS (not applicable for land / plots) */}
            {!isLandType(propertyType) && (
              <View style={styles.buyerCard}>
                <Text style={styles.buyerCardTitle}>Room Details</Text>
                <View style={styles.keyValueRow}>
                  <Text style={styles.keyText}>Bedrooms</Text>
                  <Text style={styles.valText}>{bedrooms || "Not specified"}</Text>
                </View>
                <View style={styles.keyValueRow}>
                  <Text style={styles.keyText}>Bathrooms</Text>
                  <Text style={styles.valText}>{bathrooms || "Not specified"}</Text>
                </View>
                <View style={styles.keyValueRow}>
                  <Text style={styles.keyText}>Balconies</Text>
                  <Text style={styles.valText}>{balconies || "Not specified"}</Text>
                </View>
                {otherRooms.length > 0 && (
                  <View style={[styles.keyValueRow, { borderBottomWidth: 0 }]}>
                    <Text style={styles.keyText}>Other Rooms</Text>
                    <Text style={styles.valText}>{otherRooms.join(", ")}</Text>
                  </View>
                )}
              </View>
            )}

            {/* SECTION 4: AREA DETAILS */}
            <View style={styles.buyerCard}>
              <Text style={styles.buyerCardTitle}>Area Details</Text>
              <View style={styles.keyValueRow}>
                <Text style={styles.keyText}>Carpet Area</Text>
                <Text style={styles.valText}>{carpetArea ? `${carpetArea} sq.ft` : "Not specified"}</Text>
              </View>
              {builtUpArea ? (
                <View style={styles.keyValueRow}>
                  <Text style={styles.keyText}>Built-up Area</Text>
                  <Text style={styles.valText}>{builtUpArea} sq.ft</Text>
                </View>
              ) : null}
              {superBuiltUpArea ? (
                <View style={[styles.keyValueRow, { borderBottomWidth: 0 }]}>
                  <Text style={styles.keyText}>Super Built-up Area</Text>
                  <Text style={styles.valText}>{superBuiltUpArea} sq.ft</Text>
                </View>
              ) : null}
            </View>

            {/* SECTION 5: FLOOR DETAILS (not applicable for land / plots) */}
            {!isLandType(propertyType) && (
              <View style={styles.buyerCard}>
                <Text style={styles.buyerCardTitle}>Floor Details</Text>
                <View style={styles.keyValueRow}>
                  <Text style={styles.keyText}>Property on Floor</Text>
                  <Text style={styles.valText}>{floorOn || "Not specified"}</Text>
                </View>
                <View style={styles.keyValueRow}>
                  <Text style={styles.keyText}>Total Floors in Building</Text>
                  <Text style={styles.valText}>{totalFloors || "Not specified"}</Text>
                </View>
                <View style={[styles.keyValueRow, { borderBottomWidth: 0 }]}>
                  <Text style={styles.keyText}>Duplex</Text>
                  <Text style={styles.valText}>{duplex || "Not specified"}</Text>
                </View>
              </View>
            )}

            {/* SECTION 6: RENT & DEPOSIT */}
            <View style={styles.buyerCard}>
              <Text style={styles.buyerCardTitle}>
                {lookingTo === "Resale" || lookingTo === "New" ? "Price & Terms" : "Rent & Deposit"}
              </Text>
              <View style={[styles.keyValueRow, (lookingTo === "Resale" || lookingTo === "New") && { borderBottomWidth: 0 }]}>
                <Text style={styles.keyText}>
                  {lookingTo === "Resale" ? "Resale Price" : lookingTo === "New" ? "Expected Price" : "Monthly Rent"}
                </Text>
                <Text style={[styles.valText, { color: COLORS.primary, fontWeight: "600" }]}>
                  {parseOwnerNumeric(monthlyRent) !== null
                    ? `₹${formatRupeesPreview(monthlyRent)}${lookingTo !== "Resale" && lookingTo !== "New" ? " / month" : ""}`
                    : "Not specified"}
                </Text>
              </View>
              {lookingTo !== "Resale" && lookingTo !== "New" && (
                <>
                  <View style={styles.keyValueRow}>
                    <Text style={styles.keyText}>Security Deposit</Text>
                    <Text style={styles.valText}>
                      {parseOwnerNumeric(securityDeposit) !== null
                        ? `₹${formatRupeesPreview(securityDeposit)}`
                        : "Not specified"}
                    </Text>
                  </View>
                  <View style={styles.keyValueRow}>
                    <Text style={styles.keyText}>Maintenance</Text>
                    <Text style={styles.valText}>
                      {parseOwnerNumeric(maintenanceCharges) !== null
                        ? `₹${formatRupeesPreview(maintenanceCharges)}${maintenanceFrequency ? ` / ${maintenanceFrequency}` : ""}`
                        : "Not specified"}
                    </Text>
                  </View>
                  <View style={[styles.keyValueRow, { borderBottomWidth: 0 }]}>
                    <Text style={styles.keyText}>Rent Negotiable</Text>
                    <Text style={styles.valText}>{rentNegotiable || "Not specified"}</Text>
                  </View>
                </>
              )}
            </View>

            {/* SECTION 7: FURNISHING (not applicable for land / plots) */}
            {!isLandType(propertyType) && (
              <View style={styles.buyerCard}>
                <Text style={styles.buyerCardTitle}>Furnishing</Text>
                <View style={styles.keyValueRow}>
                  <Text style={styles.keyText}>Furnishing Status</Text>
                  <Text style={styles.valText}>{furnishing || "Not specified"}</Text>
                </View>
              </View>
            )}

            {/* SECTION 8: PARKING */}
            <View style={styles.buyerCard}>
              <Text style={styles.buyerCardTitle}>Reserved Parking</Text>
              <View style={styles.keyValueRow}>
                <Text style={styles.keyText}>Covered Parking</Text>
                <Text style={styles.valText}>{coveredParking} slot{coveredParking === 1 ? "" : "s"}</Text>
              </View>
              <View style={[styles.keyValueRow, { borderBottomWidth: 0 }]}>
                <Text style={styles.keyText}>Open Parking</Text>
                <Text style={styles.valText}>{openParking} slot{openParking === 1 ? "" : "s"}</Text>
              </View>
            </View>

            {/* SECTION 9: AMENITIES & FEATURES */}
            <View style={styles.buyerCard}>
              <Text style={styles.buyerCardTitle}>Amenities & Features</Text>
              <Text style={styles.fieldHeading}>Amenities</Text>
              <View style={styles.chipsRow}>
                {selectedAmenities.map((a) => (
                  <View key={a} style={styles.reviewChip}>
                    <CheckCircle2 size={13} color={COLORS.primary} style={{ marginRight: 5 }} />
                    <Text style={styles.reviewChipText}>{a}</Text>
                  </View>
                ))}
              </View>

              {propertyFeatures.length > 0 && (
                <>
                  <Text style={[styles.fieldHeading, { marginTop: 12 }]}>Property Features</Text>
                  <View style={styles.chipsRow}>
                    {propertyFeatures.map((f) => (
                      <View key={f} style={styles.reviewChip}>
                        <Sparkles size={13} color="#D97706" style={{ marginRight: 5 }} />
                        <Text style={styles.reviewChipText}>{f}</Text>
                      </View>
                    ))}
                  </View>
                </>
              )}

              <View style={[styles.keyValueRow, { marginTop: 10 }]}>
                <Text style={styles.keyText}>Facing</Text>
                <Text style={styles.valText}>{propertyFacing || "Not specified"}</Text>
              </View>
              <View style={styles.keyValueRow}>
                <Text style={styles.keyText}>RERA Registration</Text>
                <Text style={styles.valText}>
                  {reraDisplay({
                    has_rera: hasRera === "Yes" ? true : hasRera === "No" ? false : null,
                    rera_number: hasRera === "Yes" ? reraNumber.trim().toUpperCase() : null,
                  }) || "Not specified"}
                </Text>
              </View>
              <View style={styles.keyValueRow}>
                <Text style={styles.keyText}>Overlooking</Text>
                <Text style={styles.valText}>{overlooking || "Not specified"}</Text>
              </View>
              <View style={styles.keyValueRow}>
                <Text style={styles.keyText}>No. of Open Sides</Text>
                <Text style={styles.valText}>{openSides || "Not specified"}</Text>
              </View>
              <View style={[styles.keyValueRow, { borderBottomWidth: 0 }]}>
                <Text style={styles.keyText}>Power Backup</Text>
                <Text style={styles.valText}>{powerBackup || "Not specified"}</Text>
              </View>
            </View>

            {/* SECTION 10: DESCRIPTION */}
            <View style={styles.buyerCard}>
              <Text style={styles.buyerCardTitle}>What makes your property unique?</Text>
              <Text style={styles.buyerDescText}>{description}</Text>
            </View>

            {/* SECTION 11: PHOTOS LIST */}
            <View style={styles.buyerCard}>
              <Text style={styles.buyerCardTitle}>Photos ({photosList.length})</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 8 }}>
                {photosList.map((p, idx) => (
                  <View key={p.id || idx} style={styles.reviewPhotoThumbWrapper}>
                    <SafeImage source={{ uri: p.url }} style={styles.reviewPhotoThumb} resizeMode="cover" />
                    <Text style={styles.reviewPhotoCatText}>{p.category || "Photo"}</Text>
                  </View>
                ))}
              </ScrollView>
            </View>
          </View>
        )}

        <View style={{ height: 100 }} />
      </ScrollView>

      {/* STICKY BOTTOM ACTION BAR */}
      <View style={styles.bottomBar}>
        {currentStep > 1 && (
          <TouchableOpacity
            style={styles.backBtn}
            onPress={handleBack}
            activeOpacity={0.8}
          >
            <ArrowLeft size={16} color="#111111" strokeWidth={2.2} style={{ marginRight: 6 }} />
            <Text style={styles.backBtnText}>Back</Text>
          </TouchableOpacity>
        )}

        {currentStep < 7 ? (
          <TouchableOpacity
            style={styles.primaryPillBtn}
            onPress={handleNext}
            activeOpacity={0.88}
          >
            <Text style={styles.primaryPillBtnText}>
              {currentStep === 1 ? "Next" : "Continue"}
            </Text>
            <ArrowRight size={17} color="#FFFFFF" strokeWidth={2.4} style={{ marginLeft: 6 }} />
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            style={[styles.primaryPillBtn, isSubmitting && { opacity: 0.6 }]}
            onPress={handlePublishProperty}
            activeOpacity={0.88}
            disabled={isSubmitting}
          >
            <Upload size={17} color="#FFFFFF" strokeWidth={2.4} style={{ marginRight: 6 }} />
            <Text style={styles.primaryPillBtnText}>
              {isSubmitting
                ? "Publishing..."
                : pendingListingId && pendingUploadPhotos.length > 0
                  ? failedCurrentCount > 0
                    ? `Retry Upload (${pendingUploadPhotos.length})`
                    : `Upload (${pendingUploadPhotos.length})`
                  : "Publish Property"}
            </Text>
          </TouchableOpacity>
        )}
      </View>

      {/* MODAL 1: STEP SELECTOR JUMP MODAL FROM REVIEW */}
      <Modal
        visible={showEditStepModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowEditStepModal(false)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setShowEditStepModal(false)}
        >
          <TouchableOpacity
            activeOpacity={1}
            style={styles.modalSheet}
            onPress={(e) => e.stopPropagation?.()}
          >
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Select Step to Edit</Text>
              <TouchableOpacity
                onPress={() => setShowEditStepModal(false)}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <X size={20} color="#111111" />
              </TouchableOpacity>
            </View>

            {RENT_STEPS.slice(0, 6).map((s) => (
              <TouchableOpacity
                key={s.step}
                style={styles.modalStepRow}
                onPress={() => {
                  setShowEditStepModal(false);
                  setCurrentStep(s.step);
                }}
              >
                <View style={styles.modalStepBadge}>
                  <Text style={styles.modalStepBadgeText}>{s.step}</Text>
                </View>
                <Text style={styles.modalStepLabel}>
                  {s.step === 4 && (lookingTo === "Resale" || lookingTo === "New") ? "Price & Terms" : s.fullLabel}
                </Text>
                <ArrowRight size={16} color="#64748B" style={{ marginLeft: "auto" }} />
              </TouchableOpacity>
            ))}
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      {/* MODAL 2: ADD PHOTO CATEGORY PICKER */}
      <Modal
        visible={showPhotoAddModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowPhotoAddModal(false)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setShowPhotoAddModal(false)}
        >
          <TouchableOpacity
            activeOpacity={1}
            style={styles.modalSheet}
            onPress={(e) => e.stopPropagation?.()}
          >
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Choose Photo Category</Text>
              <TouchableOpacity
                onPress={() => setShowPhotoAddModal(false)}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <X size={20} color="#111111" />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalSub}>
              Select the area of the property you want to add:
            </Text>

            <View style={styles.chipsRow}>
              {PHOTO_CATEGORIES.map((cat) => (
                <SelectionChip
                  key={cat}
                  label={cat}
                  selected={selectedPhotoCategory === cat}
                  onPress={() => setSelectedPhotoCategory(cat)}
                />
              ))}
            </View>

            <TouchableOpacity
              style={styles.modalActionBtn}
              onPress={() => handlePickImages(selectedPhotoCategory)}
              activeOpacity={0.88}
            >
              <Plus size={18} color="#FFFFFF" strokeWidth={2.5} style={{ marginRight: 8 }} />
              <Text style={styles.modalActionBtnText} numberOfLines={1}>
                Choose {selectedPhotoCategory} Photos
              </Text>
            </TouchableOpacity>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      {/* MODAL 3: QUICK DATE PICKER MODAL */}
      <Modal
        visible={showDateModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowDateModal(false)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setShowDateModal(false)}
        >
          <TouchableOpacity
            activeOpacity={1}
            style={styles.modalSheet}
            onPress={(e) => e.stopPropagation?.()}
          >
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Select Available From Date</Text>
              <TouchableOpacity
                onPress={() => setShowDateModal(false)}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <X size={20} color="#111111" />
              </TouchableOpacity>
            </View>

            {[
              "Immediately",
              "Within 15 Days",
              "Within 1 Month",
              "Within 2 Months",
              "Within 3 Months",
            ].map((d) => (
              <TouchableOpacity
                key={d}
                style={[styles.modalStepRow, availableFrom === d && { backgroundColor: "#EFF6FF" }]}
                onPress={() => {
                  setAvailableFrom(d);
                  setShowDateModal(false);
                }}
              >
                <Calendar size={16} color={availableFrom === d ? COLORS.primary : "#64748B"} style={{ marginRight: 10 }} />
                <Text style={[styles.modalStepLabel, availableFrom === d && { color: COLORS.primary, fontWeight: "600" }]}>
                  {d}
                </Text>
                {availableFrom === d && <Check size={16} color={COLORS.primary} style={{ marginLeft: "auto" }} />}
              </TouchableOpacity>
            ))}
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      {/* EXIT & SAVE DRAFT CONFIRMATION MODAL */}
      <ConfirmationModal
        visible={showExitConfirmModal}
        title="Save Your Progress?"
        message="You have unsaved changes. Would you like to save this listing as a draft so you can resume later?"
        icon={Clock}
        confirmText="Save & Exit"
        cancelText="Discard"
        onConfirm={async () => {
          if (isEditing) {
            // Edit mode has no drafts: Save & Exit persists via the PATCH
            // update path (same validation as Publish), then exits to the
            // list. Failures stay on the form with data preserved.
            setShowExitConfirmModal(false);
            await handlePublishProperty();
            return;
          }
          // Persist first; navigate only on backend success. On failure we
          // stay on the form with data preserved. Discard never deletes an
          // already-saved server draft.
          const saved = await handleSaveDraftPress();
          setShowExitConfirmModal(false);
          if (saved) {
            navigation.setParams(freshAddParams());
            navigation.navigate("OwnerNavigator", {
              screen: "Properties",
              params: { initialTab: "Draft" },
            });
          }
        }}
        onCancel={() => {
          setShowExitConfirmModal(false);
          // Discarding edit changes keeps the saved server listing intact.
          if (isEditing) {
            exitToProperties();
            return;
          }
          exitToDashboard();
        }}
      />

      {/* FULL PROPERTY GALLERY MODAL */}
      <PropertyGalleryModal
        visible={showGalleryModal}
        onClose={() => setShowGalleryModal(false)}
        photos={photosList}
        property={{
          title: propertyTitle || "Property Preview",
          image: photosList[0]?.url || coverPhoto?.url,
        }}
      />

      {/* SUBSCRIPTION RENEWAL MODAL */}
      <ConfirmationModal
        visible={showRenewModal}
        title="Subscription Renewal Required"
        message="You have utilized your active property listing quota. Upgrade or renew your Owner Plan to publish this property."
        icon={Crown}
        confirmText="Renew Plan"
        cancelText="Cancel"
        onConfirm={() => {
          setShowRenewModal(false);
          navigation.navigate("OwnerPlans");
        }}
        onCancel={() => setShowRenewModal(false)}
      />
      <LocationPickerModal
        visible={locationPickerOpen}
        initialLocation={propertyLocation}
        initialQuery={
          propertyLocation
            ? ""
            : [houseNo, apartmentSociety, subLocality, locality].some((v) => v && v.trim())
              ? [houseNo, apartmentSociety, subLocality, locality, city].filter(Boolean).join(", ")
              : ""
        }
        onClose={() => setLocationPickerOpen(false)}
        onConfirm={(loc) => {
          // A confirmed pick updates coordinates and cleanly replaces/clears
          // stale location fields from previous Google Places selections.
          const next = normalizeLocation(loc);
          const applied = applyPickedPlaceToFormState(
            {
              propertyLocation,
              stateName,
              stateCode,
              district,
              city,
              locality,
              pincode,
            },
            loc,
          );
          if (next) {
            setPropertyLocation(next);
          }
          if (loc) {
            setStateName(applied.stateName);
            setStateCode(applied.stateCode);
            // Names now come from the map: autocomplete ids are re-derived.
            setStateId(null);
            setDistrictId(null);
            setLocalityId(null);
            setDistrict(applied.district);
            setCity(applied.city);
            setLocality(applied.locality);
            setSubLocality(applied.subLocality);
            setPincode(applied.pincode);
            setErrors((prev) => {
              if (!prev.location && !prev.state && !prev.city && !prev.district && !prev.locality && !prev.pincode) return prev;
              const { location: _drop, state: _ds, city: _dc, district: _dd, locality: _dl, pincode: _dp, ...rest } = prev;
              return rest;
            });
          }
          setLocationPickerOpen(false);
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#FFFFFF",
  },
  topHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 12,
    backgroundColor: "#FFFFFF",
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
  },
  headerLeft: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
  },
  headerCircleBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "#FFFFFF",
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#EEF2F6",
    marginRight: 10,
  },
  brandIconWrapper: {
    justifyContent: "center",
    alignItems: "center",
    marginRight: 10,
  },
  headerTitles: {
    flex: 1,
  },
  headerSubtitle: {
    fontSize: 11,
    color: "#0E2773",
    fontWeight: "700",
    letterSpacing: 0.4,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: "600",
    color: "#111111",
    letterSpacing: -0.3,
    marginTop: 2,
  },
  headerRight: {
    flexDirection: "row",
    alignItems: "center",
  },
  saveDraftBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 100,
    backgroundColor: COLORS.primary,
    borderWidth: 1,
    borderColor: COLORS.primary,
  },
  saveDraftText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#FFFFFF",
  },
  // Saved state: grey/disabled (also applied while Saving...).
  saveDraftBtnSaved: {
    backgroundColor: "#F1F5F9",
    borderColor: "#E2E8F0",
  },
  saveDraftTextSaved: {
    color: "#94A3B8",
  },
  container: {
    flex: 1,
    backgroundColor: "#FFFFFF",
  },
  scrollContent: {
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 110,
  },
  card: {
    backgroundColor: "#FFFFFF",
    padding: 0,
  },
  cardHeaderTitle: {
    fontSize: 22,
    fontWeight: "800",
    color: "#0F172A",
    letterSpacing: -0.6,
  },
  cardHeaderSub: {
    fontSize: 13.5,
    color: "#64748B",
    marginTop: 4,
    marginBottom: 20,
    lineHeight: 20,
  },
  sectionHeading: {
    fontSize: 15,
    fontWeight: "700",
    color: "#0F172A",
    marginTop: 22,
    marginBottom: 10,
    letterSpacing: -0.2,
  },
  fieldHeading: {
    fontSize: 12,
    fontWeight: "700",
    color: "#64748B",
    textTransform: "uppercase",
    letterSpacing: 0.6,
    marginTop: 18,
    marginBottom: 8,
  },
  segmentedRow: {
    flexDirection: "row",
    backgroundColor: "#F1F5F9",
    borderRadius: 6,
    padding: 3.5,
    marginBottom: 14,
  },
  underlineTabRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 16,
  },
  // "You're looking to?" tabs: selected = filled brand block, others plain text.
  underlineTabItem: {
    height: 34,
    paddingHorizontal: 12,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  underlineTabItemActive: {
    backgroundColor: COLORS.primary,
    paddingHorizontal: 20,
  },
  underlineTabText: {
    fontSize: 16,
    letterSpacing: -0.2,
  },
  underlineTabTextActive: {
    color: "#FFFFFF",
    fontWeight: "500",
  },
  underlineTabTextInactive: {
    color: "#111827",
    fontWeight: "400",
  },
  listingStatusInfo: {
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#FDE68A",
    backgroundColor: "#FFFBEB",
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  postedAsGroup: {
    gap: 10,
    marginBottom: 14,
  },
  postedAsCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    backgroundColor: "#FFFFFF",
    padding: 12,
  },
  postedAsCardActive: {
    borderColor: COLORS.primary,
    backgroundColor: "#EFF6FF",
  },
  postedAsCardError: {
    borderColor: "#FCA5A5",
  },
  postedAsIconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  postedAsIconBoxActive: {
    backgroundColor: COLORS.primary,
  },
  postedAsIconBoxOwner: {
    backgroundColor: "#ECFDF5",
  },
  postedAsIconBoxMediator: {
    backgroundColor: "#FFFBEB",
  },
  postedAsTitle: {
    fontSize: 14,
    fontWeight: "700",
    color: "#0F172A",
  },
  postedAsDesc: {
    fontSize: 12,
    color: "#475569",
    marginTop: 2,
    lineHeight: 17,
  },
  postedAsLockedBox: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    backgroundColor: "#F8FAFC",
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 14,
  },
  postedAsLockedMeta: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  postedAsLockedText: {
    fontSize: 12,
    color: "#64748B",
    fontWeight: "500",
  },
  listingStatusInfoValue: {
    fontSize: 14,
    fontWeight: "700",
    color: "#92400E",
  },
  listingStatusInfoText: {
    fontSize: 12,
    color: "#A16207",
    marginTop: 3,
    lineHeight: 17,
  },
  chipsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    marginBottom: 8,
  },
  formRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  errorInlineText: {
    color: COLORS.danger,
    fontSize: 12,
    fontWeight: "500",
    marginTop: 2,
    marginBottom: 8,
  },
  submitErrorBanner: {
    flexDirection: "row",
    alignItems: "flex-start",
    backgroundColor: "#FEF2F2",
    borderWidth: 1,
    borderColor: "#FECACA",
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  submitErrorText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: "500",
    color: "#B91C1C",
    lineHeight: 18,
  },
  mapCard: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    backgroundColor: "#F8FAFC",
    padding: 16,
    marginTop: 6,
  },
  mapVisualBox: {
    alignItems: "center",
    paddingVertical: 18,
  },
  mapVisualTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: "#0F172A",
    marginTop: 8,
  },
  mapVisualSub: {
    fontSize: 12,
    color: "#64748B",
    marginTop: 3,
  },
  setMapBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.primary,
    borderRadius: 10,
    paddingVertical: 11,
    marginTop: 12,
  },
  setMapBtnText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#FFFFFF",
  },
  datePickerBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 6,
    paddingHorizontal: 14,
    minHeight: 48,
  },
  datePickerText: {
    fontSize: 14,
    fontWeight: "500",
    color: "#0F172A",
  },
  largeUploadArea: {
    borderWidth: 1.5,
    borderColor: "#CBD5E1",
    borderStyle: "dashed",
    borderRadius: 16,
    backgroundColor: "#F8FAFC",
    alignItems: "center",
    paddingVertical: 26,
    paddingHorizontal: 16,
    marginBottom: 16,
  },
  uploadIconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: "#FFFFFF",
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 10,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  uploadPrimaryText: {
    fontSize: 14.5,
    fontWeight: "700",
    color: "#0F172A",
  },
  uploadHelperText: {
    fontSize: 12,
    color: "#64748B",
    marginTop: 4,
    marginBottom: 12,
  },
  uploadSupportRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  supportBadge: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 4,
    marginHorizontal: 4,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  supportBadgeText: {
    fontSize: 11,
    fontWeight: "500",
    color: "#334155",
  },
  photosGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
  },
  photoItemCard: {
    width: "48%",
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    overflow: "hidden",
    marginBottom: 12,
  },
  photoThumbnail: {
    width: "100%",
    height: 110,
    backgroundColor: "#F1F5F9",
  },
  coverPhotoPill: {
    position: "absolute",
    top: 6,
    left: 6,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: COLORS.primary,
    borderRadius: 12,
    paddingHorizontal: 6,
    paddingVertical: 3,
  },
  coverPhotoPillText: {
    color: "#FFFFFF",
    fontSize: 9,
    fontWeight: "700",
    letterSpacing: 0.5,
  },
  photoCategoryBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    backgroundColor: "#F8FAFC",
  },
  photoCategoryText: {
    fontSize: 11,
    color: "#475569",
    fontWeight: "500",
  },
  photoActionsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-around",
    paddingVertical: 6,
    borderTopWidth: 1,
    borderTopColor: "#F1F5F9",
  },
  miniPhotoActionBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: "#F1F5F9",
    justifyContent: "center",
    alignItems: "center",
  },
  parkingCountersBox: {
    backgroundColor: "#F8FAFC",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    padding: 14,
    marginTop: 4,
  },
  parkingCounterRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  parkingLabel: {
    fontSize: 14,
    fontWeight: "600",
    color: "#0F172A",
  },
  parkingSub: {
    fontSize: 11,
    color: "#64748B",
    marginTop: 2,
  },
  stepperContainer: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderRadius: 6,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    paddingHorizontal: 4,
    paddingVertical: 2,
  },
  stepperBtn: {
    width: 32,
    height: 32,
    borderRadius: 6,
    backgroundColor: "#F1F5F9",
    justifyContent: "center",
    alignItems: "center",
  },
  stepperValue: {
    fontSize: 14,
    fontWeight: "700",
    color: "#0F172A",
    paddingHorizontal: 12,
  },
  textareaWrapper: {
    backgroundColor: "#FFFFFF",
    borderWidth: 1.5,
    borderColor: "#CBD5E1",
    borderRadius: 14,
    padding: 12,
  },
  textareaInput: {
    fontSize: 14,
    color: "#0F172A",
    minHeight: 80,
    textAlignVertical: "top",
    outlineStyle: "none",
    outlineWidth: 0,
  },
  characterCounter: {
    alignSelf: "flex-end",
    fontSize: 11,
    color: "#94A3B8",
    marginTop: 4,
  },
  viewMoreBtn: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    paddingVertical: 6,
    marginBottom: 6,
  },
  viewMoreBtnText: {
    fontSize: 13,
    fontWeight: "600",
    color: COLORS.primary,
  },
  reviewWrapper: {
    gap: 12,
  },
  reviewHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 4,
  },
  reviewEditPill: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#BFDBFE",
    borderRadius: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  reviewEditText: {
    fontSize: 12,
    fontWeight: "600",
    color: COLORS.primary,
  },
  heroPreviewBox: {
    borderRadius: 16,
    overflow: "hidden",
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#EEF2F6",
  },
  heroMainImage: {
    width: "100%",
    height: 220,
    backgroundColor: "#E2E8F0",
  },
  heroOverlayPill: {
    position: "absolute",
    top: 12,
    left: 12,
    backgroundColor: COLORS.primary,
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  heroOverlayText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.5,
  },
  heroCounterPill: {
    position: "absolute",
    top: 12,
    right: 12,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(0, 0, 0, 0.65)",
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  heroCounterText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontWeight: "600",
  },
  thumbnailStrip: {
    backgroundColor: "#FFFFFF",
    borderTopWidth: 1,
    borderTopColor: "#EEF2F6",
  },
  stripThumbWrapper: {
    width: 52,
    height: 52,
    borderRadius: 8,
    overflow: "hidden",
    marginRight: 8,
    borderWidth: 2,
    borderColor: "transparent",
  },
  stripThumbSelected: {
    borderColor: COLORS.primary,
  },
  stripThumbImage: {
    width: "100%",
    height: "100%",
  },
  buyerCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#EEF2F6",
    padding: 16,
  },
  buyerTitle: {
    fontSize: 19,
    fontWeight: "700",
    color: "#0F172A",
    letterSpacing: -0.4,
  },
  buyerLocRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 4,
    marginBottom: 10,
  },
  buyerLocText: {
    fontSize: 14,
    color: "#475569",
    fontWeight: "500",
  },
  buyerPriceRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 12,
  },
  buyerPrice: {
    fontSize: 22,
    fontWeight: "800",
    color: "#0F172A",
    letterSpacing: -0.5,
  },
  buyerPriceUnit: {
    fontSize: 14,
    fontWeight: "500",
    color: "#64748B",
  },
  negotiablePill: {
    backgroundColor: "#F0FDF4",
    borderWidth: 1,
    borderColor: "#BBF7D0",
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginLeft: 10,
  },
  negotiablePillText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#16A34A",
  },
  buyerSpecsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 4,
  },
  buyerSpecChip: {
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  buyerSpecChipText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#334155",
  },
  buyerCardTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: "#0F172A",
    marginBottom: 12,
  },
  keyValueRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
  },
  keyText: {
    fontSize: 13,
    color: "#64748B",
  },
  valText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#0F172A",
  },
  buyerAddressText: {
    fontSize: 14,
    lineHeight: 20,
    color: "#334155",
  },
  landmarkText: {
    fontSize: 12,
    color: "#64748B",
  },
  reviewChip: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginRight: 8,
    marginBottom: 8,
  },
  reviewChipText: {
    fontSize: 12,
    fontWeight: "500",
    color: "#0F172A",
  },
  buyerDescText: {
    fontSize: 14,
    lineHeight: 21,
    color: "#334155",
  },
  reviewPhotoThumbWrapper: {
    width: 100,
    marginRight: 10,
  },
  reviewPhotoThumb: {
    width: 100,
    height: 75,
    borderRadius: 10,
    backgroundColor: "#E2E8F0",
  },
  reviewPhotoCatText: {
    fontSize: 11,
    color: "#64748B",
    marginTop: 4,
    textAlign: "center",
  },
  bottomBar: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: "#FFFFFF",
    borderTopWidth: 1,
    borderTopColor: "#F1F5F9",
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: Platform.OS === "ios" ? 30 : 16,
    flexDirection: "row",
    alignItems: "center",
  },
  backBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    height: 50,
    paddingHorizontal: 20,
    borderRadius: 100,
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    marginRight: 10,
  },
  backBtnText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#0F172A",
  },
  primaryPillBtn: {
    flex: 1,
    flexDirection: "row",
    height: 50,
    borderRadius: 100,
    backgroundColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
  },
  primaryPillBtnText: {
    fontSize: 15,
    fontWeight: "700",
    color: "#FFFFFF",
    letterSpacing: 0.2,
    includeFontPadding: false,
    lineHeight: 20,
  },
  modalActionBtn: {
    flexDirection: "row",
    height: 50,
    borderRadius: 10,
    backgroundColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
    width: "100%",
    marginTop: 20,
    marginBottom: 4,
  },
  modalActionBtnText: {
    fontSize: 15,
    fontWeight: "700",
    color: "#FFFFFF",
    letterSpacing: 0.2,
    includeFontPadding: false,
    lineHeight: 20,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.45)",
    justifyContent: "flex-end",
  },
  modalSheet: {
    backgroundColor: "#FFFFFF",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: Platform.OS === "ios" ? 40 : 28,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 14,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: "700",
    color: "#0F172A",
  },
  modalSub: {
    fontSize: 13,
    color: "#64748B",
    marginBottom: 12,
  },
  modalStepRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
    borderRadius: 8,
    paddingHorizontal: 6,
  },
  modalStepBadge: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: "#EFF6FF",
    justifyContent: "center",
    alignItems: "center",
    marginRight: 10,
  },
  modalStepBadgeText: {
    fontSize: 12,
    fontWeight: "700",
    color: COLORS.primary,
  },
  modalStepLabel: {
    fontSize: 14,
    fontWeight: "500",
    color: "#0F172A",
  },
});
