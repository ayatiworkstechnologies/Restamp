import React, { useState, useRef, useEffect, memo } from "react";
import WhatsAppIcon from "../../../shared/components/WhatsAppIcon.js";
import {
  View,
  Text,
  StyleSheet,
  Modal,
  Image,
  TouchableOpacity,
  TextInput,
  Alert,
  Dimensions,
  Platform,
  Share,
  Linking,
  ActivityIndicator,
  StatusBar,
  Keyboard,
  ScrollView as PlainScrollView,
} from "react-native";
import { ScrollView, KeyboardAvoidingView } from "../../../shared/components/KeyboardSafe.js";
import {
  ArrowLeft,
  Heart,
  Bookmark,
  Share2,
  CheckCircle2,
  MapPin,
  Phone,
  Send,
  MessageSquare,
  Calendar,
  Droplet,
  Activity,
  Shield,
  Zap,
  Layers,
  Truck,
  Home,
  Star,
  Check,
  X,
  ChevronRight,
  Users,
  Armchair,
  Tag,
  Compass,
  ShieldCheck,
  Maximize2,
  Car,
  Edit,
  MessageCircle,
} from "../../../shared/components/HugeIcon.js";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import COLORS from "../../../shared/constants/colors.js";
import { MediatorDisclosureBanner, PostedAsBadge } from "../../../shared/components/PostedAsBadge.js";
import { contactActionLabel, contactRoleLabel } from "../../../shared/utils/propertyClassification.js";
import { getInitials } from "../../../shared/utils/initials.js";
import TYPOGRAPHY from "../../../shared/constants/typography.js";
import { fetchListingDetail, fetchSimilar } from "../api/listings.js";
import {
  VISIT_ACTION_STATUS,
  createBuyerVisit,
  fetchAllBuyerVisits,
  fetchBuyerVisit,
  toUiVisit,
  toVisitPayload,
  updateBuyerVisit,
} from "../../../shared/api/visits.js";
import {
  buyerVisitActions,
  buyerVisitButtons,
  buyerVisitFailureTitle,
  buyerVisitSuccess,
  shouldReloadAfterVisitError,
} from "../utils/buyerVisits.js";
import SafeImage from "../../../shared/components/SafeImage.js";
import PropertyGalleryModal from "./PropertyGalleryModal.js";
import ScheduleVisitModal from "./ScheduleVisitModal.js";
import { createEnquiry } from "../api/enquiries.js";
import { getRevealedContact, revealContact } from "../../../shared/api/contact.js";
import { ownerDialUrl, ownerWhatsAppUrl, contactRevealErrorCopy, ownerNameFor, visitErrorCopy } from "../utils/ownerContact.js";
import { isBuyerPlanRequired, BUYER_PLANS_ROUTE } from "../../../shared/api/buyerPlans.js";
import { isAgentAreaRequired } from "../../../shared/api/dealerAreaPlans.js";
import { promptAgentUpgrade } from "../../dealerArea/utils/dealerAreaUpgrade.js";
import { useNavigation } from "@react-navigation/native";
import { recordViewed } from "../api/viewed.js";
import { recordCallTap } from "../api/calls.js";
import ViewNumberButton from "./ViewNumberButton.js";
import PropertyLocationSection from "./PropertyLocationSection.js";
import { getAuthTokenSync } from "../../../shared/api/client.js";
import {
  buyerLeadClosedCopy,
  getVisitDisplay,
  isOpenVisitStatus,
  isVisitLeadClosedError,
} from "../../../shared/utils/visitStatus.js";

const { width: SCREEN_WIDTH } = Dimensions.get("window");
const REC_CARD_WIDTH = 220;

const POPULAR_LOCATION_OPTIONS = [
  { name: "Indiranagar, Bengaluru", address: "100 Feet Road, Indiranagar, Bengaluru, Karnataka" },
  { name: "Bandra West, Mumbai", address: "Pali Hill, Bandra West, Mumbai, Maharashtra" },
  { name: "Jubilee Hills, Hyderabad", address: "Road No. 36, Jubilee Hills, Hyderabad, Telangana" },
  { name: "Anna Nagar, Chennai", address: "2nd Avenue, Anna Nagar East, Chennai, Tamil Nadu" },
  { name: "Koregaon Park, Pune", address: "North Main Road, Koregaon Park, Pune, Maharashtra" },
  { name: "Kakkanad, Kochi", address: "Seaport Airport Road, Kakkanad, Ernakulam, Kerala" },
];

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "highlights", label: "Highlights" },
  { id: "details", label: "Property Details" },
  { id: "amenities", label: "Amenities" },
];

// Furnishing label from the listing's real value only; null when the
// listing has none (the buyer API does not send it today). No generic
// subtitle, tag or "included fixtures" list is invented for it.
const getFurnishingLabel = (val) => {
  const raw = (val || "").toString().trim().toLowerCase();
  if (!raw) return null;
  if (raw.includes("unfurnish")) return "Unfurnished";
  if (raw.includes("semi")) return "Semi-Furnished";
  if (raw.includes("full") || raw === "furnished") return "Fully Furnished";
  return val.toString().trim();
};

// Neutral label for a detail the owner has not provided.
const NOT_SPECIFIED = "Not specified";

// "Floor 3 of 8" / "Ground of 2" / "Floor 3" from the owner's floor fields.
const getFloorLabel = (floorOn, totalFloors) => {
  const raw = floorOn == null ? "" : String(floorOn).trim();
  if (!raw) return null;
  const floor = raw === "0" || /^g/i.test(raw) ? "Ground" : `Floor ${raw}`;
  return totalFloors ? `${floor} of ${totalFloors}` : floor === "Ground" ? "Ground floor" : floor;
};

function PropertyDetailModal({
  visible,
  property,
  onClose,
  onSelectProperty,
  isWishlisted,
  onToggleWishlist,
  detailLoading,
  // "agent": load the detail and similar properties from the agent's own,
  // area-restricted endpoints (agent browsing). Default: public buyer data.
  listingScope,
  // Optional: called when an action needs authentication (e.g. logged-out
  // enquiry). Callers wire this to the existing Login route; auth logic
  // itself is never changed here.
  onLoginRequired,
  // Optional: called after this sheet has recorded a view (e.g. so a
  // screen showing viewed history can refresh). The sheet is the ONLY
  // place that records views, so callers never post their own.
  onViewRecorded,
  // Owner preview: the owner sees their own listing in the buyer layout.
  // Buyer-only actions (save, enquire, visit, call, similar) are hidden,
  // no view is recorded, and the bottom bar offers Edit Property instead.
  ownerPreview = false,
  onEdit,
}) {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [activeTab, setActiveTab] = useState("overview");
  const [questionText, setQuestionText] = useState("");
  const [enquirySent, setEnquirySent] = useState(false);
  // Guards duplicate taps while an enquiry request is in flight.
  const [enquirySending, setEnquirySending] = useState(false);
  // Call popup: holds the revealed owner number until the buyer confirms.
  const [callSheet, setCallSheet] = useState(null);
  const [customAddress, setCustomAddress] = useState(null);
  const [isLocationModalOpen, setIsLocationModalOpen] = useState(false);
  const [customInputAddress, setCustomInputAddress] = useState("");
  const [isGalleryOpen, setIsGalleryOpen] = useState(false);
  const [scheduledVisit, setScheduledVisit] = useState(null);
  const [isScheduleVisitOpen, setIsScheduleVisitOpen] = useState(false);
  const visitSubmitting = useRef(false);
  // In-flight guard for actions on the existing visit (confirm/cancel/...).
  const visitActionInFlight = useRef(false);
  const [isEnquiryModalOpen, setIsEnquiryModalOpen] = useState(false);

  // While the keyboard is open the enquiry sheet sits above it, with the
  // message field and Send button both visible.
  const enquiryScrollRef = useRef(null);
  const [enquiryKeyboardOpen, setEnquiryKeyboardOpen] = useState(false);
  useEffect(() => {
    if (!isEnquiryModalOpen) return undefined;
    const ios = Platform.OS === "ios";
    const show = Keyboard.addListener(ios ? "keyboardWillShow" : "keyboardDidShow", () =>
      setEnquiryKeyboardOpen(true)
    );
    const hide = Keyboard.addListener(ios ? "keyboardWillHide" : "keyboardDidHide", () =>
      setEnquiryKeyboardOpen(false)
    );
    return () => {
      show.remove();
      hide.remove();
      setEnquiryKeyboardOpen(false);
    };
  }, [isEnquiryModalOpen]);
  const keepEnquiryMessageInView = () => {
    if (enquiryKeyboardOpen) enquiryScrollRef.current?.scrollToEnd({ animated: false });
  };
  const [enquiryTopic, setEnquiryTopic] = useState("Interested in buying");
  const [enquiryMessage, setEnquiryMessage] = useState(
    "Hello, I am interested in this property. Please share further details."
  );
  // Owner-entered details from the live listing detail (furnishing, facing,
  // floor). Cards opened from lists do not carry them.
  const [liveDetail, setLiveDetail] = useState(null);
  const [loadingLocation, setLoadingLocation] = useState(false);
  const furnishingLabel = getFurnishingLabel(liveDetail?.furnishing || property?.furnishing);
  const facingLabel = liveDetail?.facing || property?.facing || null;
  // The real owner of THIS listing: the live detail's public-safe
  // owner_name, else the card's, else the name from this listing's contact
  // reveal (same rule server-side; never a phone number, never the viewer).
  const ownerDisplayName =
    ownerNameFor(liveDetail, null) ||
    ownerNameFor(
      property,
      typeof property?.backendId === "number" ? getRevealedContact(property.backendId) : null
    ) ||
    "";
  const floorLabel =
    getFloorLabel(liveDetail?.floorOn, liveDetail?.totalFloors) || property?.floor || null;

  useEffect(() => {
    if (property) {
      setEnquirySent(false);
      setEnquiryTopic("Interested in buying");
      setEnquiryMessage(
        `Hello, I am interested in ${property.title}. Please share further details.`
      );
    }
    // Existing server visit for this listing (authenticated buyers only).
    // Guests and mock-sourced cards keep no local visit: nothing is
    // scheduled until the backend confirms it.
    setScheduledVisit(null);
    const backendId = property && property.backendId;
    if (ownerPreview || typeof backendId !== "number" || !getAuthTokenSync()) return;
    let cancelled = false;
    // Every page, so an open visit (PENDING / legacy REQUESTED / PROPOSED /
    // CONFIRMED) on this listing is never missed (D3: no second request).
    fetchAllBuyerVisits().then(
      (resp) => {
        if (cancelled) return;
        const match = (resp?.items || [])
          .map(toUiVisit)
          .find((v) => v.property_listing_id === backendId && isOpenVisitStatus(v.serverStatus));
        if (!cancelled) setScheduledVisit(match || null);
      },
      () => {
        if (!cancelled) setScheduledVisit(null);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [property]);

  // Viewed history: record that this real listing was opened (Home, Search,
  // Explore, Saved…) — once per opening, from this sheet only. Fire-and-
  // forget: recordViewed never throws, never blocks the sheet, and never
  // switches the account's role. The callback is read through a ref so a
  // new function identity on re-render never records again.
  const onViewRecordedRef = useRef(onViewRecorded);
  onViewRecordedRef.current = onViewRecorded;
  useEffect(() => {
    const backendId = property && property.backendId;
    if (ownerPreview || !visible || typeof backendId !== "number") return;
    recordViewed(backendId).then((recorded) => {
      if (recorded && onViewRecordedRef.current) onViewRecordedRef.current(recorded);
    });
  }, [visible, property && property.backendId]);

  // Live similar-properties state (Phase 4). Declared with the other hooks,
  // before any early return, to preserve hook order on every render.
  // Mock-sourced properties (no numeric backendId) skip fetching entirely.
  const [liveSimilar, setLiveSimilar] = useState(undefined);
  // Real gallery for backend-backed cards opened without one (e.g. from Home
  // cards, which carry only the cover). Prevents mixing sample Unsplash
  // photos into a real listing's gallery. Mock flows keep existing fallback.
  const [liveGallery, setLiveGallery] = useState(undefined);
  const [livePhotos, setLivePhotos] = useState(undefined);
  useEffect(() => {
    setLiveSimilar(undefined);
    setLiveGallery(undefined);
    setLivePhotos(undefined);
    // Some entry points (saved, recently viewed, notifications) carry only
    // the numeric listing `id`; use it so the detail (owner name, gallery)
    // still loads.
    const backendId =
      property && typeof property.backendId === "number"
        ? property.backendId
        : property && typeof property.id === "number"
        ? property.id
        : null;
    if (typeof backendId !== "number") return;
    let cancelled = false;
    const detailScope = ownerPreview ? "owner" : listingScope;
    if (ownerPreview) setLiveSimilar(null);
    else fetchSimilar(backendId, 5, { scope: listingScope }).then(
      (cards) => {
        if (!cancelled) setLiveSimilar(cards);
      },
      () => {
        if (!cancelled) setLiveSimilar(null);
      }
    );
    const needsGallery = !property.gallery || property.gallery.length === 0;
    setLiveDetail(null);
    setLoadingLocation(true);
    fetchListingDetail(backendId, { scope: detailScope }).then(
      (detail) => {
        if (cancelled) return;
        setLiveDetail(detail);
        setLoadingLocation(false);
        if (needsGallery) setLiveGallery(detail.gallery || []);
        if (Array.isArray(detail.photos)) setLivePhotos(detail.photos);
      },
      (e) => {
        if (cancelled) return;
        setLoadingLocation(false);
        if (isAgentAreaRequired(e)) {
          // A property outside the agent's areas never opens (backend 402).
          if (onClose) onClose();
          promptAgentUpgrade(navigation, e);
          return;
        }
        if (needsGallery) setLiveGallery(null);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [property && (property.backendId ?? property.id)]);

  const mainScrollViewRef = useRef(null);
  const sectionYMap = useRef({});
  const isProgrammaticScroll = useRef(false);
  const TAB_BAR_HEIGHT = 54;
  // Horizontal tab bar: keep the active tab in view (e.g. Amenities is
  // off-screen on narrow phones until the bar scrolls).
  const tabScrollRef = useRef(null);
  const tabXMap = useRef({});
  useEffect(() => {
    const x = tabXMap.current[activeTab];
    if (x !== undefined && tabScrollRef.current) {
      tabScrollRef.current.scrollTo({ x: Math.max(0, x - 16), animated: true });
    }
  }, [activeTab]);

  const scrollToSection = (tabId) => {
    setActiveTab(tabId);
    isProgrammaticScroll.current = true;
    const yPos = sectionYMap.current[tabId];
    if (yPos !== undefined && mainScrollViewRef.current) {
      mainScrollViewRef.current.scrollTo({
        y: Math.max(0, yPos - TAB_BAR_HEIGHT - 12),
        animated: true,
      });
    }
    setTimeout(() => {
      isProgrammaticScroll.current = false;
    }, 450);
  };

  const handleMainScroll = (e) => {
    if (isProgrammaticScroll.current) return;
    const scrollY = e.nativeEvent.contentOffset.y;
    const tabOrder = ["overview", "highlights", "details", "amenities", "location"];
    let detectedTab = "overview";
    for (const tabId of tabOrder) {
      const yPos = sectionYMap.current[tabId];
      if (yPos !== undefined && scrollY >= yPos - TAB_BAR_HEIGHT - 35) {
        detectedTab = tabId;
      }
    }
    if (detectedTab !== activeTab) {
      setActiveTab(detectedTab);
    }
  };

  if (!visible || !property) return null;

  const saved = isWishlisted ? isWishlisted(property.id) : false;
  const displayAddress = customAddress || property.address || property.location;

  // Honest specs: every value below comes from the listing itself. Missing
  // area, rating, rooms, readiness or amenities are left out (or shown as
  // "Not specified") — never filled with sample values.
  const sqftNum = parseInt(String(property.sqft || "").replace(/,/g, ""), 10) || null;
  const perSqft =
    property.rawPrice && sqftNum
      ? `₹${Math.round(property.rawPrice / sqftNum).toLocaleString("en-IN")}/sqft`
      : null;
  const statusText = property.constructionStatus || null;
  const hasRating = typeof property.rating === "number" && property.rating > 0;
  const hasBeds = property.beds > 0;
  const hasBaths = property.baths > 0;
  const hasArea = Boolean(property.sqft);

  // Only real stored photos are shown. A live detail fetch may supply the
  // gallery when the opening card carried only its cover; failures stay empty.
  const effectiveGallery =
    property.gallery && property.gallery.length > 0
      ? property.gallery
      : Array.isArray(liveGallery) && liveGallery.length > 0
        ? liveGallery
        : null;
  const displayImages =
    effectiveGallery && effectiveGallery.length > 0
      ? [...effectiveGallery]
      : [property.image].filter(Boolean);
  const morePhotosCount = Math.max(0, displayImages.length - 5);

  // Live similar results only; failures render an honest empty state.
  const similarProps = Array.isArray(liveSimilar) ? liveSimilar : [];

  const handleSendQuestion = () => {
    if (!questionText.trim()) {
      Alert.alert(
        "Please enter your question",
        "Type your query before sending.",
      );
      return;
    }
    // Questions persist as enquiries: server-confirmed only, never claimed
    // on failure. Guests log in first with resume (same continuation
    // contract as Send Enquiry).
    const backendId = property && property.backendId;
    const question = questionText.trim();
    if (typeof backendId !== "number" || !getAuthTokenSync()) {
      handleLoginRequired(
        "Log in to send your question for this property. It is only shared after a successful submission.",
        () => handleSendQuestion()
      );
      return;
    }
    createEnquiry(backendId, question).then(
      () => {
        setEnquirySent(true);
        Alert.alert(
          "Question Sent to Seller! 🚀",
          `Your question: "${question}" has been sent to the property seller. You will receive a response shortly.`,
          [{ text: "OK", onPress: () => setQuestionText("") }]
        );
      },
      (e) => {
        if (isAgentAreaRequired(e)) {
          // Agent outside its plan's areas: offer the AGENT upgrade (never buyer plans).
          if (onClose) onClose();
          promptAgentUpgrade(navigation, e);
          return;
        }
        if (e && e.status === 404) {
          Alert.alert(
            "No Longer Available",
            "This property is no longer available, so the question was not sent.",
            [{ text: "OK" }]
          );
          return;
        }
        if (e && (e.status === 401 || e.kind === "login")) {
          handleLoginRequired(
            "Your session has expired. Log in again to send your question for this property.",
            () => handleSendQuestion()
          );
          return;
        }
        if (e && (e.status === 403 || e.kind === "denied")) {
          // The request already tried to put the account in Buyer mode
          // (src/api/buyerMode.js) and the server still refused it, so the
          // question was NOT sent. Say so instead of implying a partial send.
          Alert.alert(
            "Question Not Sent",
            "Your account could not be switched to Buyer mode, so the question was not sent. Please switch to Buyer mode and try again.",
            [{ text: "OK" }]
          );
          return;
        }
        Alert.alert(
          "Couldn't send question",
          "Please check your connection and try again.",
          [{ text: "OK" }]
        );
      }
    );
  };

  const handleRequestSiteVisit = () => {
    if (scheduledVisit) {
      // D1/D3: an open visit is managed, never duplicated or rescheduled.
      // The choices are exactly the server's per-viewer flags.
      const label = getVisitDisplay(scheduledVisit, "buyer").label;
      const buttons = buyerVisitButtons(scheduledVisit).map((b) => ({
        text: b.label,
        style: b.tone === "danger" ? "destructive" : "default",
        onPress: () => applyScheduledVisitAction(b.action),
      }));
      Alert.alert(
        "Site Visit",
        `Your site visit for "${property.title}" on ${scheduledVisit.date} at ${scheduledVisit.time}: ${label}.`,
        buttons.length
          ? [...buttons, { text: "Not Now", style: "cancel" }]
          : [{ text: "OK", style: "cancel" }]
      );
      return;
    }
    const backendId = property && property.backendId;
    if (typeof backendId !== "number") {
      Alert.alert(
        "Site Visits Not Supported Yet",
        `Visits for "${property.title}" can't be booked yet. Please use Send Enquiry and the seller will contact you.`,
        [{ text: "OK" }]
      );
      return;
    }
    if (!getAuthTokenSync()) {
      handleLoginRequired(
        "Log in to schedule a site visit for this property. It is only booked after a successful submission.",
        () => handleRequestSiteVisit()
      );
      return;
    }
    setIsScheduleVisitOpen(true);
  };

  // Re-read the open visit after a refused/uncertain write: it may have
  // changed elsewhere, so its status and buttons follow the server again.
  const reloadScheduledVisit = (visitId) => {
    fetchBuyerVisit(visitId).then(
      (row) => {
        const ui = toUiVisit(row);
        setScheduledVisit(isOpenVisitStatus(ui.serverStatus) ? ui : null);
      },
      (err) => {
        if (err && err.status === 404) setScheduledVisit(null);
      }
    );
  };

  // One write path for actions on the open visit: only a server-offered
  // action is sent, with exactly its one status. Nothing is shown as done
  // before the server answers.
  const applyScheduledVisitAction = (action) => {
    const visit = scheduledVisit;
    const status = VISIT_ACTION_STATUS[action];
    if (!visit || typeof visit.id !== "number" || !status || !buyerVisitActions(visit)[action]) return;
    if (visitActionInFlight.current) return;
    visitActionInFlight.current = true;
    updateBuyerVisit(visit.id, { status }).then(
      (row) => {
        visitActionInFlight.current = false;
        const ui = toUiVisit(row);
        setScheduledVisit(isOpenVisitStatus(ui.serverStatus) ? ui : null);
        const done = buyerVisitSuccess(ui.serverStatus || status);
        Alert.alert(done.title, done.message);
      },
      (e) => {
        visitActionInFlight.current = false;
        if (e && (e.status === 401 || e.kind === "login")) {
          handleLoginRequired(
            "Your session has expired. Log in again to manage your visit.",
            () => applyScheduledVisitAction(action)
          );
          return;
        }
        if (isVisitLeadClosedError(e)) {
          const copy = buyerLeadClosedCopy("change");
          setScheduledVisit(null);
          Alert.alert(copy.title, copy.message);
          return;
        }
        reloadScheduledVisit(visit.id);
        Alert.alert(
          buyerVisitFailureTitle(action),
          shouldReloadAfterVisitError(e)
            ? "This visit has changed. It has been refreshed with its latest status."
            : "Please check your connection and try again."
        );
      }
    );
  };

  const handleConfirmVisit = (visitData) => {
    // Real backend scheduling only: guests log in first (resume re-opens
    // this same confirmation), then POST or PATCH /buyer/visits. Nothing is
    // shown as scheduled until the server confirms it — no local ids, no
    // invented agent details, no free-slot claims.
    const backendId = property && property.backendId;
    if (typeof backendId !== "number" || !getAuthTokenSync()) {
      setIsScheduleVisitOpen(false);
      handleLoginRequired(
        "Log in to schedule a site visit for this property. It is only booked after a successful submission.",
        () => {
          setIsScheduleVisitOpen(true);
        }
      );
      return;
    }
    let payload;
    try {
      payload = toVisitPayload({
        date: visitData.date || visitData.dateString,
        time: visitData.time,
        // Only what the buyer typed; an empty note is sent as no note.
        note: visitData.notes || "",
      });
    } catch (e) {
      Alert.alert("Invalid Date/Time", e?.message || "Please choose a future date and time.");
      return;
    }
    // D3: never a second request while a visit on this listing is open
    // (and no rescheduling: the sheet only ever creates a new visit).
    if (scheduledVisit) {
      setIsScheduleVisitOpen(false);
      return;
    }
    // One request at a time: repeated taps never send a second visit.
    if (visitSubmitting.current) return;
    visitSubmitting.current = true;
    const request = createBuyerVisit({
      listingId: backendId,
      scheduledAtISO: payload.scheduled_at,
      note: payload.note,
    });
    request.finally(() => {
      visitSubmitting.current = false;
    }).catch(() => {});
    request.then(
      (row) => {
        setIsScheduleVisitOpen(false);
        const ui = toUiVisit(row);
        setScheduledVisit(ui);
        // Copy follows the status the server returned (a new visit is
        // PENDING: awaiting the owner).
        const confirmed = row.status === "CONFIRMED";
        Alert.alert(
          confirmed ? "Site Visit Confirmed" : "Site Visit Requested",
          confirmed
            ? `Your site visit for "${property.title}" is confirmed for ${ui.date} at ${ui.time}. You can manage it under Activity > Visits.`
            : `Your visit request for "${property.title}" is recorded for ${ui.date} at ${ui.time}. The owner can confirm or reject it; track it under Activity > Visits.`,
          [{ text: "OK" }]
        );
      },
      (e) => {
        if (isAgentAreaRequired(e)) {
          // Agent outside its plan's areas: offer the AGENT upgrade (never buyer plans).
          if (onClose) onClose();
          promptAgentUpgrade(navigation, e);
          return;
        }
        if (e && e.status === 404) {
          setIsScheduleVisitOpen(false);
          setScheduledVisit(null);
          Alert.alert(
            "No Longer Available",
            "This property is no longer available for visits.",
            [{ text: "OK" }]
          );
          return;
        }
        if (e && (e.status === 401 || e.kind === "login")) {
          handleLoginRequired(
            "Your session has expired. Log in again to schedule this visit.",
            () => handleConfirmVisit(visitData)
          );
          return;
        }
        if (isVisitLeadClosedError(e)) {
          const copy = buyerLeadClosedCopy("request");
          setIsScheduleVisitOpen(false);
          setScheduledVisit(null);
          Alert.alert(copy.title, copy.message);
          return;
        }
        if (e && (e.status === 403 || e.kind === "denied")) {
          // The request already tried to put the account in Buyer mode
          // (src/api/buyerMode.js) and the server still refused it, so no
          // visit was booked.
          setIsScheduleVisitOpen(false);
          Alert.alert(
            "Visit Not Scheduled",
            "Your account could not be switched to Buyer mode, so the visit was not scheduled. Please switch to Buyer mode and try again.",
            [{ text: "OK" }]
          );
          return;
        }
        // The server's real reason (own listing, a visit already open, an
        // invalid time, ...); "check your connection" only for a genuine
        // network failure.
        const copy = visitErrorCopy(e);
        setIsScheduleVisitOpen(false);
        if (copy.kind === "duplicate") {
          // Show the visit that is already open on this property.
          fetchAllBuyerVisits().then(
            (resp) => {
              const open = (resp?.items || [])
                .map(toUiVisit)
                .find((v) => v.property_listing_id === backendId && isOpenVisitStatus(v.serverStatus));
              if (open) setScheduledVisit(open);
            },
            () => {}
          );
        }
        Alert.alert(copy.title, copy.message, [{ text: "OK" }]);
      }
    );
  };

  const handleLoginRequired = (contextMessage, resume) => {
    Alert.alert("Log In Required", contextMessage, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Log In",
        onPress: () => {
          if (onLoginRequired) onLoginRequired(resume);
        },
      },
    ]);
  };

  // Secure call flow: guests see the owner name but never the number. A tap
  // sends guests to login (resuming here afterwards); after login the number
  // is fetched through the authorized reveal endpoint and handed to the
  // device dialler. The dialler opens only on user tap with a server-issued
  // number — never automatically, never from mock data.
  // "Call now" in the call popup. "Call button tapped" (CONTRACT §B) is
  // recorded right before the dialler opens, best effort — it never blocks
  // or fails the call.
  const dialOwner = (backendId, phone, ownListing) => {
    const url = ownerDialUrl(phone);
    if (!url) {
      Alert.alert("Contact Number Unavailable", "This owner's number can't be dialled.");
      return;
    }
    // Fire-and-forget (initiated, never "answered"); not on your own listing.
    if (!ownListing) recordCallTap(backendId);
    Linking.openURL(url).catch(() => {
      Alert.alert("Call Unavailable", "Could not place this call.");
    });
  };

  // WhatsApp the owner: same login + authorized reveal as calling, then
  // opens WhatsApp with a short message about this property.
  const handleWhatsAppOwner = () => handleCallOwner("whatsapp");

  const handleCallOwner = (via = "call") => {
    const backendId = property && property.backendId;
    if (typeof backendId !== "number" || !getAuthTokenSync()) {
      handleLoginRequired(
        via === "whatsapp"
          ? "Log in to WhatsApp the owner of this property. The number is only shared after a successful login."
          : "Log in to call the owner of this property. The number is only shared after a successful login.",
        () => handleCallOwner(via)
      );
      return;
    }
    // A number already revealed for this listing this session is reused
    // (no second reveal request); otherwise the authorized reveal runs.
    const cached = getRevealedContact(backendId);
    (cached ? Promise.resolve(cached) : revealContact(backendId)).then(
      (contact) => {
        const phone = contact && contact.phone;
        if (!phone) {
          Alert.alert(
            "Contact Number Unavailable",
            "The owner's contact number is not available for this property."
          );
          return;
        }
        if (via === "whatsapp") {
          const title = property?.title ? ` "${property.title}"` : "";
          Linking.openURL(
            ownerWhatsAppUrl(phone, `Hi, I'm interested in your property${title} on RESTAMP.`)
          ).catch(() => {
            Alert.alert("WhatsApp Not Available", "Could not open WhatsApp for this contact.");
          });
          return;
        }
        // Show the call popup; the dialler opens only on "Call now".
        setCallSheet({ phone, backendId, ownListing: contact.ownListing });
      },
      (e) => {
        // The reveal failure's real reason, shared with the card sheet's
        // note (404 -> not offered, 5xx -> our side, offline -> connection).
        const copy = contactRevealErrorCopy(e);
        if (isAgentAreaRequired(e)) {
          // Agent outside its plan's areas: offer the AGENT upgrade (never buyer plans).
          if (onClose) onClose();
          promptAgentUpgrade(navigation, e);
          return;
        }
        if (isBuyerPlanRequired(e)) {
          // Free leads used up: close the sheet and open the buyer plans.
          if (onClose) onClose();
          navigation.navigate(BUYER_PLANS_ROUTE, { reason: "quota" });
          return;
        }
        if (e && e.status === 404) {
          Alert.alert(copy.title, copy.message);
          return;
        }
        if (e && (e.status === 401 || e.kind === "login")) {
          handleLoginRequired(
            "Your session has expired. Log in again to call the owner.",
            () => handleCallOwner()
          );
          return;
        }
        if (e && (e.status === 403 || e.kind === "denied")) {
          Alert.alert(
            "Buyer Mode Required",
            "Your account is currently in Owner mode. Switch back to Buyer mode to call the owner.",
            [{ text: "OK" }]
          );
          return;
        }
        Alert.alert(copy.title, copy.message);
      }
    );
  };

  const handleOpenEnquiryModal = () => {
    if (enquirySent) {
      Alert.alert(
        "Enquiry Already Sent ✓",
        `You have already submitted an enquiry for "${property.title}". The seller will contact you shortly.\n\nWould you like to send another message?`,
        [
          { text: "No", style: "cancel" },
          { text: "Send Message", onPress: () => setIsEnquiryModalOpen(true) },
        ]
      );
      return;
    }
    setIsEnquiryModalOpen(true);
  };

  const handleSubmitEnquiry = () => {
    if (enquirySending) return;
    const msgToSend = enquiryMessage.trim() || `I am interested in ${property.title}.`;
    const backendId = property && property.backendId;

    if (typeof backendId !== "number") {
      Alert.alert(
        "Enquiries Not Supported Yet",
        "This listing has no live backend record, so an enquiry cannot be sent.",
        [{ text: "OK" }]
      );
      return;
    }
    if (!getAuthTokenSync()) {
      handleLoginRequired(
        "Log in to send an enquiry for this property. It is only sent after a successful submission.",
        () => handleSubmitEnquiry()
      );
      return;
    }

    setEnquirySending(true);
    createEnquiry(backendId, msgToSend)
      .then(() => {
        setEnquirySent(true);
        setIsEnquiryModalOpen(false);
        Alert.alert(
          "Enquiry Sent Successfully! 🚀",
          `Your enquiry for "${property.title}" (${property.price}) has been sent to the property seller. They will contact you shortly.`,
          [{ text: "Done" }]
        );
      })
      .catch((e) => {
        if (isAgentAreaRequired(e)) {
          // Agent outside its plan's areas: offer the AGENT upgrade (never buyer plans).
          if (onClose) onClose();
          promptAgentUpgrade(navigation, e);
          return;
        }
        if (e && e.status === 404) {
          Alert.alert("No Longer Available", "This property is no longer active.");
          return;
        }
        if (e && (e.status === 401 || e.kind === "login")) {
          // Expired/invalid session despite a cached token: re-login, then
          // resume this exact enquiry (same login-continuation contract as
          // the logged-out path).
          handleLoginRequired(
            "Your session has expired. Log in again to send the enquiry for this property.",
            () => handleSubmitEnquiry()
          );
          return;
        }
        if (e && (e.status === 403 || e.kind === "denied")) {
          // Authenticated but the server still refused the buyer action. The
          // request already asked the backend to switch the account into
          // Buyer mode (src/api/buyerMode.js) and it did not take effect, so
          // the enquiry was NOT sent. Report that honestly.
          Alert.alert(
            "Enquiry Not Sent",
            "Your account could not be switched to Buyer mode, so the enquiry was not sent. Please switch to Buyer mode and try again.",
            [{ text: "OK" }]
          );
          return;
        }
        Alert.alert(
          "Couldn't send enquiry",
          "Please check your connection and try again.",
          [{ text: "OK" }]
        );
      })
      .finally(() => {
        setEnquirySending(false);
      });
  };

  const quickQuestions = [
    "Is the price negotiable?",
    "Are home loans approved?",
    "Can I schedule a visit today?",
    "What is the maintenance fee?",
  ];

  const topSafePadding = Math.max(
    insets.top,
    Platform.OS === "android" ? (StatusBar.currentHeight || 28) : 44
  );

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}
      statusBarTranslucent={true}
    >
      <View style={[styles.modalRootContainer, { paddingTop: topSafePadding }]}>
        {/* ================= SCROLLABLE CONTENT ================= */}
        <ScrollView
          ref={mainScrollViewRef}
          stickyHeaderIndices={[1]}
          showsVerticalScrollIndicator={false}
          onScroll={handleMainScroll}
          scrollEventThrottle={16}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: 100 + Math.max(insets.bottom, 0) },
          ]}
        >
          {/* CHILD 0: HERO GALLERY & MAIN INFO */}
          <View style={{ backgroundColor: "#FFFFFF" }}>
            {/* HERO CONTAINER WITH FLOATING CIRCLE BUTTONS & THUMBNAIL CARD STRIP */}
            <View style={styles.heroContainer}>
              <TouchableOpacity
                activeOpacity={0.96}
                onPress={() => setIsGalleryOpen(true)}
                style={styles.heroImageTouchable}
              >
                <SafeImage
                  source={{ uri: displayImages[activeImageIndex] || property.image }}
                  style={styles.heroImage}
                  resizeMode="cover"
                />
              </TouchableOpacity>

              {/* Floating Top Header Bar */}
              <View
                style={[
                  styles.floatingHeaderBar,
                  { top: 14 },
                ]}
              >
                {/* Top-Left Back Button */}
                <TouchableOpacity
                  style={styles.floatingCircleBtn}
                  onPress={onClose}
                  activeOpacity={0.85}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                >
                  <ArrowLeft size={20} color="#0F172A" strokeWidth={2.4} />
                </TouchableOpacity>

                {/* Top-Right Action Buttons: Share & Favorite */}
                <View style={styles.floatingRightActions}>
                  <TouchableOpacity
                    style={styles.floatingCircleBtn}
                    onPress={async () => {
                      try {
                        await Share.share({
                          message: `Check out ${property.title} in ${property.location} on RESTAMP for ${property.price}!`,
                        });
                      } catch (e) {}
                    }}
                    activeOpacity={0.85}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  >
                    <Share2 size={19} color="#0F172A" strokeWidth={2.2} />
                  </TouchableOpacity>

                  {!ownerPreview && (
                  <TouchableOpacity
                    style={styles.floatingCircleBtn}
                    onPress={() => onToggleWishlist && onToggleWishlist(property)}
                    activeOpacity={0.85}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  >
                    <Heart
                      size={20}
                      color={saved ? "#DC2626" : "#0F172A"}
                      fill={saved ? "#DC2626" : "transparent"}
                      strokeWidth={2.2}
                    />
                  </TouchableOpacity>
                  )}
                </View>
              </View>

              {/* Live-detail loading overlay */}
              {detailLoading && (
                <View style={styles.heroLoadingOverlay}>
                  <ActivityIndicator size="small" color="#FFFFFF" />
                </View>
              )}

              {/* Floating bottom thumbnails (only when real photos exist) */}
              {displayImages.length > 1 ? (
              <View style={styles.floatingThumbCard}>
                {displayImages.slice(0, 5).map((imgUri, idx) => (
                  <TouchableOpacity
                    key={idx}
                    activeOpacity={0.85}
                    onPress={() => setActiveImageIndex(idx)}
                    style={[
                      styles.thumbCardSlot,
                      activeImageIndex === idx && styles.thumbCardSlotActive,
                    ]}
                  >
                    <SafeImage
                      source={{ uri: imgUri }}
                      style={styles.thumbCardImg}
                      resizeMode="cover"
                    />
                  </TouchableOpacity>
                ))}

                {/* Final slot opens the full gallery — only when more photos exist
                    beyond the ones shown (otherwise it just repeated photo 1). */}
                {morePhotosCount > 0 ? (
                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={() => setIsGalleryOpen(true)}
                  style={styles.thumbCardSlot}
                >
                  <SafeImage
                    source={{ uri: displayImages[5] || displayImages[0] }}
                    style={styles.thumbCardImg}
                    resizeMode="cover"
                  />
                  <View style={styles.thumbOverlay}>
                    <Text style={styles.thumbOverlayText}>+{morePhotosCount}</Text>
                  </View>
                </TouchableOpacity>
                ) : null}
              </View>
              ) : null}
            </View>

            {/* 2. MAIN INFO CARD (Matching Image 2 + Adapted Details from Image 1) */}
            <View style={styles.mainInfoCard}>
              <PostedAsBadge postedAs={property.postedAs} style={{ marginBottom: 8 }} />
              {/* Line 1: Title on Left, Rating on Right */}
              <View style={styles.titleRatingRow}>
                <Text style={styles.propertyTitleText} numberOfLines={2}>
                  {property.title}
                </Text>
                {hasRating ? (
                  <View style={styles.ratingBadge}>
                    <Star
                      size={14}
                      color={COLORS.star}
                      fill={COLORS.star}
                      style={{ marginRight: 4 }}
                    />
                    <Text style={styles.ratingText}>{property.rating}</Text>
                  </View>
                ) : null}
              </View>

              {/* Line 2: Price (e.g. $4.688/month or ₹1.45 Cr • ₹7,838 /sqft) */}
              <View style={styles.priceRow}>
                <Text style={styles.priceTag}>{property.price}</Text>
                {property.pricePeriod || perSqft ? (
                  <Text style={styles.priceSubtext}>
                    {property.pricePeriod ? property.pricePeriod : ` • ${perSqft}`}
                  </Text>
                ) : null}
              </View>

              {/* Line 3: Specs Row (5 beds   2 baths   3,457 sq ft - as in Image 2) */}
              {hasBeds || hasBaths || hasArea ? (
                <View style={styles.specsRow}>
                  {hasBeds ? (
                    <Text style={styles.specItem}>
                      <Text style={styles.specBold}>{property.beds} </Text>
                      <Text style={styles.specLabel}>beds</Text>
                    </Text>
                  ) : null}
                  {hasBaths ? (
                    <Text style={styles.specItem}>
                      <Text style={styles.specBold}>{property.baths} </Text>
                      <Text style={styles.specLabel}>baths</Text>
                    </Text>
                  ) : null}
                  {hasArea ? (
                    <Text style={styles.specItem}>
                      <Text style={styles.specBold}>{property.sqft} </Text>
                      <Text style={styles.specLabel}>sq ft</Text>
                    </Text>
                  ) : null}
                </View>
              ) : null}

              {/* Line 4: Locality Address & Status Badge (read-only; only owners edit location, via Edit Property) */}
              <View style={styles.locationStatusRow}>
                <View style={styles.locationBoxInteractive}>
                  <MapPin
                    size={14}
                    color={COLORS.primary}
                    style={{ marginRight: 4 }}
                  />
                  <Text style={styles.locationText} numberOfLines={1}>
                    {displayAddress}
                  </Text>
                </View>
                {statusText ? (
                  <View style={styles.statusPill}>
                    <Text style={styles.statusPillText}>{statusText}</Text>
                  </View>
                ) : null}
              </View>

              <MediatorDisclosureBanner postedAs={property.postedAs} style={{ marginTop: 10 }} />

              {/* Line 5: Feature tags — none: listings carry no amenity data
                  yet, and sample chips would misdescribe the property. */}
            </View>
          </View>

          {/* CHILD 1: STICKY SECTION NAVIGATION TAB BAR */}
          <View style={styles.tabBarContainer}>
            <ScrollView
              ref={tabScrollRef}
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.tabBarScroll}
            >
              {TABS.map((tab) => {
                const isActive = activeTab === tab.id;
                return (
                  <TouchableOpacity
                    key={tab.id}
                    activeOpacity={0.8}
                    onPress={() => scrollToSection(tab.id)}
                    onLayout={(e) => {
                      tabXMap.current[tab.id] = e.nativeEvent.layout.x;
                    }}
                    style={styles.tabItem}
                  >
                    <Text
                      style={[
                        styles.tabLabelText,
                        isActive && styles.tabLabelTextActive,
                      ]}
                    >
                      {tab.label}
                    </Text>
                    {isActive && <View style={styles.activeTabIndicator} />}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>

          {/* 4. OVERVIEW & DESCRIPTION */}
          <View
            style={styles.sectionContainer}
            onLayout={(e) => {
              sectionYMap.current["overview"] = e.nativeEvent.layout.y;
            }}
          >
            <Text style={styles.subSectionTitle}>Overview</Text>
            <Text style={styles.descriptionText}>
              {property.description || "The owner hasn't added a description yet."}
            </Text>
          </View>

          {/* 5. HIGHLIGHTS SECTION */}
          <View
            style={styles.sectionContainer}
            onLayout={(e) => {
              sectionYMap.current["highlights"] = e.nativeEvent.layout.y;
            }}
          >
            <Text style={styles.subSectionTitle}>Highlights</Text>
            <Text style={styles.descriptionText}>
              No highlights have been added for this property yet.
            </Text>
          </View>

          {/* 6. PROPERTY DETAILS GRID */}
          <View
            style={styles.sectionContainer}
            onLayout={(e) => {
              sectionYMap.current["details"] = e.nativeEvent.layout.y;
            }}
          >
            <Text style={styles.subSectionTitle}>Property Details</Text>
            <View style={styles.detailsGrid}>
              <View style={styles.detailGridCell}>
                <View style={styles.detailValueRow}>
                  <Home size={18} color="#0F172A" strokeWidth={1.8} style={{ marginRight: 6 }} />
                  <Text style={styles.detailValueText} numberOfLines={1}>
                    {property.type || NOT_SPECIFIED}
                  </Text>
                </View>
                <Text style={styles.detailLabelText} numberOfLines={1}>
                  Property Type
                </Text>
              </View>

              <View style={styles.detailGridCell}>
                <View style={styles.detailValueRow}>
                  <Tag size={18} color="#0F172A" strokeWidth={1.8} style={{ marginRight: 6 }} />
                  <Text style={styles.detailValueText} numberOfLines={1}>
                    {property.badge || "Verified"}
                  </Text>
                </View>
                <Text style={styles.detailLabelText} numberOfLines={1}>
                  Listing Status
                </Text>
              </View>

              <View style={styles.detailGridCell}>
                <View style={styles.detailValueRow}>
                  <Maximize2 size={18} color="#0F172A" strokeWidth={1.8} style={{ marginRight: 6 }} />
                  <Text style={styles.detailValueText} numberOfLines={1}>
                    {property.sqft ? `${property.sqft} sqft` : NOT_SPECIFIED}
                  </Text>
                </View>
                <Text style={styles.detailLabelText} numberOfLines={1}>
                  Area
                </Text>
              </View>

              <View style={styles.detailGridCell}>
                <View style={styles.detailValueRow}>
                  <Armchair size={18} color="#0F172A" strokeWidth={1.8} style={{ marginRight: 6 }} />
                  <Text style={styles.detailValueText} numberOfLines={1}>
                    {furnishingLabel || NOT_SPECIFIED}
                  </Text>
                </View>
                <Text style={styles.detailLabelText} numberOfLines={1}>
                  Furnishing
                </Text>
              </View>

              <View style={styles.detailGridCell}>
                <View style={styles.detailValueRow}>
                  <Compass size={18} color="#0F172A" strokeWidth={1.8} style={{ marginRight: 6 }} />
                  <Text style={styles.detailValueText} numberOfLines={1}>
                    {facingLabel || NOT_SPECIFIED}
                  </Text>
                </View>
                <Text style={styles.detailLabelText} numberOfLines={1}>
                  Facing Direction
                </Text>
              </View>

              <View style={styles.detailGridCell}>
                <View style={styles.detailValueRow}>
                  <Layers size={18} color="#0F172A" strokeWidth={1.8} style={{ marginRight: 6 }} />
                  <Text style={styles.detailValueText} numberOfLines={1}>
                    {floorLabel || NOT_SPECIFIED}
                  </Text>
                </View>
                <Text style={styles.detailLabelText} numberOfLines={1}>
                  Floor Level
                </Text>
              </View>

              {liveDetail?.reraLabel ? (
                <View style={styles.detailGridCell}>
                  <View style={styles.detailValueRow}>
                    <ShieldCheck size={18} color="#0F172A" strokeWidth={1.8} style={{ marginRight: 6 }} />
                    <Text style={styles.detailValueText} numberOfLines={1}>
                      {liveDetail.reraLabel}
                    </Text>
                  </View>
                  <Text style={styles.detailLabelText} numberOfLines={1}>
                    RERA Registration
                  </Text>
                </View>
              ) : null}
            </View>
          </View>

          {/* 7. AMENITIES */}
          <View
            style={styles.sectionContainer}
            onLayout={(e) => {
              sectionYMap.current["amenities"] = e.nativeEvent.layout.y;
            }}
          >
            <Text style={styles.subSectionTitle}>Amenities</Text>
            <Text style={styles.descriptionText}>
              No amenities have been listed for this property yet.
            </Text>
          </View>

          {/* 7b. LOCATION — exact pin only when the backend sent one (signed-in
              buyer / dealer inside plan area); guests get the public address
              and a login prompt, never coordinates. */}
          <View style={styles.sectionContainer}>
            <PropertyLocationSection
              location={liveDetail ? liveDetail.exactLocation : null}
              address={displayAddress}
              isGuest={!getAuthTokenSync()}
              loading={loadingLocation}
              onLoginPress={() =>
                handleLoginRequired(
                  "Log in to view the exact location of this property on the map.",
                  () => {
                    const id = property && property.backendId;
                    if (typeof id !== "number") return;
                    fetchListingDetail(id, { scope: ownerPreview ? "owner" : listingScope }).then(
                      (detail) => setLiveDetail(detail),
                      () => {}
                    );
                  }
                )
              }
            />
          </View>

          {/* 8. FURNISHING STATUS — only the listing's real value. */}
          {furnishingLabel ? (
            <View style={styles.sectionContainer}>
              <Text style={styles.subSectionTitle}>Furnishing</Text>
              <View style={styles.furnishingCard}>
                <View style={styles.furnishingHeader}>
                  <View style={styles.furnishingIconWrapper}>
                    <Armchair size={22} color={COLORS.primary} strokeWidth={2} />
                  </View>
                  <View style={styles.furnishingHeaderContent}>
                    <Text style={styles.furnishingTitle}>{furnishingLabel}</Text>
                  </View>
                </View>
              </View>
            </View>
          ) : null}

          {/* 9. LISTED BY / PROPERTY OWNER (honest: no invented identity;
              the genuine contact number is only available through the
              authorized reveal on Search) */}
          <View style={styles.sectionContainer}>
            <Text style={styles.subSectionTitle}>Listed By</Text>
            <View style={styles.ownerCard}>
              <View style={styles.ownerTopRow}>
                {property.agent?.avatar ? (
                  <Image
                    source={{ uri: property.agent.avatar }}
                    style={styles.ownerAvatar}
                  />
                ) : getInitials(ownerDisplayName) ? (
                  <View style={[styles.ownerAvatar, styles.ownerInitialAvatar]}>
                    <Text style={styles.ownerInitialText}>
                      {getInitials(ownerDisplayName)}
                    </Text>
                  </View>
                ) : (
                  <View style={[styles.ownerAvatar, styles.ownerIconAvatar]}>
                    <Users size={20} color="#64748B" />
                  </View>
                )}
                <View style={{ flex: 1, marginLeft: 12 }}>
                  <Text style={styles.ownerName} numberOfLines={1}>
                    {ownerDisplayName ||
                      (contactRoleLabel(property.postedAs) === "Mediator"
                        ? "Property Mediator"
                        : "Property Owner")}
                  </Text>
                  <View style={styles.ownerRolePill}>
                    <Text style={styles.ownerRole} numberOfLines={1}>
                      {property.agent?.agency || contactRoleLabel(property.postedAs)}
                    </Text>
                  </View>
                </View>
              </View>
              <View style={styles.ownerActionsRow}>
                <ViewNumberButton
                  property={property}
                  navigation={navigation}
                  onLoginRequired={(resume) => onLoginRequired && onLoginRequired(resume)}
                  style={styles.ownerViewNumber}
                />
                <TouchableOpacity
                  style={styles.ownerWhatsAppBtn}
                  onPress={handleWhatsAppOwner}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                  accessibilityLabel="WhatsApp owner"
                >
                  <WhatsAppIcon size={18} color="#FFFFFF" />
                  <Text style={styles.ownerWhatsAppText}>WhatsApp</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>

          <View style={styles.sectionDividerLine} />

          {/* 10. GOT QUESTIONS ABOUT THIS PROPERTY (buyers only) */}
          {!ownerPreview && (
          <View style={styles.sectionContainer}>
            <Text style={styles.sectionHeading}>
              Got questions about this property
            </Text>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.quickQuestionsScroll}
            >
              {quickQuestions.map((q, idx) => (
                <TouchableOpacity
                  key={idx}
                  style={styles.quickQuestionChip}
                  onPress={() => setQuestionText(q)}
                >
                  <Text style={styles.quickQuestionText}>{q}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            <View style={styles.questionInputBox}>
              <TextInput
                style={styles.questionTextInput}
                placeholder="Type your question here..."
                placeholderTextColor="#94A3B8"
                value={questionText}
                onChangeText={setQuestionText}
                underlineColorAndroid="transparent"
              />
              <TouchableOpacity
                style={styles.questionSendBtn}
                onPress={handleSendQuestion}
              >
                <Send size={18} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
          </View>
          )}

          <View style={styles.sectionDividerLine} />

          {/* 11. SIMILAR PROPERTIES (live API result, mock fallback otherwise;
              hidden when the loaded live result is empty) */}
          {!ownerPreview && similarProps.length > 0 && (
          <View style={styles.sectionContainer}>
            <Text style={styles.sectionHeading}>Similar Properties</Text>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.similarPropsScroll}
            >
              {similarProps.map((simProp) => {
                const isSimSaved = isWishlisted
                  ? isWishlisted(simProp.id)
                  : false;
                return (
                  <TouchableOpacity
                    key={simProp.id}
                    style={styles.recommendedCard}
                    activeOpacity={0.88}
                    onPress={() => {
                      if (onSelectProperty) {
                        onSelectProperty(simProp);
                      }
                    }}
                  >
                    <View style={styles.recommendedImageContainer}>
                      <SafeImage
                        source={{ uri: simProp.image }}
                        style={styles.recommendedImage}
                      />
                      <View style={styles.verifiedGreenBadge}>
                        <CheckCircle2 size={11} color="#FFFFFF" style={{ marginRight: 3 }} />
                        <Text style={styles.verifiedGreenBadgeText}>
                          Verified
                        </Text>
                      </View>
                      <TouchableOpacity
                        style={styles.simHeartBtn}
                        activeOpacity={0.8}
                        onPress={(e) => {
                          e.stopPropagation();
                          if (onToggleWishlist) onToggleWishlist(simProp);
                        }}
                      >
                        <Heart
                          size={18}
                          color={isSimSaved ? "#DC2626" : "#FFFFFF"}
                          fill={isSimSaved ? "#DC2626" : "rgba(0,0,0,0.3)"}
                        />
                      </TouchableOpacity>
                    </View>

                    <View style={styles.recommendedCardBody}>
                      <Text style={styles.recommendedTitle} numberOfLines={2}>
                        {simProp.title}
                      </Text>
                      <Text
                        style={styles.recommendedSubtitle}
                        numberOfLines={2}
                      >
                        <Text style={styles.recommendedPrice}>
                          {simProp.price}
                          {simProp.pricePeriod}
                        </Text>{" "}
                        • {simProp.location}. {simProp.description}
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
          )}
        </ScrollView>

        {/* ================= FIXED BOTTOM ACTION STRIP ================= */}
        <View
          style={[
            styles.bottomBar,
            !ownerPreview && styles.bottomBarPill,
            { bottom: Math.max(insets.bottom, 12) },
          ]}
        >
          {ownerPreview ? (
            <TouchableOpacity
              style={[styles.sendEnquiryBtn, styles.ownerEditBtn]}
              activeOpacity={0.85}
              onPress={() => onEdit && onEdit(property)}
              accessibilityLabel="Edit property"
            >
              <Edit size={16} color="#FFFFFF" style={{ marginRight: 6 }} />
              <Text style={styles.sendEnquiryBtnText}>Edit Property</Text>
            </TouchableOpacity>
          ) : (
            <>
              <TouchableOpacity
                style={[
                  styles.siteVisitBtn,
                  scheduledVisit && styles.siteVisitBtnActive,
                ]}
                activeOpacity={0.85}
                onPress={handleRequestSiteVisit}
              >
                {scheduledVisit ? (
                  <CheckCircle2
                    size={17}
                    color="#16A34A"
                    style={{ marginRight: 5 }}
                  />
                ) : (
                  <Calendar
                    size={16}
                    color={COLORS.primary}
                    style={{ marginRight: 5 }}
                  />
                )}
                <Text
                  style={[
                    styles.siteVisitBtnText,
                    scheduledVisit && styles.siteVisitBtnTextActive,
                  ]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                >
                  {scheduledVisit ? `Visit: ${scheduledVisit.date}` : "Site Visit"}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.sendEnquiryBtn,
                  enquirySent && styles.sendEnquiryBtnActive,
                  enquirySending && { opacity: 0.6 },
                ]}
                activeOpacity={0.85}
                onPress={handleOpenEnquiryModal}
                disabled={enquirySending}
              >
                {enquirySent ? (
                  <CheckCircle2
                    size={16}
                    color="#FFFFFF"
                    style={{ marginRight: 5 }}
                  />
                ) : (
                  <MessageSquare
                    size={16}
                    color="#FFFFFF"
                    style={{ marginRight: 5 }}
                  />
                )}
                <Text
                  style={styles.sendEnquiryBtnText}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                >
                  {enquirySending
                    ? "Sending…"
                    : enquirySent
                      ? "Enquired ✓"
                      : "Enquire"}
                </Text>
              </TouchableOpacity>

              {/* Call owner (reveals the number, then dials) */}
              <TouchableOpacity
                style={styles.bottomCallBtn}
                activeOpacity={0.85}
                onPress={() => handleCallOwner()}
                accessibilityLabel="Call owner"
              >
                <Phone size={20} color="#FFFFFF" fill="#FFFFFF" />
              </TouchableOpacity>
            </>
          )}
        </View>

        {/* ================= CALL OWNER POPUP ================= */}
        <Modal
          visible={!!callSheet}
          transparent
          animationType="fade"
          onRequestClose={() => setCallSheet(null)}
        >
          <TouchableOpacity
            style={styles.callPopupOverlay}
            activeOpacity={1}
            onPress={() => setCallSheet(null)}
          >
            <TouchableOpacity
              style={styles.callPopupCard}
              activeOpacity={1}
              onPress={(e) => e.stopPropagation()}
            >
              <View style={[styles.ownerAvatar, styles.ownerInitialAvatar, styles.callPopupAvatar]}>
                {getInitials(ownerDisplayName) ? (
                  <Text style={styles.ownerInitialText}>
                    {getInitials(ownerDisplayName)}
                  </Text>
                ) : (
                  <Users size={22} color="#FFFFFF" />
                )}
              </View>
              <Text style={styles.callPopupName} numberOfLines={1}>
                {ownerDisplayName ||
                  (contactRoleLabel(property.postedAs) === "Mediator"
                    ? "Property Mediator"
                    : "Property Owner")}
              </Text>
              <Text style={styles.callPopupLabel}>{contactRoleLabel(property.postedAs)}</Text>
              <Text style={styles.callPopupPhone}>{callSheet?.phone}</Text>

              <TouchableOpacity
                style={styles.callPopupCallBtn}
                activeOpacity={0.85}
                onPress={() => {
                  const sheet = callSheet;
                  setCallSheet(null);
                  if (sheet) dialOwner(sheet.backendId, sheet.phone, sheet.ownListing);
                }}
              >
                <Phone size={18} color="#FFFFFF" style={{ marginRight: 8 }} />
                <Text style={styles.callPopupCallText}>Call now</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.callPopupCancelBtn}
                activeOpacity={0.7}
                onPress={() => setCallSheet(null)}
              >
                <Text style={styles.callPopupCancelText}>Cancel</Text>
              </TouchableOpacity>
            </TouchableOpacity>
          </TouchableOpacity>
        </Modal>

        {/* ================= MANUAL LOCATION PICKER MODAL ================= */}
        <Modal
          visible={isLocationModalOpen}
          transparent
          animationType="slide"
          onRequestClose={() => setIsLocationModalOpen(false)}
        >
          <TouchableOpacity
            style={styles.locationModalOverlay}
            activeOpacity={1}
            onPress={() => setIsLocationModalOpen(false)}
          >
            <TouchableOpacity
              style={styles.locationPickerCard}
              activeOpacity={1}
              onPress={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <View style={styles.locationPickerHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.locationPickerTitle}>
                    Change Property Location
                  </Text>
                  <Text style={styles.locationPickerSubtitle}>
                    Choose a locality or type any custom street address
                  </Text>
                </View>
                <TouchableOpacity
                  style={styles.locationPickerCloseBtn}
                  onPress={() => setIsLocationModalOpen(false)}
                >
                  <X size={18} color="#64748B" />
                </TouchableOpacity>
              </View>

              {/* Custom Input */}
              <View style={styles.customAddressInputRow}>
                <TextInput
                  style={styles.customAddressInput}
                  placeholder="Type custom street / address..."
                  placeholderTextColor="#94A3B8"
                  value={customInputAddress}
                  onChangeText={setCustomInputAddress}
                  underlineColorAndroid="transparent"
                />
                <TouchableOpacity
                  style={[
                    styles.saveCustomAddressBtn,
                    !customInputAddress.trim() && { opacity: 0.5 },
                  ]}
                  disabled={!customInputAddress.trim()}
                  onPress={() => {
                    if (customInputAddress.trim()) {
                      setCustomAddress(customInputAddress.trim());
                      setIsLocationModalOpen(false);
                      setCustomInputAddress("");
                    }
                  }}
                >
                  <Text style={styles.saveCustomAddressBtnText}>Apply</Text>
                </TouchableOpacity>
              </View>

              {/* Quick Localities List */}
              <Text style={styles.quickLocalitiesLabel}>
                Popular Localities
              </Text>
              <ScrollView
                style={styles.localitiesListScroll}
                showsVerticalScrollIndicator={false}
              >
                {POPULAR_LOCATION_OPTIONS.map((loc, idx) => {
                  const isSelected = displayAddress
                    .toLowerCase()
                    .includes(loc.name.toLowerCase());
                  return (
                    <TouchableOpacity
                      key={idx}
                      style={[
                        styles.localitySelectRow,
                        isSelected && styles.localitySelectRowActive,
                      ]}
                      activeOpacity={0.7}
                      onPress={() => {
                        setCustomAddress(loc.address);
                        setIsLocationModalOpen(false);
                      }}
                    >
                      <View
                        style={[
                          styles.localityIconCircle,
                          isSelected && styles.localityIconCircleActive,
                        ]}
                      >
                        <MapPin
                          size={15}
                          color={isSelected ? COLORS.primary : "#64748B"}
                        />
                      </View>
                      <View style={{ flex: 1, marginLeft: 10 }}>
                        <Text
                          style={[
                            styles.localitySelectName,
                            isSelected && styles.localitySelectNameActive,
                          ]}
                        >
                          {loc.name}
                        </Text>
                        <Text
                          style={styles.localitySelectAddress}
                          numberOfLines={1}
                        >
                          {loc.address}
                        </Text>
                      </View>
                      {isSelected ? (
                        <Check
                          size={16}
                          color={COLORS.primary}
                          strokeWidth={2.5}
                        />
                      ) : (
                        <ChevronRight size={16} color="#CBD5E1" />
                      )}
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </TouchableOpacity>
          </TouchableOpacity>
        </Modal>

        {/* Full Property Gallery Modal with Category Tabs (Living Room, Bedroom, etc.) */}
        <PropertyGalleryModal
          visible={isGalleryOpen}
          onClose={() => setIsGalleryOpen(false)}
          photos={
            Array.isArray(livePhotos) && livePhotos.length > 0
              ? livePhotos
              : Array.isArray(property.photos) && property.photos.length > 0
              ? property.photos
              : displayImages
          }
          property={property}
        />

        {/* ================= SCHEDULE SITE VISIT MODAL ================= */}
        <ScheduleVisitModal
          visible={isScheduleVisitOpen}
          onClose={() => setIsScheduleVisitOpen(false)}
          property={property}
          title="Schedule Site Visit"
          onConfirm={handleConfirmVisit}
        />

        {/* ================= SEND ENQUIRY MODAL ================= */}
        <Modal
          visible={isEnquiryModalOpen}
          transparent
          animationType="slide"
          onRequestClose={() => setIsEnquiryModalOpen(false)}
        >
          <KeyboardAvoidingView behavior="padding" style={styles.enquiryModalOverlay}>
            <TouchableOpacity
              style={styles.backdropPressable}
              activeOpacity={1}
              onPress={() => setIsEnquiryModalOpen(false)}
            />

            <View style={styles.enquiryModalContainer}>
              <View style={styles.dragPill} />
              <View style={styles.enquiryModalHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.enquiryModalTitle}>Send Enquiry</Text>
                  <Text style={styles.enquiryModalSubtitle}>
                    Contact the seller directly with your queries
                  </Text>
                </View>
                <TouchableOpacity
                  style={styles.closeBtn}
                  onPress={() => setIsEnquiryModalOpen(false)}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <X size={18} color="#64748B" />
                </TouchableOpacity>
              </View>

              {/* Plain ScrollView: the KeyboardAvoidingView already makes room. */}
              <PlainScrollView
                ref={enquiryScrollRef}
                style={styles.enquiryScrollView}
                showsVerticalScrollIndicator={false}
                contentContainerStyle={[
                  styles.enquiryModalScroll,
                  enquiryKeyboardOpen && styles.enquiryModalScrollCompact,
                ]}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
                onLayout={keepEnquiryMessageInView}
                onContentSizeChange={keepEnquiryMessageInView}
              >
                {/* Property Preview Card */}
                <View style={styles.enquiryPropertyCard}>
                  <SafeImage
                    source={{ uri: property?.image }}
                    style={styles.enquiryPropertyThumb}
                  />
                  <View style={{ flex: 1, marginLeft: 12 }}>
                    <Text style={styles.enquiryPropTitle} numberOfLines={1}>
                      {property?.title}
                    </Text>
                    <Text style={styles.enquiryPropPrice}>
                      {property?.price}
                      {property?.pricePeriod || ""}
                    </Text>
                    <View style={styles.enquiryPropLocRow}>
                      <MapPin size={12} color="#64748B" style={{ marginRight: 4 }} />
                      <Text style={styles.enquiryPropLoc} numberOfLines={1}>
                        {property?.location || "Location not specified"}
                      </Text>
                    </View>
                  </View>
                </View>

                {/* Quick Topic Chips */}
                <Text style={styles.enquirySectionLabel}>Select Inquiry Topic</Text>
                <View style={styles.enquiryChipsRow}>
                  {[
                    "Interested in buying",
                    "Is price negotiable?",
                    "Share floor plan & brochure",
                    "Request a callback",
                  ].map((topic) => {
                    const isSelected = enquiryTopic === topic;
                    return (
                      <TouchableOpacity
                        key={topic}
                        style={[
                          styles.enquiryTopicChip,
                          isSelected && styles.enquiryTopicChipActive,
                        ]}
                        onPress={() => {
                          setEnquiryTopic(topic);
                          setEnquiryMessage(
                            topic === "Interested in buying"
                              ? `Hello, I am interested in ${property?.title || "this property"}. Please share further details.`
                              : topic === "Is price negotiable?"
                              ? `Hi, I am interested in ${property?.title || "this property"}. Is the listed price negotiable?`
                              : topic === "Share floor plan & brochure"
                              ? `Could you please share the brochure, layout plan, and approved documents for ${property?.title || "this property"}?`
                              : `Hello, I'd like to discuss ${property?.title || "this property"}. Please call me back at your earliest convenience.`
                          );
                        }}
                      >
                        <Text
                          style={[
                            styles.enquiryTopicChipText,
                            isSelected && styles.enquiryTopicChipTextActive,
                          ]}
                        >
                          {topic}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {/* Message Input */}
                <Text style={styles.enquirySectionLabel}>Your Message</Text>
                <TextInput
                  style={styles.enquiryMessageInput}
                  multiline
                  numberOfLines={4}
                  value={enquiryMessage}
                  onChangeText={setEnquiryMessage}
                  placeholder="Type your question or requirement..."
                  placeholderTextColor="#94A3B8"
                />

                {/* Seller assurance badge */}
                <View style={[styles.enquiryAssuranceBox, enquiryKeyboardOpen && styles.enquiryHidden]}>
                  <Shield size={16} color="#16A34A" style={{ marginRight: 8 }} />
                  <Text style={styles.enquiryAssuranceText}>
                    Your enquiry goes directly to the verified seller. No spam guarantee.
                  </Text>
                </View>
              </PlainScrollView>

              {/* Submit CTA */}
              <View style={[styles.enquiryModalFooter, enquiryKeyboardOpen && styles.enquiryModalFooterCompact]}>
                <TouchableOpacity
                  style={[
                    styles.enquirySubmitBtn,
                    enquirySending && { opacity: 0.7 },
                  ]}
                  onPress={handleSubmitEnquiry}
                  disabled={enquirySending}
                >
                  <Send size={18} color="#FFFFFF" style={{ marginRight: 8 }} />
                  <Text style={styles.enquirySubmitBtnText}>
                    {enquirySending ? "Submitting Enquiry..." : "Send Enquiry Now"}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </KeyboardAvoidingView>
        </Modal>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalRootContainer: {
    flex: 1,
    backgroundColor: "#FFFFFF",
  },
  heroContainer: {
    width: "100%",
    height: 350,
    position: "relative",
    backgroundColor: "#0F172A",
  },
  heroImageTouchable: {
    width: "100%",
    height: "100%",
  },
  heroImage: {
    width: "100%",
    height: "100%",
  },
  floatingHeaderBar: {
    position: "absolute",
    left: 16,
    right: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    zIndex: 20,
  },
  floatingRightActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  floatingCircleBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.16,
    shadowRadius: 8,
    elevation: 4,
  },
  heroLoadingOverlay: {
    position: "absolute",
    top: 70,
    left: 20,
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.45)",
    zIndex: 10,
  },
  floatingThumbCard: {
    position: "absolute",
    bottom: 12,
    left: 12,
    backgroundColor: "rgba(255, 255, 255, 0.96)",
    borderRadius: 12,
    padding: 4,
    flexDirection: "row",
    alignItems: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.14,
    shadowRadius: 10,
    elevation: 6,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.7)",
  },
  thumbCardSlot: {
    width: 52,
    height: 52,
    borderRadius: 8,
    marginHorizontal: 2,
    overflow: "hidden",
    position: "relative",
    backgroundColor: "#E2E8F0",
  },
  thumbCardSlotActive: {
    borderWidth: 2,
    borderColor: COLORS.primary,
  },
  thumbCardImg: {
    width: "100%",
    height: "100%",
  },
  thumbOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(15, 23, 42, 0.6)",
    alignItems: "center",
    justifyContent: "center",
  },
  thumbOverlayText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "700",
  },
  scrollContent: {
    backgroundColor: "#FFFFFF",
    paddingBottom: 100,
  },

  /* Category Chips (from Image 2) */
  modalCategoryRow: {
    flexDirection: "row",
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 8,
  },
  modalCategoryPill: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 12,
    backgroundColor: "#EFF6FF",
  },
  modalCategoryPillText: {
    fontSize: 14,
    fontWeight: "500",
    color: "#2563EB",
  },

  /* 2. MAIN INFO (Plain White Background, No Card Border) */
  mainInfoCard: {
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 20,
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
  },
  titleRatingRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  propertyTitleText: {
    fontSize: 18,
    fontWeight: "600",
    color: "#0F172A",
    flex: 1,
    marginRight: 10,
  },
  ratingBadge: {
    flexDirection: "row",
    alignItems: "center",
  },
  ratingText: {
    fontSize: 14,
    fontWeight: "400",
    color: "#0F172A",
  },
  priceRow: {
    flexDirection: "row",
    alignItems: "baseline",
    marginTop: 6,
  },
  priceTag: {
    fontSize: 28,
    fontWeight: "700",
    color: "#0F172A",
  },
  priceSubtext: {
    fontSize: 14,
    color: "#64748B",
    fontWeight: "400",
    marginLeft: 4,
  },
  specsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 20,
    marginTop: 10,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
  },
  specItem: {
    flexDirection: "row",
    alignItems: "baseline",
  },
  specBold: {
    fontSize: 16,
    fontWeight: "600",
    color: "#0F172A",
  },
  specLabel: {
    fontSize: 14,
    fontWeight: "400",
    color: "#475569",
  },
  locationStatusRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 10,
  },
  locationBoxInteractive: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
    marginRight: 12,
  },
  locationText: {
    fontSize: 14,
    color: "#475569",
    marginLeft: 2,
    flex: 1,
    fontWeight: "400",
  },
  changeLocationPill: {
    backgroundColor: "#EFF6FF",
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    marginLeft: 6,
  },
  changeLocationPillText: {
    fontSize: 14,
    fontWeight: "500",
    color: COLORS.primary,
  },
  statusPill: {
    backgroundColor: "#F1F5F9",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    flexShrink: 0,
  },
  statusPillText: {
    fontSize: 12,
    fontWeight: "500",
    color: "#475569",
  },
  featureChipsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 10,
  },
  featureChip: {
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  featureChipText: {
    fontSize: 14,
    color: "#475569",
    fontWeight: "400",
  },

  /* SECTION NAVIGATION TAB BAR */
  tabBarContainer: {
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
    backgroundColor: "#FFFFFF",
    marginTop: 0,
    zIndex: 100,
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 4,
  },
  tabBarScroll: {
    paddingHorizontal: 16,
  },
  tabItem: {
    paddingHorizontal: 14,
    paddingVertical: 14,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  tabLabelText: {
    fontSize: 16,
    color: "#64748B",
    fontWeight: "400",
  },
  tabLabelTextActive: {
    color: "#0F172A",
    fontWeight: "600",
  },
  activeTabIndicator: {
    position: "absolute",
    bottom: 0,
    left: 14,
    right: 14,
    height: 3,
    backgroundColor: COLORS.primary,
    borderTopLeftRadius: 3,
    borderTopRightRadius: 3,
  },

  /* HIGHLIGHTS BULLET LIST */
  highlightsList: {
    marginTop: 6,
    gap: 8,
  },
  bulletRow: {
    flexDirection: "row",
    alignItems: "flex-start",
  },
  bulletSymbol: {
    fontSize: 16,
    color: "#0F172A",
    marginRight: 8,
    lineHeight: 24,
  },
  bulletText: {
    flex: 1,
    fontSize: 16,
    color: "#334155",
    lineHeight: 24,
    fontWeight: "400",
  },

  sectionDividerLine: {
    height: 0,
    backgroundColor: "transparent",
  },

  /* SECTIONS (PLAIN WHITE BACKGROUND, NO CARD, NO BORDER STROKE) */
  sectionContainer: {
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 16,
    paddingTop: 20,
    paddingBottom: 20,
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
  },
  sectionHeading: {
    fontSize: 17,
    fontWeight: "600",
    color: "#0F172A",
    marginBottom: 12,
  },
  subSectionTitle: {
    fontSize: 17,
    fontWeight: "600",
    color: "#0F172A",
    marginBottom: 10,
  },
  descriptionText: {
    fontSize: 15,
    color: "#475569",
    lineHeight: 23,
    fontWeight: "400",
  },

  /* DETAILS GRID (2-COLUMN ICON + VALUE / LABEL LAYOUT) */
  detailsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    rowGap: 18,
    marginTop: 6,
  },
  detailGridCell: {
    width: "50%",
    paddingRight: 10,
  },
  detailValueRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  detailValueText: {
    fontSize: 15,
    fontWeight: "700",
    color: "#0F172A",
    flexShrink: 1,
  },
  detailLabelText: {
    fontSize: 13,
    color: "#64748B",
    marginTop: 3,
    fontWeight: "400",
  },

  /* AMENITIES (2-COLUMN ICON + LABEL GRID) */
  amenitiesGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    rowGap: 18,
    marginTop: 8,
  },
  amenityGridItem: {
    width: "50%",
    flexDirection: "row",
    alignItems: "center",
    paddingRight: 10,
  },
  amenityItemText: {
    fontSize: 14,
    color: "#334155",
    fontWeight: "500",
    flexShrink: 1,
  },
  amenitiesContainer: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 6,
  },
  amenityChip: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "transparent",
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  amenityText: {
    fontSize: 14,
    color: "#0F172A",
    fontWeight: "400",
  },

  /* FURNISHING */
  furnishingCard: {
    backgroundColor: "#F8FAFC",
    borderRadius: 14,
    padding: 16,
  },
  furnishingHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
  },
  furnishingIconWrapper: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#DBEAFE",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },
  furnishingHeaderContent: {
    flex: 1,
  },
  furnishingTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 4,
  },
  furnishingTitle: {
    fontSize: 16,
    fontWeight: "600",
    color: "#0F172A",
    letterSpacing: 0.1,
  },
  furnishingTag: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#DCFCE7",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  furnishingTagText: {
    fontSize: 10.5,
    fontWeight: "700",
    color: "#16A34A",
    letterSpacing: 0.2,
  },
  furnishingSubText: {
    fontSize: 13,
    color: "#64748B",
    fontWeight: "400",
    lineHeight: 18,
  },
  furnishingDivider: {
    height: 1,
    backgroundColor: "#E2E8F0",
    marginVertical: 14,
  },
  furnishingInclusionsSection: {
    marginTop: 2,
  },
  furnishingInclusionsHeading: {
    fontSize: 11,
    fontWeight: "700",
    color: "#64748B",
    letterSpacing: 0.6,
    marginBottom: 10,
    textTransform: "uppercase",
  },
  furnishingChipsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  furnishingChip: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 2,
    elevation: 1,
  },
  furnishingChipText: {
    fontSize: 13,
    fontWeight: "500",
    color: "#1E293B",
  },

  /* MAP */
  mapCard: {
    height: 140,
    borderRadius: 12,
    overflow: "hidden",
    position: "relative",
    marginTop: 4,
  },
  mapImage: {
    width: "100%",
    height: "100%",
  },
  mapOverlay: {
    position: "absolute",
    inset: 0,
    backgroundColor: "rgba(15, 23, 42, 0.45)",
    alignItems: "center",
    justifyContent: "center",
    padding: 12,
  },
  mapAddressText: {
    color: "#FFFFFF",
    fontWeight: "500",
    fontSize: 14,
    marginTop: 6,
    textAlign: "center",
  },

  /* OWNER CARD */
  ownerCard: {
    backgroundColor: "#F8FAFC",
    padding: 14,
    borderRadius: 18,
    marginTop: 4,
    borderWidth: 1,
    borderColor: "#EEF2F6",
  },
  ownerRolePill: {
    alignSelf: "flex-start",
    marginTop: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: "#F1F5F9",
  },
  ownerDivider: {
    height: 1,
    backgroundColor: "#F1F5F9",
    marginVertical: 14,
  },
  ownerActionsRow: {
    flexDirection: "row",
    alignItems: "stretch",
    marginTop: 14,
    gap: 10,
  },
  ownerViewNumber: {
    flex: 1,
    marginTop: 0,
    minHeight: 44,
  },
  ownerWhatsAppBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#25D366",
    borderRadius: 100,
    paddingHorizontal: 16,
    minHeight: 44,
  },
  ownerWhatsAppText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "700",
    marginLeft: 6,
  },
  ownerAvatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
  },
  ownerName: {
    fontSize: 16,
    fontWeight: "600",
    color: "#0F172A",
  },
  ownerRole: {
    fontSize: 12,
    color: "#475569",
    fontWeight: "600",
    letterSpacing: 0.2,
  },
  ownerTopRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  ownerInitialAvatar: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#EEF2FF",
  },
  ownerIconAvatar: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#F1F5F9",
  },
  ownerInitialText: {
    fontSize: 17,
    fontWeight: "700",
    color: COLORS.primary,
  },
  callPopupOverlay: {
    flex: 1,
    backgroundColor: "rgba(15,23,42,0.5)",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
  },
  callPopupCard: {
    width: "100%",
    maxWidth: 360,
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    padding: 24,
    alignItems: "center",
  },
  callPopupAvatar: {
    width: 64,
    height: 64,
    borderRadius: 32,
    marginBottom: 12,
  },
  callPopupName: {
    fontSize: 18,
    fontWeight: "700",
    color: "#0F172A",
  },
  callPopupLabel: {
    fontSize: 13,
    color: "#64748B",
    marginTop: 2,
  },
  callPopupPhone: {
    fontSize: 22,
    fontWeight: "700",
    color: "#0F172A",
    letterSpacing: 0.5,
    marginTop: 14,
    marginBottom: 20,
  },
  callPopupCallBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    width: "100%",
    backgroundColor: "#16A34A",
    borderRadius: 100,
    paddingVertical: 14,
  },
  callPopupCallText: {
    fontSize: 16,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  callPopupCancelBtn: {
    width: "100%",
    alignItems: "center",
    paddingVertical: 12,
    marginTop: 6,
  },
  callPopupCancelText: {
    fontSize: 15,
    fontWeight: "600",
    color: "#64748B",
  },
  ownerCallBtn: {
    width: 40,
    height: 40,
    borderRadius: 100,
    backgroundColor: "#F0FDF4",
    borderWidth: 1,
    borderColor: "#BBF7D0",
    alignItems: "center",
    justifyContent: "center",
  },

  /* QUICK QUESTIONS */
  quickQuestionsScroll: {
    marginVertical: 10,
  },
  quickQuestionChip: {
    backgroundColor: "#F1F5F9",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 100,
    marginRight: 8,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  quickQuestionText: {
    fontSize: 14,
    color: "#334155",
    fontWeight: "500",
  },
  questionInputBox: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F8FAFC",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    paddingHorizontal: 12,
    paddingVertical: 4,
    marginTop: 6,
  },
  questionTextInput: {
    flex: 1,
    height: 44,
    fontSize: 16,
    fontWeight: "400",
    color: "#0F172A",
    outlineStyle: "none",
    outlineWidth: 0,
  },
  questionSendBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
  },

  /* SIMILAR PROPERTIES */
  similarPropsScroll: {
    paddingRight: 18,
    gap: 14,
  },
  recommendedCard: {
    width: REC_CARD_WIDTH,
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "#EEF2F6",
  },
  recommendedImageContainer: {
    width: "100%",
    height: 140,
    position: "relative",
  },
  recommendedImage: {
    width: "100%",
    height: "100%",
  },
  verifiedGreenBadge: {
    position: "absolute",
    top: 10,
    left: 10,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#16A34A",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  verifiedGreenBadgeText: {
    color: "#FFFFFF",
    fontSize: 10.5,
    fontWeight: "700",
    letterSpacing: 0.2,
  },
  simHeartBtn: {
    position: "absolute",
    top: 10,
    right: 10,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(0,0,0,0.35)",
    alignItems: "center",
    justifyContent: "center",
  },
  recommendedCardBody: {
    padding: 12,
  },
  recommendedTitle: {
    fontSize: 16,
    fontWeight: "600",
    color: "#0F172A",
    marginBottom: 4,
    lineHeight: 20,
  },
  recommendedSubtitle: {
    fontSize: 14,
    color: "#64748B",
    lineHeight: 18,
    fontWeight: "400",
  },
  recommendedPrice: {
    fontSize: 16,
    fontWeight: "600",
    color: COLORS.primary,
  },

  /* FIXED BOTTOM BAR */
  ownerEditBtn: { flex: 1, borderRadius: 100 },
  bottomBar: {
    position: "absolute",
    left: 16,
    right: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  // One outlined pill around Site Visit, Enquire and Call.
  bottomBarPill: {
    padding: 6,
    borderRadius: 100,
    borderWidth: 1,
    borderColor: COLORS.primaryBorder,
    backgroundColor: "#FFFFFF",
  },
  bottomCallBtn: {
    width: 48,
    height: 48,
    borderRadius: 100,
    borderWidth: 1.5,
    borderColor: "#16A34A",
    backgroundColor: "#16A34A",
    alignItems: "center",
    justifyContent: "center",
    marginLeft: 8,
  },

  siteVisitBtn: {
    flex: 1.25,
    paddingHorizontal: 6,
    height: 48,
    borderRadius: 100,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: "#FFFFFF",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 8,
  },
  siteVisitBtnActive: {
    borderColor: "#16A34A",
    backgroundColor: "#F0FDF4",
  },
  siteVisitBtnText: {
    flexShrink: 1,
    fontSize: 13,
    fontWeight: "600",
    color: COLORS.primary,
  },
  siteVisitBtnTextActive: {
    color: "#16A34A",
  },
  sendEnquiryBtn: {
    flex: 1,
    paddingHorizontal: 6,
    height: 48,
    borderRadius: 100,
    backgroundColor: COLORS.primary,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  sendEnquiryBtnActive: {
    backgroundColor: "#16A34A",
  },
  sendEnquiryBtnText: {
    flexShrink: 1,
    fontSize: 13,
    fontWeight: "600",
    color: "#FFFFFF",
  },

  /* Location Picker Modal */
  locationModalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.5)",
    justifyContent: "flex-end",
  },
  locationPickerCard: {
    backgroundColor: "#FFFFFF",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: Platform.OS === "ios" ? 36 : 24,
    maxHeight: "80%",
  },
  locationPickerHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    marginBottom: 16,
  },
  locationPickerTitle: {
    fontSize: 18,
    fontWeight: "600",
    color: "#0F172A",
  },
  locationPickerSubtitle: {
    fontSize: 14,
    fontWeight: "400",
    color: "#64748B",
    marginTop: 2,
  },
  locationPickerCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: "#F1F5F9",
    alignItems: "center",
    justifyContent: "center",
    marginLeft: 10,
  },
  customAddressInputRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 16,
    gap: 8,
  },
  customAddressInput: {
    flex: 1,
    height: 44,
    backgroundColor: "#F8FAFC",
    borderWidth: 1.5,
    borderColor: "#E2E8F0",
    borderRadius: 12,
    paddingHorizontal: 14,
    fontSize: 16,
    fontWeight: "400",
    color: "#0F172A",
    outlineStyle: "none",
    outlineWidth: 0,
  },
  saveCustomAddressBtn: {
    height: 44,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 16,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  saveCustomAddressBtnText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "500",
  },
  quickLocalitiesLabel: {
    fontSize: 16,
    fontWeight: "600",
    color: "#64748B",
    marginBottom: 10,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  localitiesListScroll: {
    maxHeight: 280,
  },
  localitySelectRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    marginBottom: 6,
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#F1F5F9",
  },
  localitySelectRowActive: {
    backgroundColor: "#EFF6FF",
    borderColor: COLORS.primary,
  },
  localityIconCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  localityIconCircleActive: {
    backgroundColor: "#FFFFFF",
    borderColor: COLORS.primary,
  },
  localitySelectName: {
    fontSize: 16,
    fontWeight: "600",
    color: "#0F172A",
  },
  localitySelectNameActive: {
    color: COLORS.primary,
  },
  localitySelectAddress: {
    fontSize: 14,
    fontWeight: "400",
    color: "#64748B",
    marginTop: 2,
  },

  /* ENQUIRY MODAL STYLES */
  enquiryModalOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.45)",
    justifyContent: "flex-end",
  },
  backdropPressable: {
    position: "absolute", top: 0, left: 0, right: 0, bottom: 0,
  },
  enquiryModalContainer: {
    backgroundColor: "#FFFFFF",
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    maxHeight: "85%",
    paddingTop: 10,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.12,
    shadowRadius: 16,
    elevation: 12,
  },
  dragPill: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: "#CBD5E1",
    alignSelf: "center",
    marginBottom: 8,
  },
  enquiryModalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
  },
  enquiryModalTitle: {
    fontSize: 18,
    fontWeight: "700",
    color: "#0F172A",
  },
  enquiryModalSubtitle: {
    fontSize: 12.5,
    color: "#64748B",
    marginTop: 2,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "#F1F5F9",
    alignItems: "center",
    justifyContent: "center",
  },
  enquiryModalScroll: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 24,
  },
  enquiryPropertyCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F8FAFC",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    padding: 10,
    marginBottom: 16,
  },
  enquiryPropertyThumb: {
    width: 60,
    height: 60,
    borderRadius: 8,
    backgroundColor: "#E2E8F0",
  },
  enquiryPropTitle: {
    fontSize: 14,
    fontWeight: "700",
    color: "#0F172A",
    marginBottom: 3,
  },
  enquiryPropPrice: {
    fontSize: 14,
    fontWeight: "700",
    color: COLORS.primary,
    marginBottom: 2,
  },
  enquiryPropLocRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  enquiryPropLoc: {
    fontSize: 12,
    color: "#64748B",
    flex: 1,
  },
  enquirySectionLabel: {
    fontSize: 12,
    fontWeight: "700",
    color: "#334155",
    marginBottom: 8,
    marginTop: 4,
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  enquiryChipsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 16,
  },
  enquiryTopicChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: "#F1F5F9",
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  enquiryTopicChipActive: {
    backgroundColor: "#EFF6FF",
    borderColor: COLORS.primary,
  },
  enquiryTopicChipText: {
    fontSize: 12.5,
    color: "#475569",
    fontWeight: "500",
  },
  enquiryTopicChipTextActive: {
    color: COLORS.primary,
    fontWeight: "700",
  },
  enquiryMessageInput: {
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 12,
    padding: 12,
    fontSize: 14,
    color: "#0F172A",
    minHeight: 88,
    textAlignVertical: "top",
    marginBottom: 14,
  },
  enquiryAssuranceBox: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F0FDF4",
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#BBF7D0",
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  enquiryAssuranceText: {
    fontSize: 12,
    color: "#166534",
    flex: 1,
    lineHeight: 16,
  },
  enquiryModalFooter: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: Platform.OS === "ios" ? 28 : 16,
    borderTopWidth: 1,
    borderTopColor: "#F1F5F9",
    backgroundColor: "#FFFFFF",
  },
  enquiryModalFooterCompact: { paddingBottom: 12 },
  enquiryModalScrollCompact: { paddingBottom: 4 },
  enquiryScrollView: { flexGrow: 0, flexShrink: 1 },
  enquiryHidden: { display: "none" },
  enquirySubmitBtn: {
    height: 50,
    borderRadius: 100,
    backgroundColor: COLORS.primary,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 3,
  },
  enquirySubmitBtnText: {
    color: "#FFFFFF",
    fontSize: 15.5,
    fontWeight: "700",
    letterSpacing: 0.2,
  },
});

export default memo(PropertyDetailModal);
