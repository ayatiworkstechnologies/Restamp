// Static UI taxonomy only. Property records, projects, demand stats, owner
// names, and phone numbers come from the backend; no demo listings live here.
export const PROPERTY_TYPES = [
  { id: "apartment", name: "Apartment", icon: "business" },
  { id: "home-villa", name: "Home / Villa", icon: "home" },
  { id: "builder-floor", name: "Builder Floor", icon: "layers" },
  { id: "plot", name: "Plot", icon: "grid" },
  { id: "land", name: "Land", icon: "map" },
  { id: "studio-apartment", name: "Studio Apartment", icon: "sparkles" },
  { id: "commercial", name: "Commercial", icon: "briefcase" },
];

export const FEATURED_INDIA_LOCATIONS = [
  {
    id: "loc-chennai",
    name: "Chennai",
    state: "Tamil Nadu",
    district: "Chennai",
    image: "https://images.unsplash.com/photo-1545324418-cc1a3fa10c00?auto=format&fit=crop&w=600&q=80",
  },
  {
    id: "loc-bengaluru",
    name: "Bengaluru",
    state: "Karnataka",
    district: "Bengaluru Urban",
    image: "https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?auto=format&fit=crop&w=600&q=80",
  },
  {
    id: "loc-mumbai",
    name: "Mumbai",
    state: "Maharashtra",
    district: "Mumbai Suburban",
    image: "https://images.unsplash.com/photo-1512917774080-9991f1c4c750?auto=format&fit=crop&w=600&q=80",
  },
  {
    id: "loc-hyderabad",
    name: "Hyderabad",
    state: "Telangana",
    district: "Hyderabad",
    image: "https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=600&q=80",
  },
  {
    id: "loc-coimbatore",
    name: "Coimbatore",
    state: "Tamil Nadu",
    district: "Coimbatore",
    image: "https://images.unsplash.com/photo-1580587771525-78b9dba3b914?auto=format&fit=crop&w=600&q=80",
  },
  {
    id: "loc-pune",
    name: "Pune",
    state: "Maharashtra",
    district: "Pune",
    image: "https://images.unsplash.com/photo-1613977257363-707ba9348227?auto=format&fit=crop&w=600&q=80",
  },
];

export const CHENNAI_LOCALITIES = FEATURED_INDIA_LOCATIONS;

// Kept as empty compatibility exports for optional Home sections. They must
// stay empty unless populated from a real backend source.
export const RECOMMENDED_PROPERTIES = [];
export const VERIFIED_PROPERTIES = [];
export const RECENTLY_ADDED = [];
export const ALL_PROPERTIES = [];
export const NEWLY_LAUNCHED_PROJECTS = [];
export const DEMAND_DATA = {};

export default ALL_PROPERTIES;
