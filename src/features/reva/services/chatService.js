import { buildApiUrl } from "../../../config/api.js";
import { REQUEST_TIMEOUT_MS } from "../../../shared/api/client.js";
import { AGENT_ROLE_VISIBLE, DEALER_ENABLED, DEALER_UNAVAILABLE_MESSAGE } from "../../../shared/constants/features.js";

export const QUICK_ACTIONS = {
  en: {
    Buyer: [
      { label: "🏠 Find a property", question: "How do I find and filter properties across India?", dataKind: "listings" },
      { label: "💰 0% Brokerage?", question: "How does 0% brokerage work on Restamp for Owner and Mediator listings?" },
      { label: "📅 Schedule visit", question: "How can I book a site visit with an owner?", dataKind: "visits" },
      { label: "📞 Contact owner", question: "I want to contact a property owner", dataKind: "contactPrompt" },
      { label: "⭐ Saved properties", question: "Where do I find my shortlisted properties?", dataKind: "saved" },
    ],
    Owner: [
      { label: "➕ Post property", question: "How do I list my property on Restamp?" },
      { label: "💎 Owner plans", question: "What owner subscription plans are available?" },
      { label: "📊 Leads & visits", question: "Where can I track my buyer leads and site visits?" },
      { label: "🛡️ Verification", question: "How does property verification work?" },
    ],
    Agent: [
      { label: "🏘️ Locality leads", question: "How do locality packages work for dealers?" },
      { label: "📈 Dealer dashboard", question: "What features are included in the Dealer Dashboard?" },
      { label: "💼 Partner pricing", question: "What are the Dealer Starter, Pro and Elite plans?" },
      { label: "❓ General help", question: "What can Reva AI assist me with?" },
    ],
  },
  ta: {
    Buyer: [
      { label: "🏠 சொத்து தேடல்", question: "சென்னையில் சொத்துகளை எவ்வாறு தேடுவது?", dataKind: "listings" },
      { label: "💰 0% தரகு", question: "Restamp-ல் 0% தரகு எவ்வாறு செயல்படுகிறது?" },
      { label: "📅 பார்வை பதிவு", question: "சொத்துப் பார்வைக்கு எவ்வாறு நேரம் ஒதுக்குவது?", dataKind: "visits" },
      { label: "📞 உரிமையாளரை தொடர்பு", question: "நான் சொத்து உரிமையாளரை தொடர்பு கொள்ள வேண்டும்", dataKind: "contactPrompt" },
      { label: "⭐ விருப்பப் பட்டியல்", question: "எனது சேமிக்கப்பட்ட சொத்துகளை எங்கே பார்ப்பது?", dataKind: "saved" },
    ],
    Owner: [
      { label: "➕ சொத்து பதிவு", question: "எனது சொத்தை Restamp-ல் எவ்வாறு பதிவு செய்வது?" },
      { label: "💎 உரிமையாளர் திட்டம்", question: "உரிமையாளர்களுக்கான திட்டங்கள் என்னென்ன?" },
      { label: "📊 வாடிக்கையாளர் தொடர்புகள்", question: "வாங்குபவர் தொடர்புகளை எங்கே பார்ப்பது?" },
      { label: "🛡️ சரிபார்ப்பு", question: "சொத்து சரிபார்ப்பு எவ்வாறு செயல்படுகிறது?" },
    ],
    Agent: [
      { label: "🏘️ பகுதி வாய்ப்புகள்", question: "சென்னை பகுதி தொகுப்புகள் எவ்வாறு செயல்படுகின்றன?" },
      { label: "📈 முகவர் டாஷ்போர்டு", question: "முகவர் டாஷ்போர்டில் என்னென்ன வசதிகள் உள்ளன?" },
      { label: "💼 கூட்டாளர் திட்டங்கள்", question: "முகவர் திட்டங்களின் விலை விவரங்கள் என்ன?" },
      { label: "❓ பொதுவான உதவி", question: "Reva AI எனக்கு எதில் உதவ முடியும்?" },
    ],
  },
};

const KNOWLEDGE_BASE_EN = [
  {
    keywords: ["find", "search", "explore", "filter", "apartment", "villa", "plot", "house", "rent", "buy", "locality", "state", "district", "india"],
    reply:
      "Restamp lets you browse verified residential and commercial properties across India with 0% Restamp platform commission. Filter by deal type (Buy, Resale, Rent, Lease), property type, state/district, and see whether each listing is POSTED BY OWNER or POSTED BY MEDIATOR.",
    action: { label: "Explore Properties", route: "Search" },
  },
  {
    keywords: ["brokerage", "commission", "zero brokerage", "0%"],
    reply:
      "Restamp charges 0% platform commission on deals. Listings marked POSTED BY OWNER are direct owner listings with no brokerage, while listings marked POSTED BY MEDIATOR are posted on behalf of the owner—always confirm any independent mediator brokerage terms directly.",
    action: { label: "Explore Properties", route: "Search" },
  },
  {
    keywords: ["mediator", "posted by owner", "posted by mediator", "posted_as", "on behalf"],
    reply:
      "Every property on Restamp displays whether it is POSTED BY OWNER (listed by the actual property owner) or POSTED BY MEDIATOR (listed by someone on behalf of the owner). For Mediator listings, please confirm any applicable brokerage terms directly.",
    action: { label: "Explore Properties", route: "Search" },
  },
  {
    keywords: ["list", "post", "sell", "publish", "add property", "new listing", "owner listing"],
    reply:
      "Listing your property takes less than 3 minutes through our guided 7-step owner flow: Select Category, Enter Details, Location & Pincode, Measurements & Floor, Amenities, Real Photos, and Submit. Once submitted, our automated engine verifies the listing for immediate visibility.",
    action: { label: "Post Your Property", route: "OwnerAdd" },
  },
  {
    keywords: ["plan", "pricing", "subscription", "starter", "plus", "gold", "premium", "cost", "charge", "fee"],
    reply:
      "Restamp Owner (Seller) Plans:\n• Super ₹999 — 3 posts, 45 days\n• Premium ₹1,799 — 5 posts, 60 days\n• Elite ₹2,499 — 20 posts, 90 days, RM + Social Media\n• Special ₹3,499 — 50 posts, 90 days, RM + Social Media\n• Business ₹49,999 — 250 posts, 90 days, RM + Social Media\n• Unlimited Business ₹99,999 — unlimited posts, 180 days, RM + Social Media\nBuyer: 0–3 leads free (15 days), 4–10 leads ₹1,499 (30 days), 11–30 leads ₹2,499 (60 days), unlimited ₹4,999 (90 days).",
    action: { label: "View Owner Plans", route: "OwnerPlans" },
  },
  {
    keywords: ["visit", "schedule", "appointment", "booking", "timing", "tour"],
    reply:
      "You can schedule in-person site visits directly on any property detail page. Choose your preferred date and time slot. The owner receives instant notification to confirm or reschedule.",
    action: { label: "View Activity & Visits", route: "Activity" },
  },
  {
    keywords: ["saved", "shortlist", "favorite", "bookmark", "wishlist"],
    reply:
      "Tap the heart icon on any property card to save it. You can review and compare all your shortlisted properties anytime in the Activity tab.",
    action: { label: "Open Saved Properties", route: "Activity" },
  },
  {
    keywords: ["lead", "enquir", "inquir", "dashboard", "manage"],
    reply:
      "Property owners can view genuine buyer enquiries, contact requests, and schedule site visits from the Owner Dashboard and Leads screen.",
    action: { label: "Owner Dashboard", route: "OwnerDashboard" },
  },
  {
    keywords: ["agent", "broker", "partner", "localities", "elite", "dealer plan", "dealer"],
    reply: DEALER_ENABLED
      ? "Restamp Dealer Partner plans empower local brokers with direct buyer leads mapped to chosen Chennai localities (5, 10, or 15 areas), plus a dedicated Dealer Dashboard."
      : DEALER_UNAVAILABLE_MESSAGE,
    action: DEALER_ENABLED ? { label: "Dealer Plans", route: "AgentPlans" } : null,
  },
  {
    keywords: ["verify", "verification", "authentic", "trust", "safety"],
    reply:
      "Every property on Restamp goes through verification of address, photos, and owner authenticity. Verified listings receive a 'Verified' badge and top search placement.",
    action: { label: "Post Verified Property", route: "OwnerAdd" },
  },
];

const KNOWLEDGE_BASE_TA = [
  {
    keywords: ["தேட", "சொத்து", "வடிகட்டி", "வீடு", "வாடகை", "வாங்க", "சென்னை", "அண்ணா நகர்", "வேளச்சேரி", "omr"],
    reply:
      "Restamp மூலம் இந்தியா முழுவதும் உள்ள சரிபார்க்கப்பட்ட வீடுகள், அடுக்குமாடி குடியிருப்புகள் மற்றும் வீட்டுமனைகளை 0% தளக் கமிஷனில் தேடலாம். ஒவ்வொரு சொத்திலும் Owner அல்லது Mediator அடையாளம் தெளிவாகக் காட்டப்படும்.",
    action: { label: "சொத்துகளைக் காண்க", route: "Search" },
  },
  {
    keywords: ["தரகு", "கமிஷன்", "0%", "இடைத்தரகர்", "மத்தியஸ்தர்", "mediator", "owner"],
    reply:
      "Restamp தளக் கட்டணம் 0% ஆகும். 'POSTED BY OWNER' சொத்துகள் நேரடி உரிமையாளர்களால் இடப்படுபவை; 'POSTED BY MEDIATOR' சொத்துகள் உரிமையாளர் சார்பாக மத்தியஸ்தரால் இடப்படுபவை—மத்தியஸ்தர் தரகு விவரங்களை நேரடியாக உறுதிப்படுத்தவும்.",
    action: { label: "சொத்துகளைக் காண்க", route: "Search" },
  },
  {
    keywords: ["பதிவு", "விற்ப", "சேர்க்க", "சொத்து சேர்க்க"],
    reply:
      "உங்கள் சொத்தை Restamp-ல் பதிவு செய்ய 7 எளிய படிகள் உள்ளன: வகை தேர்வு, விவரங்கள், முகவரி & பின்கோட், பரப்பளவு, வசதிகள், புகைப்படங்கள் பதிவேற்றம் மற்றும் சமர்ப்பிப்பு. சமர்ப்பித்தவுடன் உடனடி சரிபார்ப்பு நடைபெறும்.",
    action: { label: "சொத்து பதிவு செய்ய", route: "OwnerAdd" },
  },
  {
    keywords: ["திட்டம்", "விலை", "ஸ்டார்ட்டர்", "பிளஸ்", "கோல்ட்", "பிரீமியம்", "கட்டணம்"],
    reply:
      "Restamp உரிமையாளர் திட்டங்கள்:\n• Super ₹999 — 3 சொத்து பதிவுகள், 45 நாட்கள்\n• Premium ₹1,799 — 5 சொத்து பதிவுகள், 60 நாட்கள்\n• Elite ₹2,499 — 20 சொத்து பதிவுகள், 90 நாட்கள், தனி உதவியாளர் + சமூக ஊடக விளம்பரம்\n• Special ₹3,499 — 50 சொத்து பதிவுகள், 90 நாட்கள், தனி உதவியாளர் + சமூக ஊடக விளம்பரம்\n• Business ₹49,999 — 250 சொத்து பதிவுகள், 90 நாட்கள், தனி உதவியாளர் + சமூக ஊடக விளம்பரம்\n• Unlimited Business ₹99,999 — வரம்பற்ற பதிவுகள், 180 நாட்கள், தனி உதவியாளர் + சமூக ஊடக விளம்பரம்.",
    action: { label: "திட்டங்களைக் காண்க", route: "OwnerPlans" },
  },
  {
    keywords: ["பார்வை", "நேரம்", "பதிவு செய்ய", "பார்வையிட"],
    reply:
      "சொத்து விவரப் பக்கத்தில் நேரில் சென்று பார்க்க நீங்கள் விரும்பிய நாள் மற்றும் நேரத்தைத் தேர்ந்தெடுக்கலாம். உரிமையாளருக்கு உடனடி தகவல் சென்று உறுதிப்படுத்தப்படும்.",
    action: { label: "பார்வை விவரங்கள்", route: "Activity" },
  },
  {
    keywords: ["சேமித்த", "விருப்ப", "பிடித்தவை"],
    reply:
      "எந்தவொரு சொத்து அட்டை மீதும் உள்ள இதயக் குறியீட்டைத் தட்டி சேமிக்கலாம். சேமித்த சொத்துகளை 'செயல்பாடு' பகுதியில் எப்போது வேண்டுமானாலும் பார்க்கலாம்.",
    action: { label: "சேமிக்கப்பட்டவை", route: "Activity" },
  },
  {
    keywords: ["தொடர்பு", "டாஷ்போர்டு", "விசாரணை"],
    reply:
      "உரிமையாளர் டாஷ்போர்டில் வாங்குபவர்களின் விசாரணைகள், தொலைபேசி கோரிக்கைகள் மற்றும் பார்வை நேரங்களை எளிதாக நிர்வகிக்கலாம்.",
    action: { label: "உரிமையாளர் பகுதி", route: "OwnerDashboard" },
  },
];

export function getLocalAiReply(question, role = "Buyer", language = "en") {
  const query = String(question || "").toLowerCase();
  const isTamil = language === "ta";
  const kb = isTamil ? KNOWLEDGE_BASE_TA : KNOWLEDGE_BASE_EN;

  for (const item of kb) {
    // Agent role hidden: skip the agent-plan answers.
    if (!AGENT_ROLE_VISIBLE && item.action?.route === "AgentPlans") continue;
    if (item.keywords.some((kw) => query.includes(kw))) {
      return {
        text: item.reply,
        action: item.action,
        language,
        demo: true,
      };
    }
  }

  // Cross-language fallback if user typed English keywords in Tamil mode or vice-versa
  const otherKb = isTamil ? KNOWLEDGE_BASE_EN : KNOWLEDGE_BASE_TA;
  for (const item of otherKb) {
    if (item.keywords.some((kw) => query.includes(kw))) {
      return {
        text: item.reply,
        action: item.action,
        language,
        demo: true,
      };
    }
  }

  // Fallback role-tailored guidance
  if (isTamil) {
    if (role === "Owner") {
      return {
        text: "உரிமையாளர் சொத்து பதிவு, சந்தா திட்டங்கள் மற்றும் வாங்குபவர் தொடர்புகளை நிர்வகிக்க நான் உதவ முடியும். உங்களுக்கு என்ன உதவி வேண்டும்?",
        action: { label: "உரிமையாளர் பகுதி", route: "OwnerDashboard" },
        language: "ta",
        demo: true,
      };
    }
    if (role === "Agent") {
      if (!DEALER_ENABLED) {
        return {
          text: DEALER_UNAVAILABLE_MESSAGE,
          action: null,
          language: "ta",
          demo: true,
        };
      }
      return {
        text: "சென்னை பகுதி முகவர் திட்டங்கள் மற்றும் வாடிக்கையாளர் தொடர்புகளை நிர்வகிக்க நான் உதவ முடியும். எவ்வாறு உதவலாம்?",
        action: { label: "முகவர் திட்டங்கள்", route: "AgentPlans" },
        language: "ta",
        demo: true,
      };
    }
    return {
      text: "நான் Reva AI, உங்கள் Restamp சொத்து உதவியாளர். சென்னையில் வீடுகள் தேடுதல், 0% தரகு மற்றும் சொத்துப் பார்வைக்கு உதவ முடியும். என்னிடம் கேளுங்கள்!",
      action: { label: "சொத்துகளைக் காண்க", route: "Search" },
      language: "ta",
      demo: true,
    };
  }

  if (role === "Owner") {
    return {
      text: "I can help you list properties, choose an Owner plan, review tenant leads, or track scheduled site visits. What would you like to do?",
      action: { label: "Owner Dashboard", route: "OwnerDashboard" },
      language: "en",
      demo: true,
    };
  }

  if (role === "Agent") {
    if (!DEALER_ENABLED) {
      return {
        text: DEALER_UNAVAILABLE_MESSAGE,
        action: null,
        language: "en",
        demo: true,
      };
    }
    return {
      text: "I can assist you with dealer locality packages, buyer leads, and the dealer dashboard. How can I help your real estate business today?",
      action: { label: "Dealer Locality Select", route: "AgentPlans" },
      language: "en",
      demo: true,
    };
  }

  return {
    text: "I'm Reva AI, your personal Restamp property assistant. I can help you search properties across India, understand Owner vs Mediator listings and 0% platform fee, schedule site visits, or post a property. Ask me anything!",
    action: { label: "Explore India Homes", route: "Search" },
    language: "en",
    demo: true,
  };
}

export function getResolvedChatUrl() {
  return buildApiUrl("/chat");
}

export function getResolvedTranscribeUrl() {
  return buildApiUrl("/transcribe");
}

function withBoundedTimeoutSignal(callerSignal) {
  if (typeof AbortController === "undefined") {
    return { signal: callerSignal, cleanup: () => {} };
  }
  const controller = new AbortController();
  const onCallerAbort = () => controller.abort();
  if (callerSignal) {
    if (callerSignal.aborted) {
      controller.abort();
    } else {
      callerSignal.addEventListener("abort", onCallerAbort, { once: true });
    }
  }
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      if (callerSignal) callerSignal.removeEventListener("abort", onCallerAbort);
    },
  };
}

export async function sendRevaChat({ question, role = "Buyer", language = "en", history = [], signal, accessToken }) {
  const trimmed = String(question || "").trim();
  const lang = language === "ta" ? "ta" : "en";
  if (!trimmed) {
    return {
      text: lang === "ta" ? "உங்களுக்கு உதவ உங்கள் கேள்வியைத் தட்டச்சு செய்யவும் அல்லது பேசவும்." : "Please enter or speak a question so I can assist you.",
      language: lang,
      demo: true,
    };
  }

  const chatUrl = getResolvedChatUrl();
  const bounded = withBoundedTimeoutSignal(signal);

  try {
    const headers = { "Content-Type": "application/json" };
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

    const response = await fetch(chatUrl, {
      method: "POST",
      headers,
      body: JSON.stringify({
        message: trimmed,
        role,
        language: lang,
        history: history.slice(-8).map((m) => ({
          role: m.from === "user" ? "user" : "assistant",
          content: m.text,
        })),
      }),
      signal: bounded.signal,
    });

    if (response.ok) {
      const data = await response.json();
      if (data && typeof data.reply === "string" && data.reply.trim().length > 0) {
        const local = getLocalAiReply(trimmed, role, lang);
        return {
          text: data.reply,
          action: local.action,
          language: data.language || lang,
          demo: !!data.demo,
        };
      }
    }
  } catch (err) {
    if (signal?.aborted) throw err;
  } finally {
    bounded.cleanup();
  }

  return getLocalAiReply(trimmed, role, lang);
}

/**
 * Upload audio recording to the transcription endpoint (/transcribe).
 * Supports native file URI on iOS/Android and Blob/File on Web.
 */
export async function transcribeVoice({ uri, blob, language = "en", accessToken, signal }) {
  const transcribeUrl = getResolvedTranscribeUrl();
  const lang = language === "ta" ? "ta" : "en";

  const formData = new FormData();
  formData.append("language", lang);

  if (blob) {
    // Web browser MediaRecorder blob
    const filename = `reva-voice-${Date.now()}.${blob.type?.includes("webm") ? "webm" : "wav"}`;
    formData.append("file", blob, filename);
  } else if (uri) {
    // React Native native file object
    const ext = /\.wav(?:$|[?#])/i.test(uri) ? "wav" : /\.mp3(?:$|[?#])/i.test(uri) ? "mp3" : "m4a";
    const mimeType = ext === "wav" ? "audio/wav" : ext === "mp3" ? "audio/mpeg" : "audio/mp4";
    formData.append("file", {
      uri,
      name: `reva-question.${ext}`,
      type: mimeType,
    });
  } else {
    throw new Error("NO_AUDIO_DATA");
  }

  const headers = {};
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

  const bounded = withBoundedTimeoutSignal(signal);
  try {
    const response = await fetch(transcribeUrl, {
      method: "POST",
      headers,
      body: formData,
      signal: bounded.signal,
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok || typeof data.text !== "string") {
      throw new Error(data.detail || data.error || "TRANSCRIPTION_FAILED");
    }

    return data.text.trim();
  } finally {
    bounded.cleanup();
  }
}
